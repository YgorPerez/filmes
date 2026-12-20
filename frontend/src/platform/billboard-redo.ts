import {
  sessionRedoRequest,
  recommendSession,
  withAddition,
  type BillboardReply,
  type Engine,
  type RequestReading,
} from '@filmes/engine'

// Web and Finder keep the same positions and use the same comments and
// exceptions when the host's reply calls for a new version.
export async function redoBillboard(
  { run }: Engine,
  owner: string,
  { session: { id }, moods, panel, keep, bringBack, comments }: BillboardReply,
  reading: RequestReading | null = null,
) {
  const redoRequest = () => run(sessionRedoRequest(id))

  const asked = await redoRequest()
  if (asked.exitCode !== 0) return asked
  const chosen = {
    ...asked.output,
    ...(moods !== null && { moods: [...moods] }),
    ...(panel !== null && { panel }),
  }
  const redoList = (request: Parameters<typeof recommendSession>[0]) =>
    run(recommendSession(request), { owner })
  return redoList({
    ...(reading ? withAddition(chosen, reading.request) : chosen),
    keep: [keep.join(',')],
    // Trazer de volta (#538): the films come in at the end.
    ...(bringBack.length > 0 && { bringBack: [...bringBack] }),
    refillComments: comments.flatMap(({ comment }) => comment ?? []),
  })
}
