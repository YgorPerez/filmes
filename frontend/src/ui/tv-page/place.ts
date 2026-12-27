import type { Asking } from './site'

// Where the person is in the title (ADR 0014, "Film playback position"): read
// as it opens, and saved over the revisions last acknowledged, one write at a
// time. A write the server refuses means another device has the place by now,
// and this viewing writes no more.

export type Sample = { position: number; duration: number; completed: boolean }
type Saved = { position: number; revisions: number[] }

export function placeOf(ask: Asking, body: { episodeId?: string }) {
  let saved: Saved | undefined
  let last: Sample | undefined
  let waiting: Sample | undefined
  let writing: Promise<void> | undefined
  let given = false

  /** The kind of failure, or undefined once the server has it. */
  async function write({ position, duration, completed }: Sample) {
    const answer = await ask('posicao', {
      ...body,
      position: completed ? 0 : position,
      revisions: saved!.revisions,
      ...(duration > 0 && { duration }),
      ...(body.episodeId !== undefined && { completed }),
    })
    if (answer?.status === 200) {
      saved = answer.body as Saved
      return true
    }
    if (answer && answer.status < 500 && answer.status !== 429) given = true
    console.warn('TV page: place not saved', answer?.status ?? 'no answer')
    return false
  }
  async function drain() {
    while (waiting && !given) {
      const sample = waiting
      waiting = undefined
      if (await write(sample)) last = sample
      else {
        // A newer one took its place meanwhile, or it goes with the next.
        waiting = waiting ?? sample
        return
      }
    }
  }
  const same = (a?: Sample, b?: Sample) =>
    a?.position === b?.position && a?.completed === b?.completed
  return {
    /** In ms; or the status of the refusal, 0 when no answer came. */
    async read(): Promise<number | { status: number; error?: string }> {
      const answer = await ask('posicao', body)
      if (answer?.status !== 200)
        return {
          status: answer?.status ?? 0,
          error: (answer?.body as { error?: string } | null)?.error,
        }
      saved = answer.body as Saved
      return saved.position
    },
    /** Whether nothing of this viewing is left to save. */
    async save(sample: Sample): Promise<boolean> {
      if (!saved || given) return true
      // What waits is older than this one.
      if (writing || !same(sample, last)) waiting = sample
      writing = writing ?? drain().then(() => (writing = undefined))
      await writing
      return given || !waiting
    },
  }
}
export type Place = ReturnType<typeof placeOf>
