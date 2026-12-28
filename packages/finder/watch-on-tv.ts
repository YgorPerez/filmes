import type { Profile, ShelfData } from './client.ts'
import { playbackDetails, viewingSelection } from './handoff.ts'
import {
  CANCEL,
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

/** `busy` is not here: it asks. */
const ANSWERS: Record<Exclude<TitleAnswer, 'busy'>, (tv: string) => string> = {
  opening: (tv) => `Abrindo em ${tv}.`,
  asking: () => 'Outro perfil está escolhido lá. Confirme na TV.',
  waiting: () =>
    'Na TV, escolha quem vai assistir. O título começa em seguida.',
  nobody: () => 'Na TV, escolha quem vai assistir e tente de novo.',
  declined: () => 'A TV não aceitou o título.',
}
/** Only a TV with an app from before #4921 refuses what she confirmed. */
const OLDER =
  'O Finder desta TV não troca o que ela está fazendo agora. Feche o título na TV ou atualize o app dela e tente de novo.'
/** How long an older TV has to let go of what it opens. */
const OLDER_MS = 60_000
/** The TV closed, or its connection did. */
export const AWAY = (tv = 'A TV') =>
  `${tv} não respondeu. Veja se o Finder está aberto nela.`

/** What came of a title: the TV's answer or, without one, `away`: it is
 * gone, `no_tv`: none is open. */
export type Said = TitleAnswer | 'away' | 'no_tv'

/** The question of several TVs, from a title's page. */
export const WHICH_TV = 'Assistir em qual TV?'

/** Who asked for the title, and hears how it goes. */
type Asker = {
  ask: (q: Question) => void
  say: (words: string, answer: Said) => void
  /** The question of several TVs. */
  which?: string
  /** The player already chose this ID before saving its place. */
  selected?: string
  /** The TV it goes to, once there is one to wait for. */
  taking?: (tv: string) => void
  /** Right before the TV gets it. */
  sent?: () => void
}

/** Whether the TV opens, plays or is stuck on a title. One that waits for a
 * title may have its player on the screen. */
const has = ({ frame, screen }: RemoteLinkState) =>
  frame?.type === 'state' ||
  (frame !== undefined && 'loading' in frame && frame.loading !== undefined) ||
  (frame?.type !== 'ready' && screen?.at === 'player')

/** Assistir na TV: takes the TV, then plays there as the TV allows. It asks
 * which TV when several are open and none is in control, and asks before it
 * replaces what is on. */
export function watchOnTv(
  link: Pick<
    ReturnType<typeof remoteLink>,
    'state' | 'subscribe' | 'control' | 'send'
  >,
  page: Asker,
  now = Date.now,
) {
  /** The answers are for the last one who asked. */
  let asker = page
  const say = (words: string, given: Said) => asker.say(words, given)
  const playback = liveController(link.send, now)
  let frame: RemoteFrame | undefined
  let answer: RemoteLinkState['answer']
  /** The title for a TV the phone is still taking. */
  let waiting: { tv: RemoteTv; title: TvTitle; name: string } | undefined
  /** The last title sent, and whether she said yes to replacing with it. */
  let sent: { title: TvTitle; name: string; confirmed: boolean } | undefined
  /** The one an older TV gets once it lets go of what it opens. `left`: it was
   * told to. */
  let after: { title: TvTitle; until: number; left?: boolean } | undefined

  link.subscribe(() => {
    const state = link.state()
    if (state.frame !== frame) {
      frame = state.frame
      if (frame) playback.receive(frame)
    }
    if (state.answer !== answer) {
      answer = state.answer
      if (answer && state.tv) answered(answer.answer, state.tv.name)
    }
    if (waiting) settle(waiting, state)
    if (after) replaceOlder(after)
  })

  function answered(given: TitleAnswer, tv: string) {
    if (given !== 'busy') return say(ANSWERS[given](tv), given)
    // It opened another as this one went.
    if (sent && !sent.confirmed) return confirm(sent.title, sent.name)
    say(OLDER, given)
  }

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
      say(AWAY(tv.name), 'away')
    }
  }

  /** As this TV takes it: one from before #3768 starts where the server
   * knows. */
  function fitting({ position, ...plain }: TvTitle): TvTitle {
    const place =
      position !== undefined && link.state().accepts?.includes('place')
    return place ? { ...plain, position } : plain
  }

  /** For a TV with no player open: one that can keeps the title until someone
   * is chosen there (#4924). */
  const waits = () =>
    link.state().accepts?.includes('wait') ? { wait: true } : {}

  /** With nothing on the title goes at once; over what the TV opens, plays or
   * is stuck on, only after she says yes. */
  function deliver(title: TvTitle, name: string) {
    if (has(link.state())) return confirm(title, name)
    sent = { title, name, confirmed: false }
    asker.sent?.()
    const target = fitting(title)
    if (!playback.cast(target))
      link.send({ type: 'title', ...waits(), ...target })
  }

  function confirm(title: TvTitle, name: string) {
    asker.ask({
      title: 'Substituir o que está passando na TV?',
      text: `${name} entra no lugar.`,
      answers: [
        {
          text: 'Substituir na TV',
          onPress: () => {
            asker.taking?.(link.state().tv?.name ?? '')
            asker.sent?.()
            sent = { title, name, confirmed: true }
            replace(title)
          },
        },
      ],
    })
  }

  /** In the place of whatever the TV has by now, and not of what it had when
   * she was asked. */
  function replace(title: TvTitle) {
    if (link.state().accepts?.includes('replace'))
      return link.send({
        type: 'title',
        replace: true,
        ...waits(),
        ...fitting(title),
      })
    after = { title, until: now() + OLDER_MS }
    replaceOlder(after)
  }

  /** A TV from before #4921 only replaces what plays. One that opens a title
   * is told to leave it, by Cancelar or, on a question without it, by Voltar,
   * and gets this one then; one that shows no button gets it once the first plays. */
  function replaceOlder(next: NonNullable<typeof after>) {
    if (now() > next.until) after = undefined
    else if (playback.cast(fitting(next.title))) after = undefined
    else if (!has(link.state())) {
      after = undefined
      link.send({ type: 'title', ...fitting(next.title) })
    } else if (frame && 'loading' in frame && !next.left) {
      const choices = frame.loading?.choices
      if (!choices?.length) return
      next.left = true
      if (choices.includes(CANCEL))
        return link.send({ type: 'choose', value: CANCEL })
      for (const action of ['down', 'up'] as const)
        link.send({ type: 'key', key: 'back', action })
    }
  }

  function take(tv: RemoteTv, title: TvTitle, name: string) {
    waiting = { tv, title, name }
    asker.taking?.(tv.name)
    link.control(tv.id)
  }

  const drop = () => {
    waiting = undefined
    after = undefined
  }
  /** `by`: the player's own Ver na TV (#3768), which asks and says over it.
   * Gives back what forgets a title still on its way to the TV. */
  return (title: TvTitle, name: string, by = page) => {
    drop()
    asker = by
    const { tv, tvs = [] } = link.state()
    if (by.selected !== undefined && tv?.id !== by.selected) {
      const chosen = tvs.find(({ id }) => id === by.selected)
      if (chosen) take(chosen, title, name)
      else say(AWAY(), 'away')
      return drop
    }
    if (tv) {
      // Over what plays it asks first.
      if (!has(link.state())) asker.taking?.(tv.name)
      deliver(title, name)
      return drop
    }
    const [only, ...others] = tvs
    if (!only) say('Nenhuma TV com o Finder aberto agora.', 'no_tv')
    else if (!others.length) take(only, title, name)
    else
      asker.ask({
        title: asker.which ?? WHICH_TV,
        answers: tvs.map((each) => ({
          text: each.name,
          onPress: () => take(each, title, name),
        })),
      })
    return drop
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
  sent: SentTitle,
  shell?: {
    household: string
    viewers: Profile[]
    chooser: Profile
    shelf: Pick<ShelfData, 'films' | 'rows' | 'series' | 'unfinished'>
  },
): { answer: TitleAnswer; viewing?: object } {
  if (!shell) return { answer: 'nobody' }
  // Nothing is on there: it replaces nothing.
  const cast = { ...sent }
  delete cast.replace
  delete cast.wait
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
