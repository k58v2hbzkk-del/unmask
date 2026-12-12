// Unmask · front end. Talks to our small server (/api/*), which holds the CoinGecko key.
(() => {
  const $ = (s) => document.querySelector(s)
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
  const short = (a) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : '')
  const usd = (n) => n == null ? '—' : n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${Math.round(n)}`
  const price = (n) => n == null ? '—' : n >= 1 ? `$${n.toLocaleString('en-US', { maximumFractionDigits: 3 })}` : `$${Number(n).toPrecision(3)}`
  const ago = (ms) => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago` }
  const age = (s) => { const h = (Date.now() / 1000 - s) / 3600; return h < 1.5 ? '1 hour old' : h < 48 ? `${Math.round(h)} hours old` : h < 24 * 60 ? `${Math.round(h / 24)} days old` : `${Math.round(h / 24 / 30)} months old` }
  const toast = (t) => { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2400) }
  const img = (t, cls = '') => t.image ? `<img src="${esc(t.image)}" alt="" class="${cls}" referrerpolicy="no-referrer" onerror="this.outerHTML='<span class=&quot;ph&quot;></span>'">` : '<span class="ph"></span>'

  const TAG = {
    early: { name: 'Early buyers', c: '#E5262E' },
    whale: { name: 'Whales', c: '#F2F2F4', dark: 1 },
    linked: { name: 'Linked wallets', c: '#8B5CF6' },
    fresh: { name: 'Fresh wallets', c: '#E9A23B', dark: 1 },
    loss: { name: 'Underwater (bought higher)', c: '#2E8B57' },
    pro: { name: 'Profitable traders', c: '#C9A227', dark: 1 },
    trader: { name: 'Traders (price known)', c: '#6B6B75' },
    flipper: { name: 'Quick flippers', c: '#4E7A6E' },
    bot: { name: 'Bots', c: '#3A3A42' },
    relayer: { name: 'Routers', c: '#2A2A30' },
    labelled: { name: 'Exchanges & pools', c: '#3E6B55' },
    unknown: { name: 'Unknown', c: '#2C2C33' },
  }
  let D = null, side = 'sells', current = null

  /* ---------- trending chips ---------- */
  fetch('/api/trending').then((r) => r.json()).then((list) => {
    if (!Array.isArray(list) || !list.length) { $('#trending').innerHTML = '<span class="muted">none right now</span>'; return }
    $('#trending').innerHTML = list.slice(0, 8).map((t) => `<button class="chip" data-a="${esc(t.address)}">${img(t)}$${esc(t.symbol)} <small class="${t.change1h >= 0 ? 'up' : 'down'}">${t.change1h == null ? '' : (t.change1h >= 0 ? '+' : '') + t.change1h.toFixed(0) + '%'}</small></button>`).join('')
  }).catch(() => { $('#trending').innerHTML = '<span class="muted">could not load</span>' })
  document.addEventListener('click', (e) => { const c = e.target.closest('.chip[data-a]'); if (c) { $('#mint').value = c.dataset.a; go(c.dataset.a) } })

  /* ---------- search ---------- */
  $('#search').onsubmit = (e) => { e.preventDefault(); const v = $('#mint').value.trim(); if (v) go(v) }
  $('#min').onchange = () => current && go(current)
  $('#refresh').onclick = () => current && go(current, true)
  $('#tabs').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; side = b.dataset.s; [...$('#tabs').children].forEach((x) => x.classList.toggle('on', x === b)); draw() }

  async function go(mint, again) {
    current = mint
    history.replaceState(null, '', `?t=${mint}`)
    const r = $('#result'); r.hidden = false
    $('#tokhead').innerHTML = ''; $('#verdict').innerHTML = ''; $('#meta').innerHTML = '<span class="loading"><span class="spin"></span>Reading trades from CoinGecko and checking wallets on Solana… (10–30 s)</span>'
    ;['#mix', '#legend', '#pressure', '#links', '#wallets', '#src', '#signal', '#facts', '#fine'].forEach((s) => ($(s).innerHTML = ''))
    r.scrollIntoView({ behavior: 'smooth', block: 'start' })
    try {
      const res = await fetch(`/api/unmask?token=${encodeURIComponent(mint)}&min=${$('#min').value}${again ? '&t=' + Date.now() : ''}`)
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || 'Something failed')
      if (res.status === 200 && !j.token) throw new Error('Unexpected answer from the server')
      D = j; draw(); window.zoomReveal?.()
    } catch (e) { $('#meta').innerHTML = `<p class="err">${esc(e.message)}</p>` }
  }

  /* ---------- render ---------- */
  function draw() {
    if (!D) return
    const t = D.token, S = D[side]
    $('#tokhead').innerHTML = `${img(t)}<div><b>$${esc(t.symbol || '?')}</b><span>${esc(t.name || '')} · ${price(t.price)} · liquidity ${usd(t.liquidity)}</span></div><a href="https://solscan.io/token/${esc(t.address)}" target="_blank" rel="noopener">${short(t.address)} ↗</a>`
    $('#verdict').innerHTML = esc(side === 'sells' ? D.verdict : (D.verdictBuys || D.verdict)).replace(/(\d+%)/g, '<b>$1</b>')
    const w = D.window
    $('#meta').innerHTML = `<span class="badge ${D.enough ? '' : 'low'}">${D.enough ? 'enough data' : 'small sample'}</span>Read <b>${D.tradesRead}</b> trades over $${D.minUsd}${w ? ` covering the last <b>${w.minutes >= 120 ? Math.round(w.minutes / 60) + ' hours' : w.minutes + ' minutes'}</b>` : ''}. Looked up <b>${D.checks.pnlChecked ?? 0}</b> wallet histories on CoinGecko and checked <b>${D.checks.walletsChecked}</b> of ${D.checks.walletsTried} big wallets on Solana. ${D.cached ? 'Cached, ' : ''}updated ${ago(Date.parse(D.at))}. <a href="https://www.coingecko.com/en/api" target="_blank" rel="noopener" style="color:var(--text);text-decoration:underline">Data by CoinGecko</a>`
    // mix bar
    const mix = S.mix.filter((m) => m.share > 0)
    $('#mix').innerHTML = mix.length ? mix.map((m) => `<div style="flex:${m.share};background:${TAG[m.tag]?.c || '#999'};${TAG[m.tag]?.dark ? 'color:#000' : ''}" title="${TAG[m.tag]?.name}: ${m.share}%">${m.share >= 8 ? Math.round(m.share) + '%' : ''}</div>`).join('') : '<div style="flex:1;color:var(--mute)">no trades on this side</div>'
    $('#legend').innerHTML = mix.map((m) => `<span><i style="background:${TAG[m.tag]?.c}"></i>${TAG[m.tag]?.name} ${m.share}% · ${usd(m.usd)} · ${m.wallets} wallet${m.wallets > 1 ? 's' : ''}</span>`).join('')
    if (D.pressure != null) $('#pressure').innerHTML = `Selling was <b>${D.pressure}%</b> of all trade volume we read (${usd(D.sells.totalUsd)} sold, ${usd(D.buys.totalUsd)} bought).<div class="bar"><div style="width:${D.pressure}%"></div></div>`
    // linked groups
    $('#links').innerHTML = (D.linkGroups || []).map((g) => {
      const n = g.wallets.length, W = 640, H = 120
      const lines = g.wallets.map((a, i) => { const x = 40 + (i * (W - 80)) / Math.max(1, n - 1); return `<line x1="${W / 2}" y1="26" x2="${n === 1 ? W / 2 : x}" y2="${H - 26}" stroke="#8B5CF6" stroke-width="2"/><circle cx="${n === 1 ? W / 2 : x}" cy="${H - 22}" r="7" fill="#8B5CF6"/><text x="${n === 1 ? W / 2 : x}" y="${H - 4}" font-size="11" text-anchor="middle" fill="#8B8B95" font-family="ui-monospace,monospace">${short(a)}</text>` }).join('')
      return `<div class="linkcard"><b>${n} wallets were first funded by the same address</b> <a class="muted" href="https://solscan.io/account/${esc(g.funder)}" target="_blank" rel="noopener">${short(g.funder)} ↗</a><svg viewBox="0 0 ${W} ${H}">${lines}<circle cx="${W / 2}" cy="18" r="9" fill="#E5262E"/></svg></div>`
    }).join('')
    // wallets
    $('#wallets').innerHTML = S.top.length ? S.top.map((x) => {
      const reasons = [...x.reasons]
      if (x.origin?.checked) {
        if (x.origin.complete && x.origin.firstSeen && !reasons.some((r) => / old$/.test(r))) reasons.push(`wallet is ${age(x.origin.firstSeen)}`)
        else if (x.origin.firstSeen) reasons.push(`very active wallet: 1,000+ transactions, its 1,000th most recent was ${age(x.origin.firstSeen).replace(' old', ' ago')}`)
        if (x.origin.funder) reasons.push(`first funded by ${short(x.origin.funder)}`)
      } else if (x.origin && !x.origin.checked) reasons.push('Solana was busy, wallet age not checked this time')
      if (x.other > 0) reasons.push(`also ${side === 'sells' ? 'bought' : 'sold'} ${usd(x.other)} in this window`)
      if (!reasons.length) reasons.push('no buy price or wallet history to go on')
      return `<li class="w"><div><span class="tag" style="background:${TAG[x.tag]?.c};${TAG[x.tag]?.dark ? 'color:#000' : ''}">${esc(x.name)}</span><a class="addr" href="https://solscan.io/account/${esc(x.address)}" target="_blank" rel="noopener">${short(x.address)} ↗</a></div><div class="usd">${usd(x.usd)}<small>${x.trades} ${side === 'sells' ? 'sell' : 'buy'}${x.trades > 1 ? 's' : ''}</small></div><ul>${reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul><div class="txs">${x.txs.map((tx) => `<a href="https://solscan.io/tx/${esc(tx.tx)}" target="_blank" rel="noopener">${usd(tx.usd)} ${tx.kind} · ${ago(tx.at)} ↗</a>`).join('')}</div></li>`
    }).join('') : '<li class="muted">No trades on this side in the window.</li>'
    plan(); tradeButton(); practiceButton(); renderBook()
    $('#src').textContent = `${D.sources} Trades read from the ${D.tradesSource === 'token' ? 'token' : 'top pools'} over the last 24 hours (CoinGecko returns the latest trades above the size you pick).${D.errors?.length ? ' Some checks failed: ' + D.errors.length + '.' : ''}`
  }

  /* ---------- before you trade: decide and size, from the numbers above ---------- */
  const pc = (v) => v >= 10 ? `${Math.round(v)}%` : v >= 1 ? `${v.toFixed(1)}%` : v >= 0.1 ? `${v.toFixed(2)}%` : 'under 0.1%'
  const about = (v) => v < 0.1 ? 'under 0.1%' : `about ${pc(v)}`
  const join = (a) => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`
  const span = () => { const w = D.window; return w ? (w.minutes >= 120 ? `${Math.round(w.minutes / 60)} hours` : `${w.minutes} minutes`) : 'this window' }
  function plan() {
    if (!D) return
    const buying = side === 'sells' // "who's selling to you" = you are buying
    $('#planTitle').textContent = buying ? 'Before you buy' : 'Before you sell'
    let A = Number($('#amt').value)
    if (!isFinite(A) || A <= 0) { $('#signal').className = 'signal na'; $('#signal').textContent = 'Type how many dollars you want to trade.'; $('#facts').innerHTML = ''; $('#fine').textContent = ''; return }
    A = Math.min(A, 1e7)
    ;[...$('#presets').children].forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === A))
    const S = buying ? D.sells : D.buys
    const sh = (tags) => S.mix.filter((m) => tags.includes(m.tag)).reduce((x, m) => x + m.share, 0)
    const named = (tags, words) => tags.map((t, i) => sh([t]) >= 3 ? words[i] : null).filter(Boolean)
    const known = 100 - sh(['unknown'])

    // 1 · the signal: only from groups we measured on the other side of this trade
    let level, text
    if (!D.enough || !S.trades) {
      level = 'na'; text = !S.trades ? `No ${buying ? 'selling' : 'buying'} in ${span()} to judge. Start small and check again.` : `Only ${D.tradesRead} trades to read, too few to judge who is on the other side. Start small.`
    } else if (buying) {
      const tags = ['early', 'linked', 'fresh', 'whale'], risk = sh(tags), who = join(named(tags, ['early buyers', 'linked wallets', 'fresh wallets', 'whales']))
      const p = D.pressure ?? 50
      if (risk >= 40 || (risk >= 20 && p >= 65)) { level = 'high'; text = `<b>Careful.</b> ${pc(risk)} of the selling comes from ${who}. Your buy would take the coins they are exiting.` }
      else if (risk >= 20 || p >= 60) { level = 'mid'; text = risk >= 20 ? `<b>Mixed.</b> ${pc(risk)} of the selling comes from ${who}.` : `<b>Mixed.</b> Selling is ${p}% of all volume we read, but no risky group leads it.` }
      else { level = 'low'; text = `<b>Calm.</b> The sellers look like ordinary traders: ${risk >= 1 ? `only ${pc(risk)} from ${who || 'early buyers, linked or fresh wallets'}` : 'no early buyers, linked or fresh wallets among them'}.` }
    } else {
      const fake = sh(['bot', 'relayer', 'flipper']), coord = sh(['linked', 'fresh'])
      const who = join(named(['bot', 'relayer', 'flipper', 'linked', 'fresh'], ['bots', 'routers', 'quick flippers', 'linked wallets', 'fresh wallets']))
      const real = fake + coord
      if (real >= 50) { level = 'high'; text = `<b>Thin real demand.</b> ${pc(real)} of the buying comes from ${who}. There are fewer real buyers than the volume suggests.` }
      else if (real >= 25) { level = 'mid'; text = `<b>Mixed.</b> ${pc(real)} of the buying comes from ${who}.` }
      else { level = 'low'; text = `<b>Real buyers.</b> ${real >= 1 ? `Only ${pc(real)} of the buying comes from ${who}` : 'No bots, flippers, linked or fresh wallets among the buyers'}.` }
    }
    if (level === 'low' && known < 50) { level = 'na'; text = `<b>Unclear.</b> We could only identify ${Math.round(known)}% of the ${buying ? 'selling' : 'buying'}, too little to call it calm. Start small.` }
    else if (level !== 'na' && known < 50) text += ` We could only identify ${Math.round(known)}% of it, so treat this as partial.`
    $('#signal').className = `signal ${level}`; $('#signal').innerHTML = text

    // 2 · size: constant-product estimate on the deepest pool (x = its dollar side, half of reserve)
    const facts = [], P = D.market?.pool
    if (P && P.liquidity >= 1000) {
      const x = P.liquidity / 2, a = A / x
      const cost = buying ? a * 100 : (a / (1 + a)) * 100
      const move = buying ? ((1 + a) ** 2 - 1) * 100 : (1 - 1 / (1 + a) ** 2) * 100
      const ok = x * 0.01, safe = A <= ok
      facts.push(`<b>Price impact: ${about(cost)}.</b> A ${usd(A)} ${buying ? 'buy' : 'sell'} in the biggest pool (${esc(P.name)}, ${usd(P.liquidity)}) ${buying ? 'pays' : 'gets'} ${about(cost)} ${buying ? 'more' : 'less'} than today's price, and moves the price ${buying ? 'up' : 'down'} ${about(move)}.`)
      facts.push(safe ? `<b>Size is fine.</b> Up to about ${usd(ok)} keeps the price impact under 1%.` : `<b>Size down to about ${usd(ok)}</b> to keep the price impact under 1%. Splitting into smaller trades only helps if you wait for new ${buying ? 'sellers' : 'buyers'} between them.`)
    } else facts.push(`<b>Pool size unknown or tiny.</b> CoinGecko shows no pool with at least $1K, so we can't estimate price impact. Treat this coin as very hard to exit.`)

    // 3 · your trade next to the market we read
    const sizes = D.market?.sizes || []
    if (sizes.length >= 5) {
      const below = sizes.filter((v) => v < A).length / sizes.length * 100
      const where = below === 0 ? `smaller than all ${sizes.length} trades over $${D.minUsd}` : below === 100 ? `bigger than all ${sizes.length} trades over $${D.minUsd}` : `bigger than ${Math.max(1, Math.min(99, Math.round(below)))}% of the ${sizes.length} trades over $${D.minUsd}`
      facts.push(`<b>Your ${usd(A)} is ${where}</b> we read in the last ${span()}.`)
    }
    if (S.totalUsd > 0) facts.push(`<b>It equals ${pc(A / S.totalUsd * 100)} of all ${buying ? 'selling' : 'buying'}</b> in that time (${usd(S.totalUsd)}).`)
    $('#facts').innerHTML = facts.map((f) => `<li>${f}</li>`).join('')
    $('#fine').textContent = `Estimate from the biggest pool's size using x·y=k math, before swap fees. ${(D.market?.pools || 1) > 1 ? `Concentrated pools and routing across ${D.market.pools} pools` : 'Concentrated pools'} can make the real impact smaller or bigger. The quote in your swap app is final. Not financial advice.`
  }
  /* ---------- execute: Jupiter's own swap window, opened with this coin and this size ---------- */
  const SOL = 'So11111111111111111111111111111111111111112', USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
  const dec = (v) => String(+v.toPrecision(6))
  const tok = (n) => n >= 1000 ? Math.round(n).toLocaleString('en-US') : dec(n)
  // Jupiter Plugin reads initialAmount in the input token's smallest units (it divides by 10^decimals)
  const atomic = (v, d) => { const s = v.toFixed(Math.min(d, 9)); const [i, f = ''] = s.split('.'); return (BigInt(i) * 10n ** BigInt(d) + BigInt((f + '0'.repeat(d)).slice(0, d) || '0')).toString() }
  function order() {
    const A = Math.min(Number($('#amt').value), 1e7), t = D.token, sp = D.market?.solPrice
    if (!(A > 0)) return null
    if (side === 'sells') return sp ? { input: SOL, output: t.address, amount: atomic(A / sp, 9), label: `${dec(A / sp)} SOL (about ${usd(A)})` } : { input: USDC, output: t.address, amount: atomic(A, 6), label: `${dec(A)} USDC` }
    if (!t.price || t.decimals == null) return null
    return { input: t.address, output: sp ? SOL : USDC, amount: atomic(A / t.price, t.decimals), label: `${tok(A / t.price)} $${t.symbol} (about ${usd(A)})` }
  }
  function tradeButton() {
    if (!D) return
    const o = order(), buying = side === 'sells'
    $('#trade').textContent = `${buying ? 'Buy' : 'Sell'} ${usd(Number($('#amt').value) || 0)} of $${D.token.symbol || '?'} with Jupiter`
    $('#trade').disabled = !o
    $('#tradeNote').textContent = o ? `Opens Jupiter's swap with ${o.label} filled in. You check the quote and approve in your own wallet. Unmask never touches your funds.` : 'Type an amount first.'
  }
  let jupLoading = null
  const loadJup = () => jupLoading ||= new Promise((ok, no) => {
    if (window.Jupiter?.init) return ok()
    const sc = document.createElement('script'); sc.src = 'https://plugin.jup.ag/plugin-v1.js'; sc.async = true
    sc.onload = () => (window.Jupiter?.init ? ok() : no(new Error('no plugin'))); sc.onerror = () => { jupLoading = null; no(new Error('blocked')) }
    document.head.appendChild(sc)
  })
  $('#trade').onclick = async () => {
    const o = order(); if (!o) return
    const btn = $('#trade'), was = btn.textContent; btn.textContent = 'Opening Jupiter…'; btn.disabled = true
    try {
      await loadJup()
      window.Jupiter.close?.()
      window.Jupiter.init({ displayMode: 'modal', formProps: { swapMode: 'ExactIn', initialInputMint: o.input, initialOutputMint: o.output, initialAmount: o.amount } })
    } catch {
      try { await navigator.clipboard.writeText(D.token.address) } catch {}
      toast('Could not load Jupiter. Token address copied: paste it in your wallet’s swap.')
    } finally { btn.textContent = was; btn.disabled = false }
  }
  /* ---------- practice trading: pretend money, real live prices, same estimated impact ---------- */
  const START = 10000, KEY = 'unmask.practice.v1'
  const fresh = () => ({ cash: START, realized: 0, pos: {}, log: [] })
  let book = fresh(), saved = true
  try { const j = JSON.parse(localStorage.getItem(KEY) || 'null'); if (j && typeof j.cash === 'number' && j.pos) book = j } catch { saved = false }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(book)) } catch { saved = false } }
  const impactPct = (A, buying, liq) => { if (!(liq >= 1000)) return null; const a = A / (liq / 2); return (buying ? a : a / (1 + a)) * 100 }
  const levelName = () => ({ high: 'Careful', mid: 'Mixed', low: 'Calm', na: 'Unclear' }[($('#signal').className.split(' ')[1]) || 'na'])
  function practiceButton() {
    if (!D) return
    const b = $('#practice'), A = Number($('#amt').value), p = book.pos[D.token.address]
    if (side === 'sells') { b.textContent = `Practice buy ${usd(A || 0)}`; b.disabled = !(A > 0) || !D.token.price }
    else { b.textContent = p ? `Practice sell ${usd(Math.min(A || 0, p.tokens * D.token.price))}` : `No practice $${D.token.symbol || ''} to sell`; b.disabled = !p || !(A > 0) || !D.token.price }
    const h = $('#held')
    if (p && D.token.price) { const v = p.tokens * D.token.price, pl = v - p.cost; h.hidden = false; h.innerHTML = `<b>Your practice position:</b> ${tok(p.tokens)} $${esc(D.token.symbol)} bought for ${usd(p.cost)}, worth <b>${usd(v)}</b> now <span class="${pl >= 0 ? 'up' : 'down'}">(${pl >= 0 ? '+' : ''}${(pl / p.cost * 100).toFixed(1)}%)</span> at today's price.` }
    else h.hidden = true
  }
  $('#practice').onclick = () => {
    if (!D || !D.token.price) return
    const t = D.token, A = Math.min(Number($('#amt').value), 1e7), liq = D.market?.pool?.liquidity
    if (!(A > 0)) return
    if (side === 'sells') {
      if (A > book.cash) { toast(`Practice cash left: ${usd(book.cash)}`); return }
      const c = impactPct(A, true, liq), fill = t.price * (1 + (c || 0) / 100), tokens = A / fill
      const p = (book.pos[t.address] ||= { mint: t.address, symbol: t.symbol, image: t.image, tokens: 0, cost: 0, opened: Date.now() })
      p.tokens += tokens; p.cost += A; p.signal = levelName()
      book.cash -= A
      book.log.unshift({ mint: t.address, symbol: t.symbol, side: 'buy', usd: A, tokens, fill, impact: c, signal: p.signal, at: Date.now() })
      toast(`Practice buy: ${tok(tokens)} $${t.symbol} at ${price(fill)}${c == null ? ' (impact unknown)' : ''}`)
    } else {
      const p = book.pos[t.address]; if (!p) return
      const sellTokens = Math.min(p.tokens, A / t.price), gross = sellTokens * t.price
      const c = impactPct(gross, false, liq), proceeds = gross * (1 - (c || 0) / 100)
      const costPart = p.cost * (sellTokens / p.tokens), pl = proceeds - costPart
      p.tokens -= sellTokens; p.cost -= costPart
      if (p.tokens * t.price < 0.01) delete book.pos[t.address]
      book.cash += proceeds; book.realized += pl
      book.log.unshift({ mint: t.address, symbol: t.symbol, side: 'sell', usd: proceeds, tokens: sellTokens, fill: proceeds / sellTokens, impact: c, pnl: pl, at: Date.now() })
      toast(`Practice sell: ${usd(proceeds)} back, you ${pl >= 0 ? 'made' : 'lost'} ${usd(Math.abs(pl))}`)
    }
    book.log = book.log.slice(0, 100); save(); practiceButton(); renderBook()
  }
  let livePx = {}
  const money = (v) => Math.abs(v) < 0.5 ? '$0' : `${v > 0 ? '+' : '-'}${usd(Math.abs(v))}`
  const sgnCls = (v) => Math.abs(v) < 0.5 ? '' : v > 0 ? 'up' : 'down'
  async function renderBook(refresh) {
    const mints = Object.keys(book.pos)
    $('#book').hidden = !mints.length && !book.log.length
    if ($('#book').hidden) return
    if (refresh && mints.length) {
      try { const r = await fetch(`/api/prices?mints=${mints.slice(0, 30).join(',')}`); const j = await r.json(); if (r.ok) livePx = j.prices || {}; else toast(j.error || 'Prices failed') } catch { toast('Could not update prices') }
    }
    let value = 0, known = true
    const rows = mints.map((m) => {
      const p = book.pos[m], lp = livePx[m] || (D?.token.address === m ? { price: D.token.price, liquidity: D.token.liquidity } : null)
      if (!lp?.price) { known = false; return `<li><span class="sym">$${esc(p.symbol)}</span><span class="pnl muted">price not loaded</span><span class="psub">${tok(p.tokens)} tokens for ${usd(p.cost)} · <button data-go="${esc(m)}">Unmask it again</button></span></li>` }
      const v = p.tokens * lp.price; value += v
      const c = impactPct(v, false, lp.liquidity), net = c == null ? null : v * (1 - c / 100), pl = v - p.cost
      return `<li><span class="sym">$${esc(p.symbol)}</span><span class="pnl ${pl >= 0 ? 'up' : 'down'}">${pl >= 0 ? '+' : ''}${(pl / p.cost * 100).toFixed(1)}%</span><span class="psub">Bought for ${usd(p.cost)} ${ago(p.opened)}${p.signal ? ` when Unmask said <b>${esc(p.signal)}</b>` : ''}. Worth ${usd(v)} at today's price${net != null ? `, about ${usd(net)} if you sold it all now (estimated impact ${pc(c)})` : ''}. <button data-go="${esc(m)}">Unmask it again</button></span></li>`
    })
    $('#positions').innerHTML = rows.join('') || '<li class="muted">No open practice positions.</li>'
    const total = book.cash + value, pnl = total - START
    $('#bookStats').innerHTML = `<div><small>Practice cash</small><b>${usd(book.cash)}</b></div><div><small>Open positions</small><b>${known ? usd(value) : '—'}</b></div><div><small>Realized</small><b class="${sgnCls(book.realized)}">${money(book.realized)}</b></div><div><small>Total vs $10K start</small><b class="${known ? sgnCls(pnl) : ''}">${known ? money(pnl) : '—'}</b></div>`
    $('#bookNote').textContent = `${saved ? 'Saved in this browser only.' : 'This browser blocks storage, so practice trades disappear when you leave.'} Prices: CoinGecko API, updated when you tap Update prices. Buys and sells include the same estimated price impact as the trade box; swap fees are not included. ${book.log.length} practice trade${book.log.length === 1 ? '' : 's'} so far.`
  }
  document.addEventListener('click', (e) => { const g = e.target.closest('[data-go]'); if (g) { $('#mint').value = g.dataset.go; go(g.dataset.go) } })
  $('#bookRefresh').onclick = () => renderBook(true)
  $('#bookReset').onclick = () => { if (!$('#bookReset').dataset.sure) { $('#bookReset').dataset.sure = 1; $('#bookReset').textContent = 'Tap again to clear everything'; setTimeout(() => { delete $('#bookReset').dataset.sure; $('#bookReset').textContent = 'Start over' }, 4000); return } book = fresh(); save(); delete $('#bookReset').dataset.sure; $('#bookReset').textContent = 'Start over'; livePx = {}; renderBook(); if (D) practiceButton() }
  renderBook(true)

  $('#amt').oninput = () => { plan(); tradeButton(); practiceButton() }
  $('#presets').onclick = (e) => { const b = e.target.closest('button'); if (b) { $('#amt').value = b.dataset.v; plan(); tradeButton(); practiceButton() } }

  /* ---------- share card ---------- */
  $('#share').onclick = () => {
    if (!D) return
    const c = document.createElement('canvas'); c.width = 1200; c.height = 675; const x = c.getContext('2d')
    x.fillStyle = '#0A0A0C'; x.fillRect(0, 0, 1200, 675)
    x.fillStyle = '#E5262E'; x.font = '600 26px Inter, sans-serif'; x.letterSpacing = '9px'; x.fillText('UNMASK', 70, 90); x.letterSpacing = '0px'
    x.fillStyle = '#8B8B95'; x.font = '600 22px Inter, sans-serif'; x.fillText(`WHO'S SELLING $${(D.token.symbol || '').toUpperCase()}`, 70, 160)
    x.fillStyle = '#EDEDEF'; x.font = '300 52px Inter, sans-serif'
    const words = D.verdict.split(' '); let line = '', y = 240
    for (const w of words) { if (x.measureText(line + w).width > 1060) { x.fillText(line, 70, y); line = ''; y += 60 } line += w + ' ' }
    x.fillText(line, 70, y)
    let bx = 70; const total = D.sells.mix.reduce((s, m) => s + m.share, 0) || 1
    for (const m of D.sells.mix) { const w = (m.share / total) * 1060; x.fillStyle = TAG[m.tag]?.c || '#999'; x.fillRect(bx, 520, w, 50); bx += w }
    x.fillStyle = '#8E887C'; x.font = '500 22px Inter, sans-serif'; x.fillText(`${D.tradesRead} trades read · data by CoinGecko API · checked on Solana · @Tajudeen`, 70, 625)
    c.toBlob(async (b) => {
      const f = new File([b], `unmask-${D.token.symbol}.png`, { type: 'image/png' })
      if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], text: `${D.verdict} $${D.token.symbol}`, url: location.href }) } catch {} return }
      const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = f.name; a.click(); toast('Image saved')
    })
  }

  /* ---------- wallet ---------- */
  const provider = () => window.phantom?.solana || window.solflare || window.backpack || window.solana
  $('#connect').onclick = async () => {
    const p = provider()
    if (!p) { toast('Open this page inside Phantom, Solflare or Backpack'); return }
    try {
      const r = await p.connect(); const owner = (r?.publicKey || p.publicKey).toString()
      $('#mine').innerHTML = '<span class="muted">reading your coins from Solana…</span>'
      const res = await fetch(`/api/holdings?owner=${owner}`); const list = await res.json()
      if (!res.ok) throw new Error(list.error)
      $('#mine').innerHTML = list.length ? list.map((t) => `<button class="chip" data-a="${esc(t.address)}">${img(t)}$${esc(t.symbol)} <small class="muted">${usd(t.value)}</small></button>`).join('') : '<span class="muted">No coins CoinGecko knows in this wallet.</span>'
    } catch (e) { $('#mine').innerHTML = `<span class="muted">Stopped: ${esc(e.message || e)}</span>` }
  }

  const q = new URLSearchParams(location.search).get('t'); if (q) { $('#mint').value = q; go(q) }
})()
