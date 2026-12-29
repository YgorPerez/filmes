// The time of a subtitle by the file's own ones, asked by a page (#5464): the
// page has the times (file-lines.ts) and the server has the lines
// (frontend/server/subtitles/file-reference.ts). Only times go to it.
import type { FileReference } from './file-lines.ts'
import type { SubtitleFit } from './subtitle-fit.ts'

/** What goes in `alignment`, in the body that asks for the title's subtitles. */
type ReferenceQuestion = {
  subtitle: string
  reference: { starts: number[]; whole: boolean }
  /** She asked again at this moment (ms): the lines around it say it. */
  from?: number
}

type ReferenceAnswer =
  | { answer: 'fitted' | 'right'; alignment: SubtitleFit }
  | { answer: 'unsure'; alignment: null; why?: string }

/** The file is one the server opened for the page, by the name it gave it. */
type OpenedQuestion = { subtitle: string; fileLines: string; from?: number }

/** What the server found in the file itself. */
type OpenedAnswer =
  | { answer: 'fitted'; alignment: SubtitleFit }
  | { answer: 'right' }
  | { answer: 'unsure'; why: string }

/** Sends the question: the status, and the body when it is one. */
type AskServer = (
  question: ReferenceQuestion | OpenedQuestion,
) => Promise<{ status: number; body?: unknown }>

/** What the file's own lines say of the subtitle: its fit, which for one that
 * is right moves nothing, or why nobody knows. */
export type FileFit =
  | { fit: SubtitleFit; right: boolean; by?: FileReference }
  | { fit?: undefined; why: string }

/** The id the server knows a subtitle by, in the address it plays from. */
export const subtitleId = (url: string) =>
  /\/([a-f0-9]{32})\.vtt(?:\?|$)/.exec(url)?.[1]

/** Asks by each track in turn, the best one first, until one fits: a track of
 * comments, or a mistimed one, fits nothing. A server from before #5460
 * refuses the question, and the search goes on by other ways. */
export async function fitByFile(
  references: readonly FileReference[],
  subtitle: string,
  ask: AskServer,
  from?: number,
): Promise<FileFit> {
  let why = 'no reference'
  for (const by of references) {
    const { starts, whole } = by
    const { status, body } = await ask({
      subtitle,
      reference: { starts, whole },
      ...(from !== undefined && { from }),
    })
    if (status !== 200) return { why: `http ${status}` }
    const said = body as ReferenceAnswer
    if (said.answer !== 'unsure')
      return { fit: said.alignment, right: said.answer === 'right', by }
    why = said.why ?? 'no answer'
    // Another source stood in for the subtitle, and its lines are not known.
    if (why === 'no lines' || why === 'off') break
  }
  return { why }
}

/** Asks by the name of the file, for a page that cannot read it (#5487): the
 * server reads its index. It throws when the server could not read it now,
 * which is worth asking again. */
export async function fitByOpenedFile(
  fileLines: string,
  subtitle: string,
  ask: AskServer,
  from?: number,
): Promise<FileFit> {
  const { status, body } = await ask({
    subtitle,
    fileLines,
    ...(from !== undefined && { from }),
  })
  if (status !== 200) return { why: `http ${status}` }
  const said = body as OpenedAnswer
  if (said.answer === 'right')
    return { fit: { ratio: 1, offset: 0 }, right: true }
  if (said.answer === 'fitted') return { fit: said.alignment, right: false }
  if (said.why === 'unread')
    throw Object.assign(new Error(said.why), { name: 'UnreadError' })
  return { why: said.why }
}
