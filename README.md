# Stock forward paper-trading dashboard

**PAPER TRADING ONLY. Not real money.** No broker, no orders, no credentials, no keys anywhere in this repo.

Live app (iPhone: Share → Add to Home Screen): **https://jbozarth206.github.io/stock-paper-dashboard/**

A mobile-first PWA that shows the forward paper test of two low-touch swing strategies (dual momentum, Donchian 55/20) on a
15-ETF universe, $100k hypothetical each, 10 bps slippage per side, plus a 50/50 combined view, versus SPY.
It mirrors the approach of `btc-window-dashboard`: static PWA on GitHub Pages (`/docs`), data as JSON on a `data` branch,
read from `raw.githubusercontent.com`.

| Piece | Source | Refresh |
|---|---|---|
| Equity curve, trades, signals, positions, backtest reference | `state.json` on `data` branch, written by `publish_dashboard.py` (in the stock-trader bench) after the daily `paper_forward.py` run | once per trading day, after the close |
| Position marks, today's P&L, live equity point | `quotes.json` on `data` branch (optional `publish_dashboard.py --quotes-only`, public keyless Yahoo chart data fetched server-side), else a best-effort in-browser fetch via a public CORS relay | every ~45 s while the market is open, if a feed works |
| Anything else | falls back to the last daily close and says so in the header pill | |

Yahoo (and every other keyless quote source tested) sends no CORS headers, so a GitHub Pages page cannot read quotes directly;
the browser-side relay is best-effort and often down. The page labels what it is showing: `LIVE · box feed`, `LIVE · relay`,
`DAILY DATA`, or `MARKET CLOSED`.

Data schema: see `build_state()` in `publish_dashboard.py`. Not investment advice; no profits promised.
