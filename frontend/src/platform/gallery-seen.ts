// The Galeria's one-tap Já vi (#562, map #452): what the strip on a poster
// says, written to the logged-in Dono's own file through the `pessoa`
// actions that exist (a Já visto with or without a Nota, `personSeen`; the
// Reveria's Declarado, `personState`), and "Desfazer", which takes back
// the Fatos it has just written (`personRemove`). Server only.

import {
  RATING_SCREEN_SOURCE,
  REWATCH_TEXT,
  personRemove,
  personSeen,
  personState,
  type Engine,
  type ErrorOutput,
  type Outcome,
} from '@filmes/engine'
import {
  parseSeen,
  type SeenAnswer,
  type SeenRefusal,
  type SeenRequest,
  type UndoToken,
} from '#/content/gallery-seen'
import { appEngine, logEngineError } from './engine'
import { appPoster, failureOf, formPoster } from './form-post'
import type { Viewer } from './gallery-rating'

type Mark = Extract<SeenRequest, { kind: 'mark' }>

function refusalOf(outcome: { output: ErrorOutput }): SeenRefusal {
  const { code } = outcome.output.error
  if (code === 'unknown_target') return 'alvo'
  if (code === 'invalid_usage') return 'pedido'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** The Fato just written, if it is new: "Desfazer" takes only that back. */
const undoOf = (
  kind: 'seen' | 'stated',
  written: { readonly new: boolean; readonly factId: string },
): UndoToken[] => (written.new ? [`${kind}:${written.factId}`] : [])

/** The Já visto, and for a Reveria her Declarado after it. */
async function mark(
  engine: Engine,
  by: { person: string; author: { name: string; email: string } },
  { film, said }: Mark,
): Promise<Outcome<SeenAnswer>> {
  const owner = { owner: by.person }
  const seen = await engine.run(
    personSeen({
      ...by,
      film,
      rating: typeof said === 'number' ? `${said}/10` : undefined,
      source: RATING_SCREEN_SOURCE,
    }),
    owner,
  )
  if (seen.exitCode !== 0) return seen
  const undo = undoOf('seen', { new: seen.output.new, ...seen.output.seen })
  const stamp = typeof said === 'number' ? said : 'seen'
  if (said !== 'rewatch') return { exitCode: 0, output: { mark: stamp, undo } }
  const stated = await engine.run(
    personState({
      ...by,
      text: REWATCH_TEXT,
      target: film,
      specific: true,
      source: RATING_SCREEN_SOURCE,
    }),
    owner,
  )
  if (stated.exitCode !== 0) return stated
  return {
    exitCode: 0,
    output: {
      mark: stamp,
      undo: [
        ...undo,
        ...undoOf('stated', {
          new: stated.output.new,
          ...stated.output.stated,
        }),
      ],
    },
  }
}

/** Takes the tokens' Fatos out of her file, one by one. */
async function undo(
  engine: Engine,
  by: { person: string; author: { name: string; email: string } },
  tokens: readonly UndoToken[],
): Promise<Outcome<SeenAnswer>> {
  for (const token of tokens) {
    const [kind, ...id] = token.split(':')
    const removed = await engine.run(
      personRemove({
        ...by,
        kind: kind === 'stated' ? 'stated' : 'seen',
        id: id.join(':'),
      }),
      { owner: by.person },
    )
    if (removed.exitCode !== 0) return removed
  }
  return { exitCode: 0, output: { mark: null, undo: [] } }
}

/** `POST /galeria/ja-vi`: writes what the strip says to the logged-in
 * Dono, who signs the commit, and answers the page's script in JSON. */
export async function markSeenAction(
  request: Request,
  owner: Viewer | null,
  engine: Engine,
  origin: string | undefined,
): Promise<Response> {
  const poster = formPoster(request, owner, origin)
  if (poster instanceof Response) return poster
  const answer = (body: SeenAnswer) =>
    Response.json(body, { headers: { 'Cache-Control': 'no-store' } })
  const asked = parseSeen(await request.formData())
  if (asked === null) return answer({ error: 'pedido' })
  const by = {
    person: poster.person,
    author: { name: poster.name, email: poster.email },
  }
  const outcome =
    asked.kind === 'mark'
      ? await mark(engine, by, asked)
      : await undo(engine, by, asked.tokens)
  return answer(
    outcome.exitCode === 0 ? outcome.output : { error: refusalOf(outcome) },
  )
}

/** The Já vi for the app, as the logged-in Dono. */
export const serveMarkSeen = async (request: Request) => {
  const { owner, origin } = await appPoster(request)
  return markSeenAction(request, owner, appEngine(), origin)
}
