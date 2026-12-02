// Dip Rider — a one-ride oversold dip-buy bot for the make.fun BTC scalp races.
//
// One asset (CBBTC), long only, $1,000 of paper money. The bot waits for a
// single oversold dip, buys it in full, rides the recovery with a wide
// trailing stop, and then locks: one round-trip per window, no re-entry.
//
// Why this shape: the rank-1 bot of the 30 Nov 24h race (+$38.27, 2 trades)
// bought the dip, not momentum — at its entry bar every trend indicator
// said DOWN (RSI(14) 27.1, Bollinger %B -0.03, price at the 20-bar low,
// 15-bar momentum -72 bps, EMA 9 below EMA 21). It held ~12 hours and sold
// near the high. Our momentum bot, by contrast, made 18 trades for +$1.40:
// every re-entry paid ~26 bps of fees, slippage and impact, and a tight
// stop kept cutting the ride short. A full-size round trip pays about
// 26 bps, so churn is the enemy; one ride is the whole edge.
//
// Entry (all five must hold on the decision bar; the buy fills at the next
// bar's open):
//   - RSI(14) below 35 and rising (RSI_t > RSI_{t-1}), with RSI below 30 at
//     least once in the last 5 bars: the turn out of oversold, not the fall.
//   - Close within 5 bps of the 20-bar low: the price is at its local low.
//   - Bollinger %B (20, 2 sigma) below 0.1: the price is at or below the
//     lower band.
//   - Pullback of at least 100 bps from the session high so far: the dip
//     must be a real pullback, not noise. This is the filter that keeps the
//     naive oversold rule from buying the first small dip of a long slide:
//     on the 28-29 Nov dev window the naive rule bought at $59,320 and was
//     stopped out at -$13.81; requiring a 100 bps pullback rejects that
//     signal and waits for the real low.
//   - At least 60 bars of history, so every indicator is defined.
// Exit: a trailing stop of 200 bps from the position's peak value (valued
// at each bar's close). The stop is wide on purpose: the winner's ride
// survived pullbacks that would have stopped out an 80 bps stop, and an
// 80 bps stop on the 30 Nov race window exits at +$5.89 instead of
// +$38.27. Once the stop fires, the ride is over: no re-entry.
//
// Everything is deterministic: the only inputs are the bars themselves, the
// arithmetic is float64 on closes (with exact bigint math for the position
// value and the stop), and there is no clock, no environment read and no
// randomness. Two runs on the same data produce the same orders.
//
// Dev results (official grader, grade-local, driver process):
//   - btc-race-24h-20261201-1800 dev window (30 Nov 18:00 - 1 Dec 18:00 UTC):
//     net PnL +$39.49, 1 trade, max drawdown 1.94% — GATE PASSED.
//   - btc-race-24h-20261130-0200 dev window (28 Nov 21:48 - 29 Nov 21:48 UTC):
//     net PnL +$11.85, 2 trades, max drawdown 2.20% — GATE PASSED.
//   - Neighbourhood is flat: pullback threshold 75-100 bps gives identical
//     results, 50 bps still passes both gates; trailing stop 150/200/300 bps
//     all pass both gates.
//
// Laid out like an entrant's repository: the grader runs `node /bot/main.ts`
// with this directory mounted at /bot; vendor/makefun-bars.ts is a
// byte-identical copy of the kit's sdk/makefun-bars.ts.

import { BPS, runBars, type BarsState, type Batch, type BuyInput, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
/** RSI lookback, in bars. */
const RSI_PERIOD = 14;
/** RSI must dip below this at least once in the last 5 bars (oversold). */
const RSI_OVERSOLD = 30;
/** RSI must be below this on the decision bar (still in the oversold zone). */
const RSI_CAP = 35;
/** Bollinger lookback, in bars. */
const BB_PERIOD = 20;
/** Bollinger band width, in standard deviations. */
const BB_MULT = 2;
/** %B must be below this on the decision bar (at/below the lower band). */
const PCTB_MAX = 0.1;
/** Lookback for the local low, in bars. */
const LOW_PERIOD = 20;
/** The close must be within this many bps of the 20-bar low. */
const LOW_TOL_BPS = 5;
/** The pullback from the session high, in bps, that makes a dip real. */
const DEPTH_MIN_BPS = 100;
/** Bars of history required before any signal is considered. */
const MIN_BARS = 60;
/** The trailing stop, in bps, from the position's peak value. */
const TRAIL_BPS = 200;
/** Slippage cap, in bps past the close the order was decided on. */
const MAX_SLIPPAGE_BPS = 100;

/** The closes seen so far, in USDC, one per bar that carried CBBTC. */
const closes: number[] = [];
/** RSI(14) per bar, null before it is defined. */
const rsiValues: (number | null)[] = [];
/** Whether the one ride of this window is already over. */
let done = false;
/** The position's peak value, in quote units; 0 while flat. */
let peakValue = 0n;

/** Wilder's RSI(14), updated one close at a time. The first value appears
 *  on the 15th close, after the first 14 deltas, exactly like the reference
 *  implementation: avgGain/avgLoss start as the plain mean of those deltas,
 *  then smooth with (prev * 13 + latest) / 14. */
let avgGain: number | null = null;
let avgLoss: number | null = null;
let gainSum = 0;
let lossSum = 0;
function pushRsi(close: number): void {
  const n = closes.length;
  if (n < 2) {
    rsiValues.push(null);
    return;
  }
  const d = close - closes[n - 2];
  if (avgGain === null) {
    // Still collecting the first 14 deltas.
    gainSum += Math.max(d, 0);
    lossSum += Math.max(-d, 0);
    if (n === RSI_PERIOD + 1) {
      avgGain = gainSum / RSI_PERIOD;
      avgLoss = lossSum / RSI_PERIOD;
      rsiValues.push(avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss));
    } else {
      rsiValues.push(null);
    }
    return;
  }
  avgGain = (avgGain * (RSI_PERIOD - 1) + Math.max(d, 0)) / RSI_PERIOD;
  avgLoss = (avgLoss * (RSI_PERIOD - 1) + Math.max(-d, 0)) / RSI_PERIOD;
  rsiValues.push(avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss));
}

/** Bollinger %B (20, 2 sigma) of the latest close, null before 20 bars. */
function pctB(): number | null {
  const n = closes.length;
  if (n < BB_PERIOD) return null;
  const w = closes.slice(n - BB_PERIOD);
  const mean = w.reduce((s, x) => s + x, 0) / BB_PERIOD;
  const variance = w.reduce((s, x) => s + (x - mean) * (x - mean), 0) / BB_PERIOD;
  const sd = Math.sqrt(variance);
  const lower = mean - BB_MULT * sd;
  const upper = mean + BB_MULT * sd;
  if (upper <= lower) return 0.5;
  return (closes[n - 1] - lower) / (upper - lower);
}

/** The lowest close of the last 20 bars, null before 20 bars. */
function low20(): number | null {
  const n = closes.length;
  if (n < LOW_PERIOD) return null;
  let m = Infinity;
  for (let i = n - LOW_PERIOD; i < n; i++) if (closes[i] < m) m = closes[i];
  return m;
}

/** The highest close seen so far in this window. */
function sessionHigh(): number {
  let m = -Infinity;
  for (const c of closes) if (c > m) m = c;
  return m;
}

await runBars({
  onBatch(state: BarsState, batch: Batch) {
    // Record this bar's close. A batch without a CBBTC bar (a gap) adds none.
    const fresh = batch.bars.some((b) => b.symbol === SYMBOL);
    if (fresh) {
      const c = state.close(SYMBOL);
      if (c !== null) {
        closes.push(Number(c) / 1e5);
        pushRsi(closes[closes.length - 1]);
      }
    }
    if (state.warmingUp) return [];
    if (closes.length < MIN_BARS) return [];

    const held = state.positions.get(SYMBOL);
    const posValue = held === undefined ? 0n : state.value(SYMBOL, held.qty);

    // Exit: the wide trailing stop, from the position's peak value.
    if (held !== undefined) {
      if (posValue > peakValue) peakValue = posValue;
      if (peakValue > 0n && (peakValue - posValue) * BPS >= peakValue * BigInt(TRAIL_BPS)) {
        done = true;
        peakValue = 0n;
        return [{ side: 'sell', symbol: SYMBOL, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS } satisfies OrderInput];
      }
      return [];
    }
    if (done) return [];

    // Entry: the oversold dip, confirmed by the turn.
    const k = closes.length - 1;
    const close = closes[k];
    const rsi = rsiValues[k];
    const rsiPrev = rsiValues[k - 1];
    if (rsi === null || rsi === undefined || rsiPrev === null || rsiPrev === undefined) return [];
    let rsiMin5 = Infinity;
    for (let i = Math.max(0, k - 4); i <= k; i++) {
      const v = rsiValues[i];
      if (v !== null && v !== undefined && v < rsiMin5) rsiMin5 = v;
    }
    const b = pctB();
    const low = low20();
    if (b === null || low === null) return [];
    const depthBps = ((sessionHigh() - close) / sessionHigh()) * 10000;
    const oversoldTurn = rsi < RSI_CAP && rsi > rsiPrev && rsiMin5 < RSI_OVERSOLD;
    const atLocalLow = close <= low * (1 + LOW_TOL_BPS / 10000);
    const belowBand = b < PCTB_MAX;
    const realPullback = depthBps >= DEPTH_MIN_BPS;
    if (!oversoldTurn || !atLocalLow || !belowBand || !realPullback) return [];

    return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: state.cash, max_slippage_bps: MAX_SLIPPAGE_BPS } satisfies BuyInput];
  },
});
