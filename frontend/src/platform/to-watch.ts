import {
  toWatch,
  type Engine,
  type ErrorOutput,
  type Outcome,
  type ProfileAsked,
  type ToWatchRequest,
} from '@filmes/engine'
import { kindSides } from '@filmes/finder/kind-choices'
import {
  toWatchFields,
  type ToWatchFields,
  type ToWatchView,
} from '@filmes/finder/to-watch'
import { titleCards } from './title-cards'

// Para ver's builder (#3682, ADR 0017): the one place the server fills `ToWatchView`. The site's server function,
// the phone's `/api/pessoal/para-ver` and the TV's `/api/tv/para-ver` answer what this builds. Server only.

const SITUATION = {
  comecados: 'started',
  'minha-lista': 'list',
  pausadas: 'paused',
  larguei: 'left',
} as const satisfies Record<
  NonNullable<ToWatchFields['situacao']>,
  ToWatchRequest['situation']
>

const SORT = {
  prevista: 'predicted',
  curtos: 'shortest',
  titulo: 'title',
} as const satisfies Record<
  NonNullable<ToWatchFields['ordem']>,
  ToWatchRequest['sort']
>

/** Whose Para ver: the profile in use, in all her Casas, or in the one Casa of a device or a browser. */
type Whose = { readonly person: string } | ProfileAsked

/** The page `asked` names, by an address's words and the `cursor` of the page before; `available` says whether an
 * episode plays, and `log` why the engine refused. The routes call it as `ownToWatch` (`households.ts`). */
export async function toWatchPage(
  engine: Engine,
  whose: Whose,
  asked: Readonly<Record<string, unknown>>,
  available: Parameters<typeof toWatch>[1],
  log: (outcome: { output: ErrorOutput }) => void,
): Promise<Outcome<ToWatchView>> {
  const { person } = whose
  const { situacao, ordem, ...kinds } = toWatchFields(asked)
  const { cursor } = asked
  const read = await engine.run(
    toWatch(
      {
        ...('access' in whose && { profile: whose }),
        ...(situacao && { situation: SITUATION[situacao] }),
        ...(ordem && { sort: SORT[ordem] }),
        kinds: kindSides(kinds),
        ...(typeof cursor === 'string' && cursor !== '' && { cursor }),
      },
      available,
    ),
    { owner: person },
  )
  if (read.exitCode !== 0) {
    log(read)
    return read
  }
  const { titles, ...page } = read.output
  const cards = await titleCards(
    engine,
    person,
    titles.map((title) => ({
      id: title.id,
      known: title,
      ...(title.predicted && { predicted: title.predicted }),
    })),
    log,
  )
  const startedOf = new Map(
    titles.flatMap(({ id, started }) => (started ? [[id, started]] : [])),
  )
  const stateOf = new Map(
    titles.flatMap(({ id, state }) => (state ? [[id, state]] : [])),
  )
  return {
    ...read,
    output: {
      ...page,
      films: cards.map((card) => {
        const started = startedOf.get(card.id)
        const state = stateOf.get(card.id)
        if (state) return { ...card, state }
        return started ? { ...card, ...started, started: true as const } : card
      }),
    },
  }
}
