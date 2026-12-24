import type { Profile, ShelfData } from './client.ts'
import { playbackDetails, viewingSelection } from './handoff.ts'
import {
  liveController,
  type RemoteFrame,
  type SentTitle,
  type TitleAnswer,
  type TvTitle,
} from './live.ts'
import type { Question } from './question.ts'
import type { remoteLink, RemoteLinkState, RemoteTv } from './remote-link.ts'

// What the phone does with its open TVs outside the remote (#3037): the bar
// above the tabs, and Assistir na TV from a title's page.

const OPENING = 'A TV já está abrindo outro título. Tente de novo em instantes.'
const ANSWERS: Record<TitleAnswer, (tv: string) => string> = {
  opening: (tv) => `Abrindo em ${tv}.`,
  asking: () => 'Outro perfil está escolhido lá. Confirme na TV.',
  nobody: () => 'Na TV, escolha quem vai assistir e tente de novo.',
  busy: () => OPENING,
}

/** Assistir na TV: takes the TV, then plays there as the TV allows. It asks
 * which TV when several are open and none is in control, and asks before it
 * replaces what is on. */
export function watchOnTv(
  link: Pick<
    ReturnType<typeof remoteLink>,
    'state' | 'subscribe' | 'control' | 'send'
  >,
  { ask, say }: { ask: (q: Question) => void; say: (words: string) => void },
) {
  const playback = liveController(link.send)
  let frame: RemoteFrame | undefined
  let answer: RemoteLinkState['answer']
  /** The title for a TV the phone is still taking. */
  let waiting: { tv: RemoteTv; title: TvTitle; name: string } | undefined

  link.subscribe(() => {
    const state = link.state()
    if (state.frame !== frame) {
      frame = state.frame
      if (frame) playback.receive(frame)
    }
    if (state.answer !== answer) {
      answer = state.answer
      if (answer && state.tv) say(ANSWERS[answer.answer](state.tv.name))
    }
    if (waiting) settle(waiting, state)
  })

  function settle(
    { tv, title, name }: NonNullable<typeof waiting>,
    state: RemoteLinkState,
  ) {
    if (state.tv?.id === tv.id) {
      // What it plays comes right after it is taken.
      if (!state.frame) return
      waiting = undefined
      deliver(title, name)
    } else if (!state.tvs?.some(({ id }) => id === tv.id)) {
      waiting = undefined
      say(`${tv.name} não respondeu. Veja se o Finder está aberto nela.`)
    }
  }

  function deliver(title: TvTitle, name: string) {
    const { screen } = link.state()
    if (frame?.type === 'ready') return void playback.cast(title)
    if (frame?.type === 'state') {
      const replace = playback.cast(title)
      if (!replace) return say(OPENING)
      return ask({
        title: 'Substituir o que está passando na TV?',
        text: `${name} entra no lugar.`,
        answers: [
          {
            text: 'Substituir na TV',
            onPress: () => {
              if (!replace())
                say('A TV mudou de título. Toque em Assistir na TV de novo.')
            },
          },
        ],
      })
    }
    if (screen?.at === 'player') return say(OPENING)
    link.send({ type: 'title', ...title })
  }

  function take(tv: RemoteTv, title: TvTitle, name: string) {
    waiting = { tv, title, name }
    link.control(tv.id)
  }

  return (title: TvTitle, name: string) => {
    waiting = undefined
    const { tv, tvs = [] } = link.state()
    if (tv) return deliver(title, name)
    const [only, ...others] = tvs
    if (!only) return
    if (!others.length) return take(only, title, name)
    ask({
      title: 'Assistir em qual TV?',
      answers: tvs.map((each) => ({
        text: each.name,
        onPress: () => take(each, title, name),
      })),
    })
  }
}

/** The words of the bar above the tabs; none with no TV open. `take`: the
 * TV a tap takes, the only one there is. With several, the remote asks. */
export function tvBar({ tv, tvs = [] }: Pick<RemoteLinkState, 'tv' | 'tvs'>) {
  if (tv) return { title: 'Controlando a TV', detail: tv.name }
  const [only, ...others] = tvs
  if (!only) return
  return others.length
    ? { title: 'Controlar uma TV', detail: `${tvs.length} abertas` }
    : { title: 'Controlar a TV', detail: only.name, take: only.id }
}

/** On the TV: what a phone's title opens. The player starts with nothing on
 * and takes `cast` as it takes a title sent to it: at once for the profile
 * chosen here, and only after it asks for any other. */
export function titleFromPhone(
  cast: SentTitle,
  shell?: {
    household: string
    viewers: Profile[]
    chooser: Profile
    shelf: Pick<ShelfData, 'films' | 'rows' | 'series' | 'unfinished'>
  },
): { answer: TitleAnswer; viewing?: object } {
  if (!shell) return { answer: 'nobody' }
  const selection = viewingSelection(shell.viewers, shell.chooser)
  const { films, rows = [], series = [], unfinished = [] } = shell.shelf
  // The name and the wide image of the loading screen (#3182), for what this
  // TV already lists: a phone sends neither.
  const listed = [
    ...unfinished,
    ...films,
    ...rows.flatMap((row) => row.films),
    ...series,
  ]
  return {
    answer: selection.chooser === cast.chooser ? 'opening' : 'asking',
    viewing: {
      household: shell.household,
      ...selection,
      films: [...new Map(listed.map((film) => [film.id, film])).values()].map(
        playbackDetails,
      ),
      cast,
    },
  }
}
