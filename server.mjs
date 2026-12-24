// Unmask · see who's on the other side of your trade.
// A tiny server (no dependencies) that keeps the CoinGecko key off the browser, reads a token's recent
// trades and wallets from the CoinGecko API, checks the biggest sellers and buyers on Solana, and labels them.
// Every label is backed by data, and anything we can't prove is called "unknown".

import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

const PORT = Number(process.env.PORT || 8080)
const CG_KEY = process.env.COINGECKO_API_KEY || ''
const CG_BASE = process.env.COINGECKO_API_URL || 'https://pro-api.coingecko.com/api/v3'
const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com'
const SITE = join(process.cwd(), 'site')
const PUBLIC_RPC = /api\.mainnet-beta\.solana\.com/.test(RPC)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

/* ---------------- fetch helpers ---------------- */
async function getJSON(url, opts = {}, tries = 3) {
  let last
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(20_000) })
      if (r.status === 429) { last = new Error('rate limited'); await sleep(1200 * (i + 1)); continue }
      if (!r.ok) throw Object.assign(new Error(`${r.status} ${(await r.text()).slice(0, 160)}`), { status: r.status })
      return await r.json()
    } catch (e) { last = e; if (e.status === 404 || e.status === 400) throw e; await sleep(600 * (i + 1)) }
  }
  throw last
}
const cg = (path, params = {}) => {
  const q = new URLSearchParams(params)
  return getJSON(`${CG_BASE}${path}${q.size ? `?${q}` : ''}`, { headers: { accept: 'application/json', 'x-cg-pro-api-key': CG_KEY } })
}
let rpcCalls = 0
async function rpc(method, params) {
  rpcCalls++
  const j = await getJSON(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }, PUBLIC_RPC ? 4 : 2)
  if (j.error) throw new Error(`${method}: ${j.error.message}`)
  return j.result
}
/* run fn over items with at most n at a time */
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k) } }))
  return out
}

/* ---------------- caches ---------------- */
const cache = new Map()
const cached = async (key, ttlMs, fn) => {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.t < ttlMs) return hit.v
  const v = await fn()
  cache.set(key, { t: Date.now(), v })
  if (cache.size > 500) cache.delete(cache.keys().next().value)
  return v
}

/* ---------------- Solana: wallet age + first funder ---------------- */
// Walks back through a wallet's history (max 3 pages) to its first transaction and reads who sent the first SOL.
async function walletOrigin(addr) {
  return cached(`origin:${addr}`, 6 * 3600e3, async () => {
    let before, oldest = null, pages = 0, complete = false
    while (pages < 1) {
      const sigs = await rpc('getSignaturesForAddress', [addr, { limit: 1000, ...(before ? { before } : {}) }])
      pages++
      if (!sigs.length) { complete = true; break }
      oldest = sigs[sigs.length - 1]
      if (sigs.length < 1000) { complete = true; break }
      before = oldest.signature
    }
    if (!oldest) return { checked: true, txCount: 0 }
    const out = { checked: true, firstSeen: oldest.blockTime || null, complete, txCountAtLeast: complete ? null : 1000 }
    if (!complete) return out // older than what we read: no fake dates, no funder
    const tx = await rpc('getTransaction', [oldest.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }])
    const ixs = [...(tx?.transaction?.message?.instructions || []), ...((tx?.meta?.innerInstructions || []).flatMap((x) => x.instructions))]
    const fund = ixs.find((ix) => ix.program === 'system' && ['transfer', 'transferWithSeed', 'createAccount'].includes(ix.parsed?.type) && (ix.parsed.info.destination === addr || ix.parsed.info.newAccount === addr))
    if (fund) { out.funder = fund.parsed.info.source; out.fundedSol = (fund.parsed.info.lamports || 0) / 1e9 }
    else out.funder = tx?.transaction?.message?.accountKeys?.[0]?.pubkey !== addr ? tx?.transaction?.message?.accountKeys?.[0]?.pubkey : null
    return out
  })
}
// A funder that has sent to huge numbers of wallets (exchanges, faucets, bots) is a "hub": it does not link wallets.
async function isHub(addr) {
  return cached(`hub:${addr}`, 24 * 3600e3, async () => {
    const sigs = await rpc('getSignaturesForAddress', [addr, { limit: 1000 }])
    return sigs.length >= 1000
  })
}

/* ---------------- the analysis ---------------- */
const num = (v) => (v == null || v === '' ? null : Number(v))
const fmtX = (x) => (x >= 10 ? `${Math.round(x)}x` : `${x.toFixed(1)}x`)

async function unmask(mint, { minUsd = 50 } = {}) {
  const t0 = Date.now(); rpcCalls = 0
  const errors = []
  const safe = async (label, fn, fb = null) => { try { return await fn() } catch (e) { errors.push(`${label}: ${String(e.message || e).slice(0, 120)}`); return fb } }

  const solP = safe('SOL price', () => cached('solprice', 5 * 60e3, () => cg('/simple/price', { ids: 'solana', vs_currencies: 'usd' }).then((j) => num(j?.solana?.usd))), null) // runs alongside everything else
  // 1 · the token and its pools
  const tk = await cg(`/onchain/networks/solana/tokens/${mint}`, { include: 'top_pools' })
  const a = tk?.data?.attributes || {}
  const pools = (tk?.included || []).filter((x) => x.type === 'pool').map((p) => ({ address: p.attributes.address, name: p.attributes.name, liquidity: num(p.attributes.reserve_in_usd), volume24h: num(p.attributes.volume_usd?.h24) })).sort((x, y) => (y.liquidity || 0) - (x.liquidity || 0))
  const token = { address: mint, name: a.name, symbol: a.symbol, image: a.image_url && !/missing/.test(a.image_url) ? a.image_url : null, price: num(a.price_usd), decimals: Number.isInteger(a.decimals) ? a.decimals : null, mcap: num(a.market_cap_usd) || num(a.fdv_usd), supply: num(a.normalized_total_supply), liquidity: pools.reduce((s, p) => s + (p.liquidity || 0), 0), pools: pools.slice(0, 3) }

  // 2 · recent trades (token-level, falling back to the top pools), wallets with buy prices, top holders
  const [tradesRaw, sellersTT, buyersTT, holdersRaw] = await Promise.all([
    safe('token trades', () => cg(`/onchain/networks/solana/tokens/${mint}/trades`, { trade_volume_in_usd_greater_than: minUsd }).then((j) => j.data), null),
    safe('top traders (sellers)', () => cg(`/onchain/networks/solana/tokens/${mint}/top_traders`, { traders: 50, sort: 'total_sell_usd_desc', include_address_label: 'true' }).then((j) => j.data?.attributes?.traders || []), []),
    safe('top traders (buyers)', () => cg(`/onchain/networks/solana/tokens/${mint}/top_traders`, { traders: 50, sort: 'total_buy_usd_desc', include_address_label: 'true' }).then((j) => j.data?.attributes?.traders || []), []),
    safe('top holders', () => cg(`/onchain/networks/solana/tokens/${mint}/top_holders`, { holders: 40, include_pnl_details: 'true' }).then((j) => j.data?.attributes?.holders || []), []),
  ])
  let trades = tradesRaw
  let tradesSource = 'token'
  if (!trades) {
    tradesSource = 'pools'
    const per = await pool(token.pools.slice(0, 2), 2, (p) => safe(`pool trades ${p.name}`, () => cg(`/onchain/networks/solana/pools/${p.address}/trades`, { trade_volume_in_usd_greater_than: minUsd }).then((j) => j.data || []), []))
    const seen = new Set(); trades = []
    for (const t of per.flat()) { if (!seen.has(t.attributes.tx_hash)) { seen.add(t.attributes.tx_hash); trades.push(t) } }
  }
  trades = (trades || []).map((t) => t.attributes).map((t) => ({ tx: t.tx_hash, wallet: t.tx_from_address, kind: t.kind, usd: num(t.volume_in_usd) || 0, at: Date.parse(t.block_timestamp) })).filter((t) => t.wallet && t.at && (t.kind === 'buy' || t.kind === 'sell'))
  trades.sort((x, y) => y.at - x.at)

  // wallet knowledge from CoinGecko
  const know = new Map()
  const learn = (addr, patch) => know.set(addr, { ...(know.get(addr) || {}), ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v != null)) })
  for (const t of [...sellersTT, ...buyersTT]) learn(t.address, { label: t.label || null, labelType: t.type || null, avgBuy: num(t.average_buy_price_usd), avgSrc: t.average_buy_price_usd != null ? 'CoinGecko top traders' : null, avgSell: num(t.average_sell_price_usd), realized: num(t.realized_pnl_usd), balance: num(t.token_balance), totalBuyUsd: num(t.total_buy_usd), totalSellUsd: num(t.total_sell_usd) })
  for (const h of holdersRaw) learn(h.address, { label: h.label || null, holdPct: num(h.percentage), avgBuy: num(h.average_buy_price_usd), avgSrc: h.average_buy_price_usd != null ? 'CoinGecko top holders' : null, balance: num(h.amount) })

  // relayer / router guard: an address that signs a large share of all trades is infrastructure, not a person
  const signCount = {}
  for (const t of trades) signCount[t.wallet] = (signCount[t.wallet] || 0) + 1

  // 3 · group trades by wallet, per side
  const byWallet = new Map()
  for (const t of trades) {
    const w = byWallet.get(t.wallet) || { address: t.wallet, buys: 0, sells: 0, buyUsd: 0, sellUsd: 0, txs: [] }
    if (t.kind === 'buy') { w.buys++; w.buyUsd += t.usd } else { w.sells++; w.sellUsd += t.usd }
    if (w.txs.length < 4) w.txs.push({ tx: t.tx, kind: t.kind, usd: Math.round(t.usd), at: t.at })
    byWallet.set(t.wallet, w)
  }
  const wallets = [...byWallet.values()]

  // 4 · Solana checks for the biggest sellers and buyers (age, first funder)
  const topSellers = wallets.filter((w) => w.sellUsd > 0).sort((x, y) => y.sellUsd - x.sellUsd).slice(0, PUBLIC_RPC ? 8 : 12)
  const topBuyers = wallets.filter((w) => w.buyUsd > 0).sort((x, y) => y.buyUsd - x.buyUsd).slice(0, PUBLIC_RPC ? 4 : 8)
  const toCheck = [...new Map([...topSellers, ...topBuyers].map((w) => [w.address, w])).values()]
  await pool(toCheck, PUBLIC_RPC ? 1 : 3, async (w) => { w.origin = await safe(`origin ${w.address.slice(0, 4)}`, () => walletOrigin(w.address), { checked: false }) })
  // CoinGecko wallet PnL: each big wallet's own history on this token (buy price) and overall track record
  const needPnl = toCheck.filter((w) => !(know.get(w.address) || {}).avgBuy).slice(0, 14)
  await pool(needPnl, 3, async (w) => {
    const j = await safe(`wallet pnl ${w.address.slice(0, 4)}`, () => cached(`pnl:${w.address}`, 30 * 60e3, () => cg(`/onchain/wallets/${w.address}/pnl`, { networks: 'solana', per_page: 300, sort: 'total_sell_usd_desc' })), null)
    const at = j?.data?.attributes
    if (!at) return
    const ts = (at.token_stats || []).find((x) => x.address === mint)
    learn(w.address, { avgBuy: ts ? num(ts.average_buy_price_usd) : null, avgSrc: ts && ts.average_buy_price_usd != null ? 'CoinGecko wallet PnL' : null, totalRealized: num(at.total_realized_pnl_usd), totalTokens: num(at.total_tokens), tokenRealized: ts ? num(ts.realized_pnl_usd) : null })
    w.pnlChecked = true
  })

  // shared funders → linked wallets (ignoring hubs)
  const funders = {}
  for (const w of toCheck) if (w.origin?.funder) (funders[w.origin.funder] ||= []).push(w.address)
  const linkGroups = []
  for (const [f, ws] of Object.entries(funders)) {
    if (ws.length < 2) continue
    const hub = await safe(`hub ${f.slice(0, 4)}`, () => isHub(f), true)
    if (!hub) linkGroups.push({ funder: f, wallets: ws })
  }
  const linkedOf = new Map(); linkGroups.forEach((g, i) => g.wallets.forEach((w) => linkedOf.set(w, i)))

  // 5 · labels (strict: every label needs evidence)
  const now = Date.now()
  const label = (w) => {
    const k = know.get(w.address) || {}
    const reasons = []
    if (k.label) return { tag: 'labelled', name: k.label, reasons: [`CoinGecko labels this address "${k.label}"`] }
    if (signCount[w.address] >= Math.max(25, trades.length * 0.25)) return { tag: 'relayer', name: 'Router / relayer', reasons: [`signed ${signCount[w.address]} of ${trades.length} trades: infrastructure, not one person`] }
    if (w.buys >= 3 && w.sells >= 3) return { tag: 'bot', name: 'Bot', reasons: [`${w.buys} buys and ${w.sells} sells in this window`] }
    if (w.buys >= 1 && w.sells >= 1 && w.buyUsd > 0 && w.sellUsd > 0 && Math.min(w.buyUsd, w.sellUsd) / Math.max(w.buyUsd, w.sellUsd) >= 0.6 && !k.avgBuy) return { tag: 'flipper', name: 'Quick flipper', reasons: [`bought $${Math.round(w.buyUsd)} and sold $${Math.round(w.sellUsd)} inside this window: in and out, not a long-term holder`] }
    let tag = 'unknown', name = 'Unknown'
    const mult = k.avgBuy && token.price ? token.price / k.avgBuy : null
    if (mult != null && mult >= 3) { tag = 'early'; name = `Early buyer · ${fmtX(mult)}`; reasons.push(`average buy $${k.avgBuy.toPrecision(3)} vs $${token.price.toPrecision(3)} now (${k.avgSrc || 'CoinGecko'})`) }
    else if ((k.holdPct || 0) >= 1 || (token.supply && k.balance && k.balance / token.supply >= 0.01)) { tag = 'whale'; name = 'Whale'; reasons.push(`holds ${(k.holdPct || (k.balance / token.supply) * 100).toFixed(1)}% of supply`) }
    else if (mult != null && mult < 1) { tag = 'loss'; name = `Underwater · ${Math.round((1 - mult) * 100)}% down`; reasons.push(`average buy $${k.avgBuy.toPrecision(3)}, above today's price: this wallet is holding at a loss`) }
    else if (mult != null) { tag = 'trader'; name = 'Trader'; reasons.push(`average buy $${k.avgBuy.toPrecision(3)}`) }
    if (k.totalRealized != null && Math.abs(k.totalRealized) >= 1000) reasons.push(`${k.totalRealized >= 0 ? '+' : '−'}$${Math.round(Math.abs(k.totalRealized)).toLocaleString('en-US')} realized across ${k.totalTokens || 'many'} Solana tokens (CoinGecko wallet PnL)`)
    if (k.totalRealized >= 50000 && (tag === 'unknown' || tag === 'trader')) { tag = 'pro'; name = 'Profitable trader' }
    if (linkedOf.has(w.address)) { const g = linkGroups[linkedOf.get(w.address)]; reasons.push(`funded by the same wallet as ${g.wallets.length - 1} other ${w.sellUsd >= w.buyUsd ? 'seller' : 'trader'}${g.wallets.length > 2 ? 's' : ''}`); if (tag === 'unknown' || tag === 'trader') { tag = 'linked'; name = 'Linked wallets' } }
    const o = w.origin
    if (o?.checked && o.complete && o.firstSeen && now / 1000 - o.firstSeen < 3 * 86400) { reasons.push(`wallet is ${Math.max(1, Math.round((now / 1000 - o.firstSeen) / 3600))} hours old`); if (tag === 'unknown') { tag = 'fresh'; name = 'Fresh wallet' } }
    return { tag, name, reasons }
  }
  for (const w of wallets) Object.assign(w, label(w))

  // 6 · the breakdown, per side
  const side = (kind) => {
    const key = kind === 'sell' ? 'sellUsd' : 'buyUsd', cnt = kind === 'sell' ? 'sells' : 'buys'
    const ws = wallets.filter((w) => w[key] > 0)
    const total = ws.reduce((s, w) => s + w[key], 0)
    const groups = {}
    for (const w of ws) { const g = (groups[w.tag] ||= { tag: w.tag, usd: 0, trades: 0, wallets: 0 }); g.usd += w[key]; g.trades += w[cnt]; g.wallets++ }
    const mix = Object.values(groups).map((g) => ({ ...g, usd: Math.round(g.usd), share: total ? +(g.usd / total * 100).toFixed(1) : 0 })).sort((x, y) => y.usd - x.usd)
    const top = ws.sort((x, y) => y[key] - x[key]).slice(0, 15).map((w) => ({ address: w.address, tag: w.tag, name: w.name, reasons: w.reasons, usd: Math.round(w[key]), trades: w[cnt], other: Math.round(kind === 'sell' ? w.buyUsd : w.sellUsd), origin: w.origin ? { firstSeen: w.origin.firstSeen || null, complete: !!w.origin.complete, funder: w.origin.funder || null, checked: !!w.origin.checked } : null, txs: w.txs.filter((t) => t.kind === kind).slice(0, 3) }))
    return { totalUsd: Math.round(total), trades: ws.reduce((s, w) => s + w[cnt], 0), wallets: ws.length, mix, top }
  }
  const sells = side('sell'), buys = side('buy')
  const window = trades.length ? { from: trades[trades.length - 1].at, to: trades[0].at, minutes: Math.max(1, Math.round((trades[0].at - trades[trades.length - 1].at) / 60000)) } : null
  const enough = trades.length >= 20

  // 7 · plain-words verdict, only from what we measured (one for each side)
  const share = (s, tags) => s.mix.filter((m) => tags.includes(m.tag)).reduce((x, m) => x + m.share, 0)
  const pct = (v) => `${Math.round(v)}%`
  const span = window ? (window.minutes >= 120 ? Math.round(window.minutes / 60) + ' hours' : window.minutes + ' minutes') : ''
  const say = (S, kind) => {
    const noun = kind === 'sell' ? 'selling' : 'buying'
    if (!trades.length) return `No trades above $${minUsd} in the last 24 hours. Nothing to unmask.`
    if (!enough) return `Only ${trades.length} trades to read. Not enough to say who's ${noun}.`
    if (!S.trades) return `No ${noun} in the last ${span}.`
    const parts = []
    const g = (t) => share(S, t)
    if (g(['early']) >= 10) parts.push(`${pct(g(['early']))} from early buyers${kind === 'sell' ? ' taking profit' : ' adding more'}`)
    if (g(['whale']) >= 10) parts.push(`${pct(g(['whale']))} from whales`)
    if (g(['pro']) >= 10) parts.push(`${pct(g(['pro']))} from traders with a big profit record`)
    if (g(['linked']) >= 5) parts.push(`${pct(g(['linked']))} from linked wallets that share a funder`)
    if (g(['fresh']) >= 10) parts.push(`${pct(g(['fresh']))} from wallets less than 3 days old`)
    if (g(['loss']) >= 10) parts.push(kind === 'sell' ? `${pct(g(['loss']))} from people selling at a loss` : `${pct(g(['loss']))} from holders averaging down after buying higher`)
    if (g(['bot', 'relayer']) >= 15) parts.push(`${pct(g(['bot', 'relayer']))} from bots`)
    if (g(['flipper']) >= 15) parts.push(`${pct(g(['flipper']))} from quick flippers in and out within the window`)
    const cov = Math.round(100 - g(['unknown']))
    return (parts.length ? `Of the ${noun} in the last ${span}: ${parts.join(', ')}.` : `No group stands out in the ${noun} over the last ${span}.`) + ` We could identify ${cov}% of it.`
  }
  const verdict = say(sells, 'sell'), verdictBuys = say(buys, 'buy')
  const coverage = Math.round(100 - share(sells, ['unknown']))
  const pressure = sells.totalUsd + buys.totalUsd ? Math.round(sells.totalUsd / (sells.totalUsd + buys.totalUsd) * 100) : null

  // 8 · market depth for the "before you trade" box: the deepest pool and the size of every trade we read
  const deep = token.pools[0] || null
  const solPrice = await solP
  const market = { solPrice, pool: deep && deep.liquidity ? { name: deep.name, address: deep.address, liquidity: Math.round(deep.liquidity) } : null, pools: token.pools.length, sizes: trades.map((t) => Math.round(t.usd)).sort((x, y) => x - y) }

  return {
    token, verdict, verdictBuys, coverage, enough, window, pressure, market, tradesRead: trades.length, tradesSource, minUsd,
    sells, buys, linkGroups: linkGroups.map((g) => ({ funder: g.funder, wallets: g.wallets })),
    checks: { walletsChecked: toCheck.filter((w) => w.origin?.checked).length, walletsTried: toCheck.length, pnlChecked: toCheck.filter((w) => w.pnlChecked).length, rpcCalls },
    errors, ms: Date.now() - t0, at: new Date().toISOString(),
    sources: 'Trades, top traders, top holders and wallet PnL: CoinGecko API (onchain). Wallet age and first funder: Solana mainnet RPC.',
  }
}

/* ---------------- trending (home page) ---------------- */
async function trending() {
  return cached('trending', 5 * 60e3, async () => {
    const j = await cg('/onchain/networks/solana/trending_pools', { include: 'base_token', duration: '1h' })
    const toks = new Map((j.included || []).filter((x) => x.type === 'token').map((t) => [t.id, t.attributes]))
    const skip = new Set(['So11111111111111111111111111111111111111112', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'])
    const out = [], seen = new Set()
    for (const p of j.data || []) {
      const id = p.relationships?.base_token?.data?.id, t = toks.get(id)
      if (!t || skip.has(t.address) || seen.has(t.address)) continue
      seen.add(t.address)
      out.push({ address: t.address, symbol: t.symbol, name: t.name, image: t.image_url && !/missing/.test(t.image_url) ? t.image_url : null, change1h: num(p.attributes.price_change_percentage?.h1), change24h: num(p.attributes.price_change_percentage?.h24), volume24h: num(p.attributes.volume_usd?.h24) })
    }
    return out.slice(0, 12)
  })
}

/* ---------------- a wallet's coins (for "check my coins") ---------------- */
async function holdings(owner) {
  return cached(`hold:${owner}`, 60e3, async () => {
    const progs = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb']
    const held = {}
    for (const programId of progs) {
      const r = await rpc('getTokenAccountsByOwner', [owner, { programId }, { encoding: 'jsonParsed' }])
      for (const acc of r.value || []) { const i = acc.account.data.parsed.info; const amt = Number(i.tokenAmount.uiAmountString || 0); if (amt > 0) held[i.mint] = (held[i.mint] || 0) + amt }
    }
    const mints = Object.keys(held).slice(0, 60)
    const meta = {}
    for (let i = 0; i < mints.length; i += 30) {
      const j = await cg(`/onchain/networks/solana/tokens/multi/${mints.slice(i, i + 30).join(',')}`).catch(() => null)
      for (const t of j?.data || []) { const x = t.attributes; meta[x.address] = { symbol: x.symbol, name: x.name, image: x.image_url && !/missing/.test(x.image_url) ? x.image_url : null, price: num(x.price_usd) } }
    }
    return mints.filter((m) => meta[m]).map((m) => ({ address: m, amount: held[m], value: meta[m].price ? held[m] * meta[m].price : null, ...meta[m] })).sort((x, y) => (y.value || 0) - (x.value || 0)).slice(0, 25)
  })
}

/* live prices for practice positions (up to 30 coins, one CoinGecko call) */
async function prices(mints) {
  const key = [...new Set(mints)].sort().slice(0, 30)
  return cached(`px:${key.join(',')}`, 60e3, async () => {
    const j = await cg(`/onchain/networks/solana/tokens/multi/${key.join(',')}`)
    const out = {}
    for (const t of j?.data || []) { const x = t.attributes; out[x.address] = { symbol: x.symbol, price: num(x.price_usd), liquidity: num(x.total_reserve_in_usd) } }
    return { prices: out, at: new Date().toISOString() }
  })
}

/* ---------------- http ---------------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.ico': 'image/x-icon' }
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'access-control-allow-origin': '*' }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)) }
const inflight = new Map()
const hits = new Map()
const limited = (req, bucket = 'u', max = 30) => {
  const ip = bucket + ':' + String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim()
  const now = Date.now(), h = (hits.get(ip) || []).filter((t) => now - t < 10 * 60e3)
  h.push(now); hits.set(ip, h)
  if (hits.size > 5000) hits.clear()
  return h.length > max
}

export const handler = async (req, res) => {
  const u = new URL(req.url, 'http://x')
  try {
    if (u.pathname === '/health') return send(res, 200, { ok: true, key: !!CG_KEY })
    if (u.pathname === '/api/trending') return send(res, 200, await trending())
    if (u.pathname === '/api/holdings') {
      const owner = (u.searchParams.get('owner') || '').trim()
      if (!MINT_RE.test(owner)) return send(res, 400, { error: 'That is not a Solana wallet address.' })
      return send(res, 200, await holdings(owner))
    }
    if (u.pathname === '/api/prices') {
      if (limited(req, 'p', 120)) return send(res, 429, { error: 'Too many price checks. Try again in a few minutes.' })
      const mints = (u.searchParams.get('mints') || '').split(',').map((m) => m.trim()).filter((m) => MINT_RE.test(m))
      if (!mints.length) return send(res, 400, { error: 'No valid token addresses.' })
      return send(res, 200, await prices(mints))
    }
    if (u.pathname === '/api/unmask') {
      if (limited(req)) return send(res, 429, { error: 'Too many checks from your connection. Try again in a few minutes.' })
      const mint = (u.searchParams.get('token') || '').trim()
      if (!MINT_RE.test(mint)) return send(res, 400, { error: 'That is not a Solana token address.' })
      const minUsd = [10, 50, 200, 1000].includes(Number(u.searchParams.get('min'))) ? Number(u.searchParams.get('min')) : 50
      const key = `${mint}:${minUsd}`
      const hit = cache.get(`u:${key}`)
      if (hit && Date.now() - hit.t < 90e3) return send(res, 200, { ...hit.v, cached: true })
      if (!inflight.has(key)) inflight.set(key, unmask(mint, { minUsd }).finally(() => inflight.delete(key)))
      const v = await inflight.get(key)
      cache.set(`u:${key}`, { t: Date.now(), v })
      return send(res, 200, v)
    }
    // static site
    let p = normalize(decodeURIComponent(u.pathname)).replace(/^(\.\.[/\\])+/, '')
    if (p.endsWith('/')) p += 'index.html'
    const file = join(SITE, p)
    if (!file.startsWith(SITE)) return send(res, 403, 'no', 'text/plain')
    const body = await readFile(file).catch(() => null)
    if (!body) { const idx = await readFile(join(SITE, 'index.html')); return send(res, 200, idx, TYPES['.html']) }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'public, max-age=300' })
    res.end(body)
  } catch (e) {
    const msg = e.status === 404 ? 'CoinGecko does not know this token on Solana.' : `Something failed: ${String(e.message || e).slice(0, 140)}`
    send(res, e.status === 404 ? 404 : 502, { error: msg })
  }
}
const ON_NETLIFY = !!process.env.AWS_LAMBDA_FUNCTION_NAME // there it runs per request, so nothing is started here
if (!ON_NETLIFY) http.createServer(handler).listen(PORT, () => {
  console.log(`Unmask on http://localhost:${PORT} · CoinGecko key ${CG_KEY ? 'set' : 'MISSING'} · RPC ${new URL(RPC).host}`)
})
