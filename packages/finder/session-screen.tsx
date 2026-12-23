import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import {
  BackHandler,
  AccessibilityInfo,
  Animated,
  Easing,
  Image,
  Modal,
  ScrollView,
  Share,
  Text,
  View,
} from 'react-native'
import type { ViewNode } from './native-refs'
import type { TellForm } from './tell'
import { TellButton, TellScreen } from './tell-session'
import { BillboardEditor } from './billboard-editor'
import { BackLink, PageTitle, SectionTitle } from './page-parts'
import { Button } from './ui/button'
import { Choice, label, link, primaryLabel } from './access'
import { GroupDetails } from './title-sections'
import { More } from './card-menu'
import { alert, body, heading, Artwork, TitleCard } from './cinema'
import { sessionFollow } from './client'
import { PageSkeleton } from './page-skeleton'
import { readSessionScreen, type SessionAccess } from './session-access'
import {
  groupWhy,
  type GroupTitle,
  firstPractice,
  practiceCue,
  repeatPractice,
  sharedSides,
  sharedAnswer,
  sharedQuestion,
  currentReaction,
  type PendingReaction,
  reactionOptions,
  type SharedStage,
  type SharedChoice,
  voteLabel,
  practiceSteps,
  tryPractice,
  followEvery,
  sharedVoting,
  votingTransition,
  type SharedAction,
  cardNotes,
  inviteWords,
  tellFirst,
  missingOf,
  missingVotes,
  tonightCaption,
  type SessionCard,
  type SessionInvite,
  type SessionView,
  type SessionVote,
  type SharedVote,
  voteLines,
} from './session-view'
import { BarRoom } from './viewport-root'
import { landFocus } from './tv-focus'
import { ask } from './question'

// The Sessão on the phone and the TV (#2156, map #2146): the same view
// model the web's Cartaz reads, drawn here. The TV is the room's shared
// screen: the list, who still owes her Votos, the QR and the Código for the
// phones to join, and Hoje é este; it follows the Votos every few seconds.
// Who votes here (#2172), her Conta on a signed-in phone or the profile
// chosen on the TV, gives each card her Sim or Não, as the Link's swipe.

/** The invite as the device has it: on the TV, with its QR drawn natively. */
type DeviceInvite = SessionInvite & { qr?: string }

export type SessionScreenProps = {
  practiced: boolean
  finishPractice: () => void
  id: string
  tv: boolean
  /** Who reads, votes and confirms here (`session-access.ts`). */
  access: SessionAccess
  back: () => void
  /** "Voltar às Sessões" or "Voltar às Prateleiras". */
  backLabel: string
  originCard?: string
  open: (card: SessionCard) => void
  posterWidth: number
  /** The day it is here, ISO; a story fixes it. */
  today?: string
}

/** The device's own calendar day, ISO. */
function deviceDay() {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-')
}

export function SessionScreen(props: SessionScreenProps) {
  const { id, tv, access, back, backLabel, posterWidth } = props
  const [billboard, setBillboard] = useState(!!props.originCard)
  const shared = useRef(false)
  const read = access.read
  const generation = useRef(0)
  const [view, setView] = useState<SessionView | null>(null)
  const [failed, fail] = useState(false)
  const revision = useRef<string | undefined>(undefined)
  const show = useCallback((next: SessionView) => {
    shared.current = !!next.shared
    generation.current++
    revision.current = next.revision
    setView(next)
  }, [])
  // After her Confirmar or her Voto, the screen reads the Sessão again at
  // once: a não took the film out, a sim may have made the match.
  const again = async () => {
    const next = await readSessionScreen(read, id, undefined, shared.current)
    if (next) show(next)
  }
  const confirm = async (film: string) => {
    await access.confirmTonight(id, film)
    await again()
  }
  const vote = async (
    film: string,
    value: SharedVote,
    person?: string,
    action?: SharedAction,
  ) => {
    if (person) {
      if (!access.sharedVote) throw new Error('Shared voting unavailable')
      shared.current = true
      generation.current++
      return access.sharedVote(id, person, film, value, action)
    } else if (value === 'yes' || value === 'no')
      await access.vote(id, film, value)
    await again()
  }
  useEffect(() => {
    shared.current = false
    const follow = sessionFollow(async () => {
      const before = generation.current
      const next = await readSessionScreen(
        read,
        id,
        revision.current,
        shared.current,
      )
      return before === generation.current ? next : null
    }, show)
    readSessionScreen(read, id).then(
      (first) => first && show(first),
      () => fail(true),
    )
    const timer = setInterval(() => {
      if (follow.following()) void follow.check()
    }, followEvery(tv))
    return () => {
      follow.stop()
      clearInterval(timer)
    }
  }, [id, read, tv, show])
  const [individual, setIndividual] = useState(false)
  const choosing = !!view?.canShareVoting && !individual && !billboard
  useEffect(() => {
    if (!choosing) return
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      setBillboard(true)
      return true
    })
    return () => handler.remove()
  }, [choosing])
  const [form, tell] = useState<TellForm>()
  useEffect(() => {
    if (!form) return
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      tell(undefined)
      return true
    })
    return () => handler.remove()
  }, [form])
  if (form)
    return (
      <View className="gap-4 py-1">
        <BackLink
          preferred={false}
          label="Voltar à Sessão"
          onPress={() => tell(undefined)}
        />
        <TellScreen
          access={access}
          session={id}
          form={form}
          television={tv}
          done={() => {
            tell(undefined)
            void again().catch(() => undefined)
          }}
        />
      </View>
    )
  return (
    <ScrollView
      scrollEnabled={!choosing}
      // The app's frame already gives the margin (#2885); this scroll
      // takes it over, so the posters still reach the screen's edges. The
      // voting page needs only the room its buttons' ring paints (#2918).
      className={choosing ? '-m-1' : '-mx-5'}
      contentContainerClassName={choosing ? 'flex-1 p-1' : 'gap-4 px-5 py-1'}
    >
      {!choosing &&
        (!view?.shared || billboard || !view.canVote || view.matches) && (
          // The Sessão's own next step takes the TV's focus once it shows.
          <BackLink
            // A boolean always: without one BackLink takes the focus (#2709).
            preferred={
              !view ||
              (!!view.shared && !view.canVote && !view.tonight && !view.matches)
            }
            label={backLabel}
            onPress={back}
          />
        )}
      {view ? (
        <SessionBody
          key={id}
          {...props}
          individual={individual}
          mixed={() => setIndividual(true)}
          billboard={billboard}
          setBillboard={setBillboard}
          confirm={confirm}
          vote={vote}
          again={again}
          tell={tell}
          view={view}
        />
      ) : failed ? (
        <Text className={alert}>
          Não deu para abrir a Sessão. Confira a conexão e tente de novo.
        </Text>
      ) : (
        <PageSkeleton shape="list" poster={posterWidth} />
      )}
    </ScrollView>
  )
}

type Vote = (
  film: string,
  vote: SharedVote,
  person?: string,
  action?: SharedAction,
) => Promise<void>

function SessionBody({
  access,
  again,
  individual,
  mixed,
  billboard,
  setBillboard,
  practiced,
  finishPractice,
  view,
  tv,
  confirm,
  vote,
  open,
  originCard,
  posterWidth,
  today,
  tell: openTelling,
}: SessionScreenProps & {
  again: () => Promise<void>
  /** Opens Contar como foi over the Sessão. */
  tell: (form: TellForm) => void
  view: SessionView
  individual: boolean
  mixed: () => void
  billboard: boolean
  setBillboard: (show: boolean) => void
  confirm: (film: string) => Promise<void>
  vote: Vote
}) {
  const [reacting, setReacting] = useState<PendingReaction>()
  const [training, train] = useState(!practiced)
  const replay = (
    <Choice onPress={() => train(true)}>
      <Text className={label}>Treinar</Text>
    </Choice>
  )
  const [failed, fail] = useState<false | 'start' | 'turn'>(false)
  const [transition] = useState(votingTransition)
  const turn = billboard ? undefined : view.shared
  const voter = view.members.find((m) => m.person === turn?.person)
  const update = async (write?: () => Promise<void>) => {
    try {
      await transition.run(async () => {
        await again()
        fail(false)
      }, write)
    } catch {
      // Polling may already have revealed the committed turn. Keep the
      // read-only recovery action in focus until the explicit read succeeds.
      fail(failed || (turn ? 'turn' : 'start'))
    }
  }
  const active = currentReaction(turn, reacting)
  if (reacting && !active) setReacting(undefined)
  const stage = active?.stage ?? 'vote'
  const seen = stage !== 'vote'
  const backToCard = useCallback(() => {
    setReacting((previous) =>
      previous?.stage === 'rewatch'
        ? { ...previous, stage: 'reaction' }
        : undefined,
    )
  }, [])
  useEffect(() => {
    if (!seen || training) return
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      backToCard()
      return true
    })
    return () => back.remove()
  }, [seen, training, backToCard])
  const act = (
    person: string,
    action: SharedAction,
    id = '',
    value: SharedVote = 'yes',
  ) => update(() => vote(id, value, person, action))
  const error = failed && (
    <View className="gap-2">
      <Text accessibilityRole="alert" className={alert}>
        {sharedVoting.failure}
      </Text>
      <Choice preferred onPress={() => void update()}>
        <Text className={label}>{sharedVoting.refresh}</Text>
      </Choice>
    </View>
  )
  if (failed === 'start' || (failed && !turn)) return error
  if (view.matches)
    return <SharedMatches view={view} films={view.matches} confirm={confirm} />
  if (turn && voter && view.canVote) {
    const film =
      view.sharedCard ?? view.cards.find((c) => c.id === turn.films[turn.at])
    if (!film) {
      const { lead, starters } = sharedVoting.pause(turn, view.members)
      return (
        <>
          <PageTitle>{sharedVoting.lost}</PageTitle>
          <Text className={body}>{lead}</Text>
          {starters.map((member) => (
            <Choice
              key={member.person}
              onPress={() => void act(member.person, 'retry')}
            >
              <Text className={label}>{sharedVoting.retry(member.name)}</Text>
            </Choice>
          ))}
          {error}
          <Choice preferred onPress={() => setBillboard(true)}>
            <Text className={label}>Ver o Cartaz</Text>
          </Choice>
        </>
      )
    }
    if (training)
      return (
        <Practice
          tv={tv}
          posterWidth={posterWidth}
          close={() => {
            train(false)
            finishPractice()
          }}
        />
      )
    if (turn.handoff)
      return (
        <>
          <PageTitle>
            {tv ? 'Passe o controle para ' : 'Passe o celular para '}
            {voter.name}
          </PageTitle>
          <Text className={body}>{sharedVoting.count(turn.films.length)}</Text>
          <Choice
            primary
            preferred
            onPress={() => void act(voter.person, 'begin', film.id)}
          >
            <Text className={primaryLabel}>Sou {voter.name}, começar</Text>
          </Choice>
          {replay}
          <Choice quiet onPress={() => setBillboard(true)}>
            <Text className={link}>Ver o Cartaz</Text>
          </Choice>
          {error}
        </>
      )
    return (
      <>
        <View>
          <View className="flex-row items-center gap-2">
            <Choice
              compact
              quiet
              accessibilityLabel={
                stage === 'rewatch'
                  ? 'Voltar'
                  : seen
                    ? 'Voltar à votação'
                    : 'Voltar ao Cartaz'
              }
              onPress={() => (seen ? backToCard() : setBillboard(true))}
            >
              <Text className={label}>←</Text>
            </Choice>
            <Text
              accessibilityRole="header"
              accessibilityLabel={'Vez de ' + voter.name}
              numberOfLines={1}
              className={
                tv
                  ? 'flex-1 text-title-l text-fg'
                  : 'flex-1 text-title-s text-fg'
              }
            >
              Vez de {voter.name}
            </Text>
            {!seen && (
              <Choice
                quiet
                compact
                accessibilityLabel="Mais ações do filme"
                onPress={() =>
                  ask({
                    title: film.title,
                    text: 'Quer vetar este filme nas próximas sessões?',
                    answers: [
                      {
                        text: 'Nunca mais',
                        onPress: () =>
                          void act(voter.person, 'answer', film.id, 'never'),
                      },
                    ],
                  })
                }
              >
                <More />
              </Choice>
            )}
            <Choice
              compact
              quiet
              accessibilityLabel="Como votar"
              onPress={() => train(true)}
            >
              <Text className={label}>?</Text>
            </Choice>
          </View>
          <View className="min-h-12 flex-row flex-wrap items-center">
            <Text className={body}>
              Filme {turn.at + 1} de {turn.films.length}
            </Text>
            {/* At the right, the pass always last: Desfazer comes from the
             * second film on and moves nothing (#2885). */}
            <View className="ml-auto flex-row items-center">
              {!seen && turn.at > 0 && (
                <Choice
                  compact
                  quiet
                  onPress={() => void act(voter.person, 'undo', film.id)}
                >
                  <Text className={link}>Desfazer</Text>
                </Choice>
              )}
              {!seen && turn.canPass && (
                <Choice
                  quiet
                  compact
                  onPress={() => {
                    const pass = () => void act(voter.person, 'pass', film.id)
                    const question = sharedVoting.passQuestion(turn)
                    if (!question) return pass()
                    ask({
                      title: question,
                      cancel: sharedVoting.continueVoting,
                      answers: [
                        { text: sharedVoting.passAnyway, onPress: pass },
                      ],
                    })
                  }}
                >
                  <Text className={link}>{sharedVoting.pass}</Text>
                </Choice>
              )}
            </View>
          </View>
        </View>
        {!seen &&
          voteLines(film.namedVotes).map((line) => (
            <Text key={line} className={body}>
              {line}
            </Text>
          ))}
        <CardVote
          key={voter.person + film.id}
          card={{ ...film, vote: undefined }}
          shared={{
            tv,
            posterWidth,
            stage: stage === 'reaction' ? 'proposal' : stage,
            ask: (next) => setReacting({ turn, stage: next }),
          }}
          vote={(id, value) => {
            setReacting(undefined)
            return act(voter.person, 'answer', id, value)
          }}
        />
        {error}
      </>
    )
  }
  const choose = view.canShareVoting && !individual
  if (choose && !billboard)
    return (
      <Starter
        view={view}
        tv={tv}
        back={() => setBillboard(true)}
        mixed={mixed}
        start={(person) => void act(person, 'start')}
      />
    )
  const missing = missingVotes(missingOf(view.members, null))
  // While she has Votos to give, Votar is the velvet button (#2709).
  const resume = billboard && view.shared && view.canVote
  const chosen =
    view.tonight?.confirmed && view.members.length > 1
      ? view.cards.find((card) => card.id === view.tonight?.film)
      : undefined
  // The day after, also with nothing confirmed: the screen asks what they
  // watched (#2958).
  const over = tellFirst(view, today ?? deviceDay())
  const canTell = !view.shared && (view.tonight?.confirmed || over)
  const voting = choose || resume
  const telling = canTell && !voting && (!chosen || over)
  // One velvet button: the film until its night is over, then telling how
  // it went. The main one comes first.
  // "Hoje é este" goes away with the press that confirms it (#2884): the TV's
  // focus moves on to the night's next step.
  const landing = !originCard && !resume
  const tell = canTell && (
    <TellButton
      key="tell"
      access={access}
      session={view.id}
      told={!view.open}
      open={openTelling}
      primary={telling}
      preferred={telling && landing}
    />
  )
  const film = chosen && (
    <Choice
      key="open"
      primary={!telling}
      preferred={!telling && landing}
      onPress={() => open(chosen)}
    >
      <Text className={telling ? label : primaryLabel}>
        Abrir {chosen.title}
      </Text>
    </Choice>
  )
  return (
    <>
      <PageTitle>
        {view.kind === 'show' ? 'Sessão de séries' : 'Sessão de hoje'}
      </PageTitle>
      <Text className={body}>{view.request}</Text>
      {view.shortfall && (
        <Text accessibilityRole="alert" className={alert}>
          {view.shortfall}
        </Text>
      )}
      {view.tonight && (
        <Tonight
          view={view}
          confirm={confirm}
          tonight={view.tonight}
          main={!voting && !telling}
        />
      )}
      {telling ? [tell, film] : [film, tell]}
      <Members view={view} />
      {missing !== '' && <Text className={body}>{missing}</Text>}
      {resume && (
        <Choice preferred primary onPress={() => setBillboard(false)}>
          <Text className={primaryLabel}>{sharedVoting.resume}</Text>
        </Choice>
      )}
      {choose && (
        <Choice preferred primary onPress={() => setBillboard(false)}>
          <Text className={primaryLabel}>Votar</Text>
        </Choice>
      )}
      {view.editor && (
        <BillboardEditor
          key={view.editor.person + ':' + view.editor.version}
          editor={view.editor}
          view={view}
          access={access}
          tv={tv}
          again={again}
          details={(card) => (
            <CartazTitle
              card={card}
              tv={tv}
              preferred={false}
              open={open}
              group
            />
          )}
        />
      )}
      {view.invite && <Invite invite={view.invite} tv={tv} />}
      {/* To the screen's edges, with the first poster under the title: the
       * card's own 6px (its focus ring) come out of the page's margin. The
       * cards stretch to the tallest, so the votes under them line up
       * whatever each one says. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="-mx-5"
        contentContainerClassName="px-3.5 pb-1"
      >
        {view.cards.map((card, index) => (
          <View key={card.id} className="gap-1" style={{ width: posterWidth }}>
            <CartazTitle
              card={card}
              tv={tv}
              preferred={
                originCard
                  ? card.id === originCard
                  : !choose && !view.shared && index === 0 && !view.tonight
              }
              open={open}
              group={view.members.length > 1}
              listed
            />
            {!choose && !view.shared && view.canVote && (
              <CardVote card={card} vote={vote} />
            )}
          </View>
        ))}
      </ScrollView>
    </>
  )
}

/** Keep both the film and the opener mounted while the room looks at its
 * details. A refreshed list can reorder the film without changing its key. */
function CartazTitle({
  card,
  tv,
  preferred,
  open,
  group,
  listed = false,
}: {
  card: SessionCard
  tv: boolean
  preferred: boolean
  /** In the Sessão's own row: with Novo, who nominated it and what it broke
   * of the request, as tall as the row. */
  listed?: boolean
  open: SessionScreenProps['open']
  group: boolean
}) {
  const poster = useRef<ViewNode>(null)
  const why = useRef<ViewNode>(null)
  const [from, inspect] = useState<'poster' | 'why' | null>(null)
  const title = card.groupTitle
  const notes = listed ? cardNotes(card) : []
  const seal = listed && card.new ? 'Novo' : undefined
  const restore = useRef<ViewNode | null>(null)
  const close = () => {
    restore.current = from === 'poster' ? poster.current : why.current
    inspect(null)
  }
  // Android accepts focus requests only after the modal window is gone.
  useEffect(() => {
    if (from || !restore.current) return
    landFocus(tv, restore.current)
    restore.current = null
  }, [from, tv])
  // In the row the poster takes what is left, so what comes under it stands
  // at the same height on every card.
  const Poster = listed ? View : Fragment
  return (
    <>
      <Poster {...(listed && { className: 'grow' })}>
        <Choice
          ref={poster}
          card
          preferred={preferred && !from}
          accessibilityLabel={[
            card.number + '. ' + card.title,
            ...(seal ? [seal] : []),
            ...notes,
          ].join(', ')}
          onPress={() => (group && title ? inspect('poster') : open(card))}
        >
          <TitleCard
            seal={seal}
            film={
              group
                ? {
                    id: card.id,
                    title: card.title,
                    poster: card.poster,
                    year: card.year,
                    imdbRating: card.imdbRating,
                    kind: card.kind,
                  }
                : card
            }
          />
          {notes.map((note) => (
            <Text key={note} className="text-caption text-fg-2">
              {note}
            </Text>
          ))}
        </Choice>
      </Poster>
      {group && title && (
        // As wide as the poster over it, clear of the next card's.
        <View className="px-1.5">
          <Choice ref={why} onPress={() => inspect('why')}>
            <Text className={label}>{groupWhy}</Text>
          </Choice>
        </View>
      )}
      {title && from && (
        <RoomTitle
          card={card}
          title={title}
          tv={tv}
          expanded={from === 'poster'}
          close={close}
        />
      )}
    </>
  )
}

function RoomTitle({
  card,
  title,
  tv,
  expanded,
  close,
}: {
  card: Pick<SessionCard, 'id' | 'title' | 'poster'>
  title: GroupTitle
  tv: boolean
  expanded: boolean
  close: () => void
}) {
  const [details, expand] = useState(expanded)
  return (
    <Modal onRequestClose={close}>
      <BarRoom className="bg-canvas">
        <ScrollView
          className="bg-canvas"
          contentContainerClassName={tv ? 'gap-4 p-7' : 'gap-4 p-4.5'}
        >
          <BackLink preferred label="Voltar ao Cartaz" onPress={close} />
          <PageTitle>{card.title}</PageTitle>
          <SectionTitle>{groupWhy}</SectionTitle>
          {title.reasons.map((line) => (
            <Text key={line} className={body}>
              {line}
            </Text>
          ))}
          {!details ? (
            <Choice onPress={() => expand(true)}>
              <Text className={label}>Ver detalhes</Text>
            </Choice>
          ) : (
            <>
              {title.synopsis && <Text className={body}>{title.synopsis}</Text>}
              <GroupDetails
                page={{ id: card.id, about: title.about, watch: title.watch }}
                television={tv}
              />
              <BackLink
                preferred={false}
                label="Voltar ao Cartaz"
                onPress={close}
              />
            </>
          )}
        </ScrollView>
      </BarRoom>
    </Modal>
  )
}

function Starter({
  view,
  tv,
  back,
  mixed,
  start,
}: {
  view: SessionView
  tv: boolean
  back: () => void
  mixed: () => void
  start: (person: string) => void
}) {
  const [help, showHelp] = useState(false)
  return (
    <View className="flex-1 justify-center bg-canvas px-4 py-6">
      <View className="w-full max-w-[560px] shrink gap-3 self-center">
        <View className="flex-row items-center justify-between">
          <Choice
            compact
            quiet
            accessibilityLabel="Voltar ao Cartaz"
            onPress={back}
          >
            <Text className={link}>←</Text>
          </Choice>
          <Text
            accessibilityRole="header"
            className="shrink text-center text-title-l text-fg"
          >
            {sharedVoting.title}
          </Text>
          <Choice
            compact
            quiet
            accessibilityLabel="Ajuda"
            onPress={() => showHelp(!help)}
          >
            <Text className={link}>?</Text>
          </Choice>
        </View>
        {view.sharedPlan && (
          <Text className="text-center text-body-m text-fg-2">
            {sharedVoting.plan(view.sharedPlan)}
          </Text>
        )}
        <ScrollView
          key={help ? 'help' : 'members'}
          className="shrink grow-0"
          contentContainerClassName="gap-2"
        >
          {help && <Text className={body}>{sharedVoting.help}</Text>}
          <View className="flex-row flex-wrap">
            {view.members.map((m, i) => (
              <View key={m.person} className="w-1/2 p-1">
                <Choice
                  preferred={i === 0}
                  accessibilityLabel={sharedVoting.start(m.name)}
                  onPress={() => start(m.person)}
                >
                  <View
                    className={
                      tv
                        ? 'size-16 items-center justify-center self-center rounded-full bg-brand-tint'
                        : 'size-14 items-center justify-center self-center rounded-full bg-brand-tint'
                    }
                  >
                    <Text
                      accessible={false}
                      className="text-title-l text-brand-ink"
                    >
                      {Array.from(m.initial)[0]}
                    </Text>
                  </View>
                  <Text className="text-center text-title-s text-fg">
                    {m.name}
                  </Text>
                </Choice>
              </View>
            ))}
          </View>
        </ScrollView>
        <Choice quiet onPress={mixed}>
          <Text className="text-center text-title-s text-brand-ink">
            {sharedVoting.individual}
          </Text>
        </Choice>
      </View>
    </View>
  )
}

function SharedMatches({
  view,
  films,
  confirm,
}: {
  view: SessionView
  films: SessionCard[]
  confirm: (id: string) => Promise<void>
}) {
  const pending = useRef(false)
  const [failed, fail] = useState(false)
  const select = async (id: string) => {
    if (pending.current) return
    pending.current = true
    fail(false)
    try {
      await confirm(id)
    } catch {
      fail(true)
    }
    pending.current = false
  }
  return (
    <>
      <PageTitle>{sharedVoting.results}</PageTitle>
      <Text className={body}>{sharedVoting.discuss}</Text>
      {failed && (
        <Text accessibilityRole="alert" className={alert}>
          Não deu para confirmar. Tente de novo.
        </Text>
      )}
      {films.map((card, index) => {
        const id = card.id
        return (
          <View key={id} className="gap-2 rounded-md bg-raised p-4">
            <SectionTitle>{card.title}</SectionTitle>
            {voteLines(card.namedVotes).map((line) => (
              <Text key={line} className={body}>
                {line}
              </Text>
            ))}
            {view.canConfirm && (
              <Choice
                preferred={index === 0}
                accessibilityLabel={sharedVoting.choose + ' · ' + card.title}
                onPress={() => void select(id)}
              >
                <Text className={label}>{sharedVoting.choose}</Text>
              </Choice>
            )}
          </View>
        )
      })}
    </>
  )
}

function Tonight({
  view,
  tonight,
  confirm,
  main,
}: {
  view: SessionView
  tonight: NonNullable<SessionView['tonight']>
  /** The page's main button; Votar is, while there are Votos to give. */
  main: boolean
  confirm: (film: string) => Promise<void>
}) {
  const [saving, save] = useState(false)
  return (
    <View className="gap-2 rounded-md bg-raised p-4">
      <Text className={label}>{tonightCaption(tonight)}</Text>
      <Text className={heading}>{tonight.title}</Text>
      {voteLines(
        (view.sharedCard?.id === tonight.film
          ? view.sharedCard
          : view.cards.find((card) => card.id === tonight.film)
        )?.namedVotes,
      ).map((line) => (
        <Text key={line} className={body}>
          {line}
        </Text>
      ))}
      {view.canConfirm && !tonight.confirmed && (
        <Choice
          primary={main}
          preferred={main}
          onPress={() => {
            if (saving) return
            save(true)
            void confirm(tonight.film).finally(() => save(false))
          }}
        >
          <Text className={main ? primaryLabel : label}>
            {saving ? 'Salvando…' : 'Confirmar: hoje é este'}
          </Text>
        </Choice>
      )}
      {tonight.confirmed && (
        <Text className={body}>
          Os Votos fecharam. Depois do filme, conte como foi.
        </Text>
      )}
    </View>
  )
}

/** The Presentes, each with whether she sent her Votos. */
function Members({ view }: { view: SessionView }) {
  return (
    <View className="flex-row flex-wrap gap-3">
      {view.members.map((member) => (
        <Text key={member.person} className={body}>
          {member.name} · {member.voted ? 'votou' : 'falta votar'}
        </Text>
      ))}
    </View>
  )
}

/** Chamar (#1533): the TV shows the QR and the Código; the phone, the Código
 * and the link to share. */
function Invite({ invite, tv }: { invite: DeviceInvite; tv: boolean }) {
  const qr = tv && invite.qr
  return (
    <View className={tv ? 'flex-row gap-4' : 'gap-4'}>
      {qr && (
        <Image
          source={{ uri: qr }}
          accessibilityLabel={'QR para entrar na Sessão: ' + invite.url}
          className="w-50 h-50"
        />
      )}
      <View className={tv ? 'flex-1 gap-2' : 'gap-2'}>
        <Text className="text-display text-fg">{invite.code}</Text>
        <Text className={body}>{inviteWords(invite, !!qr)}</Text>
        {!tv && (
          <Choice onPress={() => void Share.share({ message: invite.url })}>
            <Text className={label}>Compartilhar o link</Text>
          </Choice>
        )}
      </View>
    </View>
  )
}

/** Her Sim and Não on a card (#2172): one não takes the film out, and each
 * is saved the moment she taps it. */
export function CardVote({
  card,
  vote,
  shared,
}: {
  card: SessionCard
  vote: Vote
  shared?: {
    tv: boolean
    posterWidth: number
    stage: SharedStage
    ask: (stage: 'reaction' | 'rewatch') => void
  }
}) {
  const [saving, save] = useState<SharedVote>()
  const [failed, fail] = useState(false)
  const choose = (choice: SharedVote | SharedChoice) => {
    if (saving) return
    const value = sharedAnswer(shared?.stage ?? 'vote', choice)
    if (value === 'reaction' || value === 'rewatch') return shared?.ask(value)
    save(value)
    fail(false)
    void vote(card.id, value)
      .catch(() => fail(true))
      .finally(() => save(undefined))
  }
  const option = (value: SharedVote | SharedChoice, words: string) => (
    <Choice
      key={value}
      preferred={!!shared && value === sharedSides[shared.stage].right}
      selected={card.vote === value}
      accessibilityLabel={`${words}: ${card.title}`}
      onPress={() => choose(value)}
    >
      <Text className={label}>
        {card.vote === value ? '✓ ' + words : words}
      </Text>
    </Choice>
  )
  /** Half of the card's width, so Sim and Não share its foot. */
  const half = (value: SessionVote, words: string) => (
    <Button
      focusable
      selected={card.vote === value}
      accessibilityLabel={`${words}: ${card.title}`}
      accessibilityState={{
        selected: card.vote === value,
        busy: saving === value,
      }}
      onPress={() => choose(value)}
      className="flex-1 px-0"
    >
      <Text numberOfLines={1} className={label}>
        {saving === value
          ? words + '…'
          : card.vote === value
            ? '✓ ' + words
            : words}
      </Text>
    </Button>
  )
  if (shared && shared.stage !== 'vote')
    return <ReactionPrompt stage={shared.stage} card={card} option={option} />
  return (
    <View
      className={
        shared?.tv ? 'flex-row items-center justify-center gap-6' : 'gap-2'
      }
    >
      {shared ? (
        <>
          <SwipeArea {...shared} choose={choose}>
            <TitleCard film={card} />
          </SwipeArea>
          <View
            className={
              shared.tv
                ? 'w-80 gap-1'
                : 'flex-row flex-wrap justify-center gap-2'
            }
          >
            {sharedChoices(shared.stage, option)}
          </View>
        </>
      ) : (
        <View className="flex-row gap-2 px-1.5">
          {half('yes', 'Sim')}
          {half('no', 'Não')}
        </View>
      )}
      {failed && (
        <Text accessibilityRole="alert" className={alert}>
          Não deu para salvar o Voto.
        </Text>
      )}
    </View>
  )
}

function dragSide(x: number, y: number) {
  if (Math.max(Math.abs(x), Math.abs(y)) < 48) return
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? 'right' : 'left'
  return y < 0 ? 'up' : 'down'
}

function SwipeArea({
  stage,
  tv,
  posterWidth,
  choose,
  short,
  onHold,
  children,
}: {
  tv: boolean
  posterWidth: number
  stage: SharedStage
  choose: (vote: SharedChoice) => void
  short?: () => void
  onHold?: (held: boolean) => void
  children: React.ReactNode
}) {
  const start = useRef({ pageX: 0, pageY: 0 })
  const [preview, setPreview] = useState<ReturnType<typeof dragSide>>()
  const direction = ({ pageX, pageY }: typeof start.current) =>
    dragSide(pageX - start.current.pageX, pageY - start.current.pageY)
  return (
    <View
      className="self-center"
      style={{ width: posterWidth }}
      onStartShouldSetResponder={() => !tv}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(event) => {
        onHold?.(true)
        start.current = event.nativeEvent
      }}
      onResponderMove={(event) => {
        setPreview(direction(event.nativeEvent))
      }}
      onResponderTerminate={() => {
        onHold?.(false)
        setPreview(undefined)
      }}
      onResponderRelease={(event) => {
        onHold?.(false)
        setPreview(undefined)
        const side = direction(event.nativeEvent)
        if (side) choose(sharedSides[stage][side])
        else short?.()
      }}
    >
      {children}
      {preview && (
        <Text
          pointerEvents="none"
          className={`absolute top-6 self-center rounded-md px-3 py-2 text-title-m ${stamp[preview]}`}
        >
          {voteLabel(sharedSides[stage][preview], stage)}
        </Text>
      )}
    </View>
  )
}

function ReactionPrompt({
  stage,
  card,
  option,
}: {
  stage: Exclude<SharedStage, 'vote'>
  card: Pick<SessionCard, 'id' | 'title' | 'poster'>
  option: (vote: SharedChoice, words: string) => React.ReactNode
}) {
  const options = reactionOptions(stage)
  const rows =
    stage === 'rewatch' ? [options] : [options.slice(0, 2), options.slice(2)]
  return (
    <View className="w-full max-w-lg self-center gap-4 py-4">
      <View className="flex-row items-center gap-4">
        <View className="w-20">
          <Artwork film={card} />
        </View>
        <View className="flex-1 gap-1">
          <Text className={body}>{card.title}</Text>
          <Text
            accessibilityRole="header"
            accessibilityLiveRegion="polite"
            className={heading}
          >
            {sharedQuestion(stage)}
          </Text>
        </View>
      </View>
      <View key={stage} className="gap-2">
        {rows.map((row) => (
          <View key={row[0]?.choice} className="flex-row gap-2">
            {row.map(({ choice, label: words }) => (
              <View key={choice} className="flex-1">
                {option(choice, words)}
              </View>
            ))}
          </View>
        ))}
      </View>
    </View>
  )
}

function sharedChoices(
  stage: SharedStage,
  option: (vote: SharedChoice, words: string) => React.ReactNode,
) {
  return Object.values(sharedSides[stage]).map((vote) =>
    option(vote, voteLabel(vote, stage)),
  )
}

const stamp = {
  down: 'bg-swipe-dislike text-on-swipe-dislike',
  right: 'bg-swipe-yes text-on-swipe-yes',
  left: 'bg-swipe-no text-on-swipe-no',
  up: 'bg-swipe-like text-on-swipe-like',
}

function PracticeCard({
  step,
  cue,
}: {
  step: Extract<(typeof practiceSteps)[number], { arrow: string }>
  cue: ReturnType<typeof practiceCue>
}) {
  const [offset] = useState(() => new Animated.Value(0))
  const [reduced, setReduced] = useState(false)
  const arrow = step.arrow
  useEffect(() => {
    if (cue === 'still') return
    let stop: ReturnType<typeof repeatPractice>
    let active = true
    const move = (toValue: number) =>
      Animated.timing(offset, {
        toValue,
        duration: toValue ? 220 : 340,
        easing: toValue
          ? Easing.out((t) => Easing.cubic(t))
          : Easing.inOut((t) => Easing.cubic(t)),
        useNativeDriver: true,
      })
    const motion = Animated.sequence([
      move(arrow === '↑' || arrow === '←' ? -44 : 44),
      Animated.delay(120),
      move(0),
    ])
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (!active) return
      setReduced(reduced)
      if (!reduced) stop = repeatPractice(cue, () => motion.start())
    })
    return () => {
      active = false
      stop?.()
      motion.stop()
      offset.setValue(0)
    }
  }, [offset, arrow, cue])
  const horizontal = arrow === '→' || arrow === '←'
  return (
    <Animated.View
      style={{
        transform: [
          horizontal ? { translateX: offset } : { translateY: offset },
          {
            rotate: offset.interpolate({
              inputRange: [-44, 44],
              outputRange: horizontal ? ['-6deg', '6deg'] : ['-3deg', '3deg'],
            }),
          },
        ],
      }}
    >
      <View className="rounded-md bg-sunken p-4 gap-2">
        <Text className={body}>Filme de exemplo</Text>
        <Text
          className={`self-start rounded-md px-3 py-2 text-title-m ${stamp[step.side]}`}
        >
          {reduced ? arrow + ' ' + step.title : step.title}
        </Text>
      </View>
    </Animated.View>
  )
}

export function Practice({
  tv,
  posterWidth,
  close,
}: {
  tv: boolean
  posterWidth: number
  close: () => void
}) {
  const [state, setState] = useState(firstPractice)
  const [held, setHeld] = useState(false)
  const step = practiceSteps[state.at]!

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      close()
      return true
    })
    return () => back.remove()
  }, [close])
  const attempt = (value: SharedChoice | 'short') => {
    const next = tryPractice(state, value, tv ? 'remote' : 'swipe')
    if (next) setState(next)
    else close()
  }
  const option = (vote: SharedChoice, words: string) => (
    <Choice
      key={vote}
      accessibilityLabel={
        state.errors >= 2 && vote === step.vote ? 'Escolha ' + words : words
      }
      preferred={tv && vote === step.vote}
      selected={state.errors >= 2 && vote === step.vote}
      onPress={() => attempt(vote)}
    >
      <Text className={label}>{words}</Text>
    </Choice>
  )
  return (
    <View className="flex-1 justify-center gap-4 px-4">
      <View className="flex-row items-center justify-between">
        <SectionTitle>
          Treino · {state.at + 1} de {practiceSteps.length}
        </SectionTitle>
        <Choice quiet onPress={close}>
          <Text className={link}>Pular</Text>
        </Choice>
      </View>
      {'stage' in step ? (
        <ReactionPrompt
          stage={step.stage}
          card={{ id: 'practice', title: 'Filme de exemplo' }}
          option={option}
        />
      ) : (
        <>
          <SwipeArea
            tv={tv}
            posterWidth={posterWidth}
            stage="vote"
            choose={attempt}
            onHold={setHeld}
            short={() => attempt('short')}
          >
            <PracticeCard step={step} cue={practiceCue(state, held)} />
          </SwipeArea>
          <View
            key={step.vote}
            className="flex-row flex-wrap justify-center gap-2"
          >
            {sharedChoices('vote', option)}
          </View>
        </>
      )}
      <Text accessibilityLiveRegion="polite" className={body + ' text-center'}>
        {state.hint ||
          (tv
            ? 'Aperte OK em ' + step.title + '.'
            : 'stage' in step
              ? 'Toque em ' + step.title + '.'
              : 'Arraste ' +
                step.direction +
                ' ou toque em ' +
                step.title +
                '.')}
      </Text>
    </View>
  )
}
