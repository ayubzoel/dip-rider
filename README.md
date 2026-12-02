# dip-rider

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/ayubzoel/dip-rider/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/ayubzoel/dip-rider/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

Dip Rider — a cbBTC/USDC 1-minute-bar trading bot for the make.fun 24h race. One oversold dip-buy ride: RSI(14) below 35 and rising, price at the 20-bar low, Bollinger %B below 0.1, pullback of at least 100 bps from the session high; full-size buy, 200 bps trailing stop, no re-entry. Long-only, deterministic, standard library only.

- **Dev result (official grader, frozen 24h window):** net PnL **+$39.49** (dev gate: PnL > $0 — pass), 1 trade, max drawdown 1.9% (limit 25%), deterministic byte-identical regrade.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=v916a3tf&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
