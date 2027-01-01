// Host deltas start at the point lookup. CDP replies may still be pending
// when the document check ends. Never wait for one to schedule a release.
export function voteClock(pairs = false) {
  const start = performance.now()
  const elapsed = () => performance.now() - start
  const command = () => ({
    ...(pairs
      ? ({ start: null, deadline: null, wake: null } as Record<
          'start' | 'deadline' | 'wake',
          number | null
        >)
      : {}),
    sent: null as number | null,
    ack: null as number | null,
    rejected: null as number | null,
  })
  let pointReturned: number | null = null
  const down = command()
  const up = command()
  return {
    timer(edge: 'down' | 'up', delay: number) {
      if (!pairs) return undefined
      const entry = edge === 'down' ? down : up
      entry.start = elapsed()
      entry.deadline = entry.start + delay
      return () => {
        entry.wake = elapsed()
      }
    },
    point() {
      pointReturned = elapsed()
    },
    send(type: unknown) {
      const entry =
        type === 'touchStart' ? down : type === 'touchEnd' ? up : null
      if (!entry) return undefined
      entry.sent = elapsed()
      return (accepted: boolean) => {
        if (accepted) entry.ack = elapsed()
        else entry.rejected = elapsed()
      }
    },
    snapshot: () => ({ pointReturned, down: { ...down }, up: { ...up } }),
  }
}

export type VoteClock = ReturnType<typeof voteClock>

export const voteDue = (ready: number, first: number | null) =>
  first === null ? ready + 500 : first + 2000

type EventTime = { type: string; at: number; capture: number }
export function voteTimes(
  events: EventTime[],
  ready: number,
  first: number | null,
) {
  const event = (type: string) => events.find((e) => e.type === type)
  const down = event('pointerdown')
  const up = event('pointerup')
  const click = event('click')
  const due = voteDue(ready, first)
  return {
    due,
    down: down?.at ?? null,
    up: up?.at ?? null,
    click: click?.at ?? null,
    downCapture: down?.capture ?? null,
    upCapture: up?.capture ?? null,
    clickCapture: click?.capture ?? null,
    hold: down && up ? up.at - down.at : null,
    late: down ? down.at - due : null,
    interval: down && first !== null ? down.at - first : null,
    sinceReady: down ? down.at - ready : null,
  }
}

type Answer = {
  taken: number | null
  landed: number | null
  strayed: number
  already: boolean
}
export async function voteFailure(
  answer: Answer | null,
  late: number,
  checkDeck: () => Promise<void>,
  pairs = false,
): Promise<VoteReason | null> {
  if (!answer) return 'missing-answer'
  if (answer.taken === null) return 'missing-sign'
  if (answer.landed === null) return 'missing-image'
  if (answer.strayed) return 'strayed'
  if (answer.already) return 'already'
  const missed = Math.abs(late) > 100
  if (missed && !pairs) return 'cadence'
  try {
    await checkDeck()
  } catch {
    // Report only the failed check, never page text or draft data.
    return 'deck'
  }
  return missed ? 'cadence' : null
}

export type VoteReason =
  | 'missing-answer'
  | 'missing-sign'
  | 'missing-image'
  | 'strayed'
  | 'already'
  | 'cadence'
  | 'deck'
  | 'open'
  | 'policy'
  | 'control'
  | 'missed-slot'
  | 'gesture'
  | 'reload'
