import type { Outcome } from '@filmes/engine'
import { TODAY, type FilmAction } from '#/content/person-action'
import { type PersonAction, type PersonDone } from '#/content/person-form'
import type { Acting, People } from './people'

/** Where what the page writes says it came from. */
const SOURCE = 'página do filme'

/** A film action made of `pessoa` actions: all but Não vi and its "Desfazer" (`unseeAction`). */
export type PersonFilmAction = Exclude<
  FilmAction,
  { kind: 'unsee' | 'restore' }
>

const rating = (r: number) => `${r}/10`

/** A Nota: a new one is a watch of today (#1742), whose form changes the day; one that replaces another edits it. */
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
function personActions(action: PersonFilmAction, film: string): PersonAction[] {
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
      if (!id) return [{ kind: 'seen', film, source: SOURCE, ...watch }]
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
export async function runFilmAction(
  people: People,
  owner: Acting,
  action: PersonFilmAction,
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
      return runFilmAction(
        people,
        owner,
        { ...action, replaces: undefined },
        film,
      )
    if (done.exitCode !== 0) return done
  }
  return done
}
