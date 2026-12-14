import type { FilmActionCommand } from '#/content/catalog-inputs'
import {
  type Result,
  authorize,
  identity,
  isResult,
  destination,
  failureOf,
} from './form-post'
// The film page's actions (#473): a Nota, a Veto on the film or one taken
// out, a Declarado about it (or a change to one, #1542), the film on her
// Lista do filmes or off it (#970).
// Each is a `pessoa` action the engine already has, run through `People`
// as the logged-in Dono on herself, who signs the commit; then back to
// `/filme/<id>`, which reads the change. Server only.

import type { ErrorOutput, Outcome } from '@filmes/engine'
import {
  parseFilmAction,
  TODAY,
  type FilmAction,
  type FilmNotice,
  type FilmRefusal,
} from '#/content/film-action'
import type { PersonAction, PersonDone } from '#/content/person-action'
import { logEngineError } from './engine'
import type { Owner } from './owners'
import { appPeople, type People } from './people'

/** Where what the page writes says it came from. */
const SOURCE = 'página do filme'

const NOTICES: Record<FilmAction['kind'], FilmNotice> = {
  rate: 'nota',
  veto: 'vetado',
  unveto: 'veto-removido',
  state: 'declarado',
  want: 'na-lista',
  unwant: 'fora-da-lista',
  watch: 'vez',
}

const rating = (r: number) => `${r}/10`

/** A Nota: a new one is a watch of today (#1742), whose form changes the
 * day; one that replaces another edits it. */
function rateActions(
  action: Extract<FilmAction, { kind: 'rate' }>,
  film: string,
): PersonAction[] {
  if (action.replaces !== undefined)
    return [
      {
        kind: 'edit',
        what: 'seen',
        id: action.replaces,
        rating: rating(action.rating),
        source: SOURCE,
      },
    ]
  return [
    {
      kind: 'seen',
      film,
      rating: rating(action.rating),
      source: SOURCE,
      watched: TODAY,
    },
  ]
}

/** A Declarado on the film, new or replacing hers. */
function stateActions(
  action: Extract<FilmAction, { kind: 'state' }>,
  film: string,
): PersonAction[] {
  if (action.replaces !== undefined)
    return [
      {
        kind: 'edit',
        what: 'stated',
        id: action.replaces,
        text: action.text,
        target: film,
        reaction: action.reaction,
        source: SOURCE,
      },
    ]
  return [
    {
      kind: 'state',
      text: action.text,
      target: film,
      ...(action.reaction === null ? {} : { reaction: action.reaction }),
      source: SOURCE,
    },
  ]
}

/** The `pessoa` actions that make up the film action, run in turn. */
function personActions(action: FilmAction, film: string): PersonAction[] {
  switch (action.kind) {
    case 'rate':
      return rateActions(action, film)
    case 'veto':
      return [{ kind: 'veto', text: action.text, target: film, group: false }]
    case 'unveto':
      return [{ kind: 'remove', what: 'veto', id: action.id }]
    case 'state':
      return stateActions(action, film)
    case 'watch': {
      const { kind: _kind, id, ...watch } = action
      return [{ kind: 'edit', what: 'seen', id, ...watch }]
    }
    case 'want':
      return [{ kind: 'want', film }]
    case 'unwant':
      return [{ kind: 'unwant', film }]
  }
}

/** Runs the actions in turn, stopping at the first refusal. A Nota that
 * replaces one out of her file (an import's) cannot edit it: it is a new
 * Nota, today's, which wins. */
async function run(
  people: People,
  owner: Owner,
  action: FilmAction,
  film: string,
): Promise<Outcome<PersonDone>> {
  let done: Outcome<PersonDone> = { exitCode: 0, output: 'igual' }
  for (const step of personActions(action, film)) {
    done = await people.act(owner.person, step, owner)
    if (
      done.exitCode !== 0 &&
      done.output.error.code === 'unknown_seen' &&
      action.kind === 'rate'
    )
      return run(people, owner, { ...action, replaces: undefined }, film)
    if (done.exitCode !== 0) return done
  }
  return done
}

function refusalOf(outcome: { output: ErrorOutput }): FilmRefusal {
  const { code } = outcome.output.error
  if (code === 'invalid_usage') return 'pedido'
  if (code.startsWith('unknown_') || code.startsWith('ambiguous_'))
    return 'item'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** `POST /filme/<id>/acao`: runs the form's action as the logged-in Dono
 * on herself and goes back to the film's page saying what happened
 * (`?feito=`) or why not (`?erro=`). Only a Dono, and only a form of this
 * site: the page gate does not cover this route. */
export async function filmAction(
  request: FilmActionCommand,
  film: string,
  owner: Owner | null,
  people: People,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const back = (query: string) =>
    destination(`/filme/${encodeURIComponent(film)}?${query}`)
  const action = parseFilmAction(request.data)
  if (action === null) return back('erro=pedido')
  const outcome = await run(people, poster, action, film)
  if (outcome.exitCode !== 0) return back(`erro=${refusalOf(outcome)}`)
  const notice = outcome.output === 'igual' ? 'igual' : NOTICES[action.kind]
  return back(`feito=${notice}`)
}

/** The action route for the app: the logged-in Dono, the process's
 * engine. */
export const serveFilmAction = async (
  request: FilmActionCommand,
  film: string,
) => {
  const { owner, origin } = await identity(request.http)
  return filmAction(request, film, owner, appPeople(), origin)
}
