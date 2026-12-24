// Acertar o corte (#2257) as a streak game (#2721): every hit makes the
// marker faster and the target narrower, down to their floors, and a miss
// starts over. The Android CutGame keeps the same rules, checked against
// cut-game-golden.json.

/** The game's numbers: the marker's period (a trip across and back) and the
 * target's width as a part of the ruler, centred on it. */
export const CUT_RULES = {
  startPeriodMs: 3000,
  speedUp: 0.85,
  minPeriodMs: 1000,
  startBand: 0.2,
  narrow: 0.85,
  minBand: 0.06,
} as const

/** Where the game stands: the marker was at `anchorCycle` of its trip at
 * `anchorMs`, and runs from there at `periodMs`. */
export type CutRound = {
  streak: number
  record: number
  periodMs: number
  band: number
  anchorMs: number
  anchorCycle: number
}

export type CutResult = { hit: boolean; round: CutRound }

/** The game on the loading screen; `last` is the last attempt. */
export type CutPlay = { round: CutRound; last?: CutResult }

function pace(streak: number) {
  const r = CUT_RULES
  return {
    periodMs: Math.max(
      r.minPeriodMs,
      Math.round(r.startPeriodMs * r.speedUp ** streak),
    ),
    band: Math.max(
      r.minBand,
      Math.round(r.startBand * r.narrow ** streak * 10_000) / 10_000,
    ),
  }
}

/** A new game at `nowMs`, with the device's record. */
export function cutStart(nowMs: number, record: number): CutRound {
  return { streak: 0, record, ...pace(0), anchorMs: nowMs, anchorCycle: 0 }
}

function cycle(round: CutRound, nowMs: number) {
  const at = round.anchorCycle + (nowMs - round.anchorMs) / round.periodMs
  return at - Math.floor(at)
}

/** The marker on the ruler, 0 at the start and 1 at the end. */
export function cutPosition(round: CutRound, nowMs: number) {
  return 1 - Math.abs(cycle(round, nowMs) * 2 - 1)
}

/** A tap or OK at `nowMs`: in the target the streak grows, outside it the
 * game starts over. The marker goes on from where it is. */
export function cutAttempt(round: CutRound, nowMs: number): CutResult {
  const hit = Math.abs(cutPosition(round, nowMs) - 0.5) <= round.band / 2
  const streak = hit ? round.streak + 1 : 0
  return {
    hit,
    round: {
      streak,
      record: Math.max(round.record, streak),
      ...pace(streak),
      anchorMs: nowMs,
      anchorCycle: cycle(round, nowMs),
    },
  }
}

/** What the game says after an attempt. */
export function cutText({ hit, round }: CutResult) {
  return `${hit ? 'Acertou!' : 'Errou!'} · Sequência ${round.streak} · Recorde ${round.record}`
}
