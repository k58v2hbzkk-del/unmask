# Unmask

**Every time you buy a Solana token, someone sells it to you. Unmask shows who.**

Paste any Solana token address. Unmask reads its latest trades from the CoinGecko API, finds the wallets doing the selling (and the buying), checks the biggest ones on Solana, and tells you in one sentence who is on the other side of your trade:

> "Of the selling in the last 27 minutes: 36% from early buyers taking profit, 14% from whales, 21% from linked wallets that share a funder."

**Live:** https://unmask-lfeo.onrender.com (free Render plan: the first open after a quiet spell can take up to a minute)

Built for Long Tail (CoinGecko API × Superteam), **Trading & Financial Markets** track. Built from Dec 12, 2026.

## Screenshots

| Home | A live result ($TWO) | Who's selling | More wallets |
|---|---|---|---|
| ![Home](docs/home.png) | ![Result](docs/result.png) | ![Wallets](docs/wallets.png) | ![More wallets](docs/wallets2.png) |

## Who it's for

Anyone about to buy (or sell) a Solana token. A chart shows the price. It doesn't show whether you're buying from someone who got in 40x cheaper, a whale trimming, or five fresh wallets run by one person. That's the risk Unmask makes visible before you click buy.

## What you see

- **The verdict**: one sentence for the sellers and one for the buyers, built only from what was measured, ending with how much of the volume could be identified ("We could identify 74% of it").
- **Before you buy / before you sell**: type your amount ($50 to $5K presets, or any number). You get:
  - a one-line signal from the other side of your trade: *Careful* (40%+ of the selling is early buyers, linked, fresh or whale wallets), *Mixed*, *Calm*, or *Unclear* when too little could be identified. On the sell side it checks whether the buyers are real or mostly bots, flippers and linked wallets.
  - your **price impact** in the biggest pool, and how far your trade moves the price
  - the **largest size that keeps price impact under 1%**
  - your trade next to the market: bigger than X% of the trades read, and Y% of all selling (or buying) in that window
  - **Buy / Sell with Jupiter**: one button opens Jupiter's own swap window (Jupiter Plugin) inside Unmask, with this coin and your size already filled in (SOL for buys, sized with CoinGecko's SOL price; the coin itself for sells). You check Jupiter's quote and approve in your own wallet. Unmask never holds keys or funds.
  - **Practice buy / Practice sell**: paper trading, which the brief allows. You start with $10,000 of pretend money. Practice trades use real live CoinGecko prices and pay the same estimated price impact as a real trade, so the results are honest. A "Your practice trades" section tracks cash, open positions, realized and total profit or loss, what Unmask said when you bought, and what you'd get if you sold now. Saved only in your browser; nothing touches the chain.
- **Who's selling to you / who's buying from you**: a bar split by group (early buyers, whales, linked wallets, fresh wallets, underwater holders, profitable traders, quick flippers, traders, bots, routers, exchanges & pools, unknown) with the dollar share of each.
- **Selling pressure**: sell volume as a share of all volume read.
- **Linked wallets**: wallets first funded by the same address, drawn as a small graph.
- **Every big wallet**: its label, the reasons for that label, wallet age, first funder, and links to its actual trades on Solscan.
- **The sample**: how many trades were read, over how many minutes, and how many wallets were checked on Solana. Under 20 trades it says "small sample".
- **Check my wallet**: connect Phantom, Solflare or Backpack and unmask any coin you hold.
- **Share**: a 1200×675 image of the verdict.

## How CoinGecko API is used

| Endpoint | What it gives us |
|---|---|
| `/onchain/networks/solana/tokens/{mint}?include=top_pools` | Name, price, supply, logo and the token's top pools |
| `/onchain/networks/solana/tokens/{mint}/trades` (fallback: `/pools/{pool}/trades` for the top pools) | The latest trades above a size you choose ($10 to $1,000), each with the wallet that signed it, side, size and tx hash |
| `/onchain/networks/solana/tokens/{mint}/top_traders` (sorted by total sells and by total buys, with address labels) | Each big trader's average buy and sell price, realized PnL and balance: this is how a seller becomes an "early buyer" |
| `/onchain/networks/solana/tokens/{mint}/top_holders` (40, with PnL details) | Share of supply and average buy price: whales, and exchange/pool labels |
| `/onchain/wallets/{wallet}/pnl?networks=solana` | For the ~14 biggest wallets in the window that the lists above don't cover: their average buy price on this token and their overall realized PnL across Solana tokens |
| `/onchain/networks/solana/trending_pools` | Trending coins on the home page |
| `/onchain/networks/solana/tokens/multi/{mints}` | Names and prices for the coins in a connected wallet, and live prices for practice positions |
| `/simple/price?ids=solana` | SOL price, to fill the Jupiter swap with the right amount of SOL |

"Data by CoinGecko API" is shown in the header, the footer, under every result and on every share image.

### How the trade box works

Price impact uses the deepest pool's `reserve_in_usd` from CoinGecko. The dollar side of the pool is `x = reserve / 2`. For a buy of `A` dollars: you pay `A / x` above today's price on average, and the price moves up `(1 + A/x)² − 1`. For a sell: you get `(A/x) / (1 + A/x)` less, and the price drops `1 − 1/(1 + A/x)²`. The 1% size is `0.01 × x`. Concentrated-liquidity pools and multi-pool routing can make the real number smaller or bigger, so it is labelled as an estimate.

## How Solana is used

- **Wallet age and first funder**: for the biggest sellers and buyers, the server calls `getSignaturesForAddress`. A wallet with fewer than 1,000 transactions shows its first one, and `getTransaction` reads who sent its first SOL. A wallet with 1,000+ is marked "very active" (it can't be fresh) and isn't walked further.
- **Linked wallets**: two or more of those wallets first funded by the same address are linked, unless that funder is a hub (see below).
- **Check my wallet**: the browser connects your wallet; the server reads your token accounts with `getTokenAccountsByOwner` (SPL Token and Token-2022).
- Every wallet and trade links to Solscan so anyone can verify it.

## The labels, and the loopholes they close

| Label | Rule |
|---|---|
| Early buyer · Nx | CoinGecko average buy price is at least 3x below today's price |
| Whale | Holds 1% or more of supply |
| Linked wallets | First funded by the same non-hub address as another big wallet in the window |
| Fresh wallet | First transaction less than 3 days ago |
| Underwater | Average buy price above today's price (selling at a loss, or averaging down when buying) |
| Profitable trader | +$50K or more realized across Solana tokens (CoinGecko wallet PnL) |
| Quick flipper | Bought and sold about the same amount inside the window, buy price unknown |
| Trader | Buy price known, none of the above |
| Bot | 3+ buys and 3+ sells in the window |
| Router / relayer | Signed 25+ trades, or a quarter of all trades read |
| Exchanges & pools | Has a CoinGecko address label |
| Unknown | No evidence. We never guess |

| Loophole | What Unmask does |
|---|---|
| Exchanges fund thousands of wallets, which would look like one person | A funder with 1,000+ recent transactions is a hub and never links wallets |
| Bots and arbitrage trade both sides all day | Labelled "bot" and kept out of the people groups |
| Gasless relayers sign trades for many users | An address signing a big share of all trades is a router, not a whale |
| Small samples lie | Trade count and time window always shown; under 20 trades the verdict says there isn't enough data |
| CoinGecko returns the latest trades, which may cover only minutes on busy coins | The real window is measured and shown, never assumed to be 24h |
| "Early buyer" without proof | Only when CoinGecko has the buy price |
| Long wallet histories | A wallet with 1,000+ transactions is "very active", no invented dates |
| Most sellers aren't on the all-time top-traders list | Each big wallet's own history is looked up with CoinGecko wallet PnL, and the result always says what share of the volume was identified |
| Someone spamming the site to burn the API key | 30 checks per connection per 10 minutes, results cached for 90 seconds |
| Free hosting falls asleep | The server pings its own public address every 10 minutes |
| Example cards on the home page could be mistaken for data | They are labelled as examples; every result is read live |
| Unfair names | Labels describe what a wallet did, never who someone is |
| A price-impact number that looks like a live quote | Shown as "about X%", from the biggest pool only, with the x·y=k method, "before fees" and "your swap app's quote is final" written under it |
| Splitting a big order as fake comfort | It says splitting only helps if new sellers (or buyers) arrive between the pieces; the honest fix it gives is a smaller size |
| A "Calm" signal on thin evidence | Under 50% identified it says *Unclear*, and under 20 trades it won't judge at all |
| Tiny or unknown pools | No impact estimate under $1K of liquidity; it warns the coin may be hard to exit |
| The trade button sending people somewhere fake | It opens Jupiter's official plugin (plugin.jup.ag). The swap is signed only in the user's own wallet; if Jupiter can't load, it copies the token address instead of guessing a link |
| Practice results that look better than real life | Practice fills include the same estimated price impact; profit is shown against the $10K start, and the page says swap fees aren't included |
| Key exposure | The CoinGecko key lives only on the server (Render env var), never in the browser or the repo |

## Run it yourself

Needs Node 22+ and a CoinGecko API key with top traders / top holders access (Analyst plan or above). No dependencies.

```bash
git clone https://github.com/k58v2hbzkk-del/unmask.git
cd unmask
cp .env.example .env      # put your COINGECKO_API_KEY in .env (and optionally SOLANA_RPC_URL)
npm start                 # http://localhost:8080
```

Deploy: create a Render web service from this repo (`render.yaml` is included), set `COINGECKO_API_KEY` and optionally `SOLANA_RPC_URL` in Environment.

## API

- `GET /api/unmask?token=<mint>&min=50` → verdict, sell/buy mix, top wallets with reasons, linked groups, sample window
- `GET /api/trending` → trending Solana coins
- `GET /api/holdings?owner=<wallet>` → coins in a wallet
- `GET /api/prices?mints=<a,b,…>` → live prices for up to 30 coins (practice positions)

Not financial advice. Unmask shows who traded, not what happens next.

Built by [@Tajudeen](https://x.com/Tajudeen).
