// Acertar o corte (#2257) as a streak game (#2721): every hit makes the
// marker faster and the target narrower, down to their floors, and a miss
// starts over. It waits, idle, until a press starts it (#3181). The Android CutGame keeps the same rules, checked against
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

/** How long the loading screen waits before it says the game is there. */
export const CUT_HINT_MS = 5000

/** What the game says before the first attempt: `hint` while it waits, and
 * `prompt` once it started. `tv` is the remote's. */
export const CUT_WORDS = {
  hint: { touch: 'Toque para jogar', tv: 'OK para jogar' },
  prompt: {
    touch: 'Acertar o corte · Toque na hora certa',
    web: 'Acertar o corte · Toque ou Espaço na hora certa',
    tv: 'Acertar o corte · OK na hora certa',
  },
} as const

/** The game on the loading screen: idle until `round`, which the first press
 * gives it. `last` is the last attempt. */
export type CutPlay = {
  sinceMs: number
  record: number
  round?: CutRound
  last?: CutResult
  /** Stopped here, with a panel open over it (#3466). */
  pausedMs?: number
}

/** The game waiting for a press since `nowMs`, with the device's record. */
export function cutIdle(nowMs: number, record: number): CutPlay {
  return { sinceMs: nowMs, record }
}

/** A press at `nowMs`: the first one starts the game and is not scored, each
 * one after it is an attempt. */
export function cutPress(play: CutPlay, nowMs: number) {
  if (!play.round) return { ...play, round: cutStart(nowMs, play.record) }
  const last = cutAttempt(play.round, nowMs)
  return { ...play, record: last.round.record, round: last.round, last }
}

/** The game stops where it is at `nowMs`, its Sequência with it. */
export const cutPause = (play: CutPlay, nowMs: number): CutPlay =>
  play.pausedMs === undefined ? { ...play, pausedMs: nowMs } : play

/** The game goes on from where it stopped, as if no time had passed. */
export function cutResume(play: CutPlay, nowMs: number): CutPlay {
  const { pausedMs, round, ...rest } = play
  if (pausedMs === undefined) return play
  const away = nowMs - pausedMs
  return {
    ...rest,
    sinceMs: play.sinceMs + away,
    ...(round && { round: { ...round, anchorMs: round.anchorMs + away } }),
  }
}

/** How long until the hint shows, 0 when it is due; undefined once the game
 * started, which needs none. */
export function cutHintIn(play: CutPlay, nowMs: number) {
  if (play.round) return undefined
  return Math.max(0, play.sinceMs + CUT_HINT_MS - nowMs)
}

/** What the game says after an attempt. */
export function cutText({ hit, round }: CutResult) {
  return `${hit ? 'Acertou!' : 'Errou!'} · Sequência ${round.streak} · Recorde ${round.record}`
}
