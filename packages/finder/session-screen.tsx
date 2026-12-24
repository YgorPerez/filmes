import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { BackHandler, Image, ScrollView, Share, Text, View } from 'react-native'
import { listRead } from './app-openings'
import type { TellForm } from './tell'
import { TellButton, TellScreen } from './tell-session'
import { Cartaz } from './cartaz-list'
import { BackLink, PageTitle, SectionTitle } from './page-parts'
import { PersonMark } from './person-mark'
import { optionRowLabel } from './player-options'
import { Button } from './ui/button'
import { Text as Words } from './ui/text'
import { Choice, label, link, primaryLabel } from './access'
import { alert, body, heading, Artwork } from './cinema'
import { sessionFollow } from './client'
import { NotOpened } from './not-opened'
import { PageSkeleton } from './page-skeleton'
import { readSessionScreen, type SessionAccess } from './session-access'
import {
  sharedAnswer,
  currentReaction,
  type PendingReaction,
  type SharedChoice,
  followEvery,
  sharedVoting,
  votingTransition,
  type SharedAction,
  inviteWords,
  tellFirst,
  tonightCaption,
  type SessionCard,
  type SessionInvite,
  type SessionView,
  type SessionVote,
  type SharedVote,
  voteLines,
} from './session-view'
import { HiddenCode, QrFirst } from './qr-first'
import { ask } from './question'
import { Practice } from './vote-practice'
import {
  ReactionDeck,
  StageHeader,
  StageNotice,
  StageProgress,
  VoteDeck,
} from './vote-stage'

// The Sessão on the phone and the TV (#2156, map #2146): the same view
// model the web's Cartaz reads, drawn here. The TV is the room's shared
// screen: the list, who still owes her Votos, the QR and the Código for the
// phones to join, and Hoje é este; it follows the Votos every few seconds.
// Who votes here (#2172), her Conta on a signed-in phone or the profile
// chosen on the TV, gives each card her Sim or Não, as the Link's swipe.

/** The invite as the device has it, with its QR drawn natively. */
type DeviceInvite = SessionInvite & { qr?: string }

export type SessionScreenProps = {
  practiced: boolean
  finishPractice: () => void
  id: string
  tv: boolean
  /** Who reads, votes and confirms here (`session-access.ts`). */
  access: SessionAccess
  back: () => void
  /** Where it goes: "Sessões" or "Início". */
  backLabel: string
  originCard?: string
  open: (card: SessionCard) => void
  posterWidth: number
  /** The day it is here, ISO; a story fixes it. */
  today?: string
  /** Gives the vote the whole screen (#3313): this Sessão's id while it is
   * on, none after. */
  stage: (session: string | undefined) => void
  /** Opens "Relatar problema", which the vote keeps behind its •••. */
  report: () => void
}

/** The device's own calendar day, ISO. */
function deviceDay() {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-')
}

export function SessionScreen(props: SessionScreenProps) {
  const { id, tv, access, back, backLabel, posterWidth, stage } = props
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
    const asked = readSessionScreen(read, id)
    const leave = listRead(asked)
    asked.then(
      (first) => first && show(first),
      () => fail(true),
    )
    const timer = setInterval(() => {
      if (follow.following()) void follow.check()
    }, followEvery(tv))
    return () => {
      leave()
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
  // The vote and its steps, which the page's own scroll, back link and
  // chrome leave alone.
  const voting =
    !form &&
    !billboard &&
    !view?.matches &&
    (choosing || (!!view?.shared && !!view.canVote))
  useLayoutEffect(() => {
    if (!voting) return
    stage(id)
    return () => stage(undefined)
  }, [voting, id, stage])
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
          label="Sessão"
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
      scrollEnabled={!voting}
      // The app's frame already gives the margin (#2885); this scroll
      // takes it over, so the posters still reach the screen's edges. The
      // vote on the phone has the whole screen, and on the TV only the room
      // its buttons' ring paints (#2918).
      className={voting ? (tv ? '-m-1' : 'flex-1') : '-mx-5'}
      contentContainerClassName={
        voting ? (tv ? 'flex-1 p-1' : 'flex-1') : 'gap-4 px-5 py-1'
      }
    >
      {!voting && !(failed && !view) && (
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
        <NotOpened
          again={() => {
            fail(false)
            readSessionScreen(read, id).then(
              (first) => first && show(first),
              () => fail(true),
            )
          }}
        />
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
  today,
  report,
  tell: openTelling,
}: Omit<SessionScreenProps, 'stage'> & {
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
      <Words role="alert" className="text-brand-ink">
        {sharedVoting.failure}
      </Words>
      <Choice preferred onPress={() => void update()}>
        <Text className={label}>{sharedVoting.refresh}</Text>
      </Choice>
    </View>
  )
  /** What the ••• of a step opens; a title's has its Nunca mais first. */
  const more = (title?: string, never?: () => void) => ({
    label: title ? 'Mais ações do título' : 'Mais ações',
    open: () =>
      ask({
        title: title ?? 'Votação',
        text: never && 'Nunca mais veta este título nas próximas sessões.',
        even: true,
        answers: [
          ...(never ? [{ text: 'Nunca mais', onPress: never }] : []),
          { text: optionRowLabel('report'), onPress: report },
        ],
      }),
  })
  const toCartaz = {
    back: () => setBillboard(true),
    backLabel: 'Voltar ao Cartaz',
  }
  const plain = <StageHeader tv={tv} {...toCartaz} more={more()} />
  if (failed === 'start' || (failed && !turn))
    return (
      <StageNotice tv={tv} header={plain} title={sharedVoting.title}>
        {error}
      </StageNotice>
    )
  if (view.matches)
    return <SharedMatches view={view} films={view.matches} confirm={confirm} />
  if (turn && voter && view.canVote) {
    const cardOf = (id?: string) => view.cards.find((card) => card.id === id)
    const film = view.sharedCard ?? cardOf(turn.films[turn.at])
    if (!film) {
      const { lead, starters } = sharedVoting.pause(turn, view.members)
      return (
        <StageNotice
          tv={tv}
          header={plain}
          title={sharedVoting.lost}
          lead={lead}
        >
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
        </StageNotice>
      )
    }
    if (training)
      return (
        <Practice
          tv={tv}
          close={() => {
            train(false)
            finishPractice()
          }}
        />
      )
    if (turn.handoff)
      return (
        <StageNotice
          tv={tv}
          header={plain}
          mark={<PersonMark person={voter} size="page" />}
          title={
            (tv ? 'Passe o controle para ' : 'Passe o celular para ') +
            voter.name
          }
          lead={sharedVoting.count(turn.films.length)}
        >
          {error}
          <Choice
            primary
            preferred
            onPress={() => void act(voter.person, 'begin', film.id)}
          >
            <Text className={primaryLabel}>Sou {voter.name}, começar</Text>
          </Choice>
          <Choice onPress={() => train(true)}>
            <Text className={label}>Treinar</Text>
          </Choice>
        </StageNotice>
      )
    const question = sharedVoting.passQuestion(turn)
    const pass = () => void act(voter.person, 'pass', film.id)
    const named = seen ? [] : voteLines(film.namedVotes)
    const header = (
      <View>
        <StageHeader
          tv={tv}
          back={seen ? backToCard : toCartaz.back}
          backLabel={
            stage === 'rewatch'
              ? 'Voltar'
              : seen
                ? 'Voltar à votação'
                : toCartaz.backLabel
          }
          person={voter}
          title={'Vez de ' + voter.name}
          more={
            seen
              ? more()
              : more(
                  film.title,
                  () => void act(voter.person, 'answer', film.id, 'never'),
                )
          }
          help={{ label: 'Como votar', open: () => train(true) }}
        />
        <StageProgress
          tv={tv}
          at={turn.at + 1}
          total={turn.films.length}
          undo={
            !seen && turn.at > 0
              ? () => void act(voter.person, 'undo', film.id)
              : undefined
          }
          pass={
            !seen && turn.canPass
              ? {
                  label: sharedVoting.pass,
                  go: () =>
                    question
                      ? ask({
                          title: question,
                          cancel: sharedVoting.continueVoting,
                          answers: [
                            { text: sharedVoting.passAnyway, onPress: pass },
                          ],
                        })
                      : pass(),
                }
              : undefined
          }
        />
        {named.length > 0 && (
          <Words className={tv ? undefined : 'px-gutter'}>
            {named.join(' · ')}
          </Words>
        )}
      </View>
    )
    const answer = (choice: SharedChoice) => {
      const value = sharedAnswer(stage, choice)
      if (value === 'reaction' || value === 'rewatch') {
        setReacting({ turn, stage: value })
        return
      }
      setReacting(undefined)
      return act(voter.person, 'answer', film.id, value)
    }
    if (stage !== 'vote')
      return (
        <ReactionDeck
          tv={tv}
          stage={stage === 'reaction' && !turn.keepRating ? 'proposal' : stage}
          film={film}
          header={header}
          notice={error}
          press={(choice) => void answer(choice)}
        />
      )
    return (
      <VoteDeck
        key={voter.person + film.id}
        tv={tv}
        film={film}
        next={cardOf(turn.films[turn.at + 1])}
        last={turn.at + 1 === turn.films.length}
        header={header}
        notice={error}
        answer={answer}
      />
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
        more={more()}
        error={error}
        start={(person) => void act(person, 'start')}
      />
    )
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
      told={!view.open && !view.partial}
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
      <Head view={view} invite={tv ? view.invite : undefined} />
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
      <Cartaz
        view={view}
        tv={tv}
        access={access}
        again={again}
        main={!voting && !canTell && !view.tonight}
        preferred={
          originCard ??
          (choose || view.shared || view.tonight
            ? undefined
            : view.cards[0]?.id)
        }
        open={open}
        votes={
          !choose && !view.shared && view.canVote
            ? (card) => <CardVote card={card} vote={vote} />
            : undefined
        }
      />
      {!tv && view.invite && <Invite invite={view.invite} />}
    </>
  )
}

/** Who votes first: the Presentes, each a tile. */
function Starter({
  view,
  tv,
  back,
  mixed,
  more,
  start,
  error,
}: {
  view: SessionView
  tv: boolean
  back: () => void
  mixed: () => void
  more: ComponentProps<typeof StageHeader>['more']
  start: (person: string) => void
  error: ReactNode
}) {
  const [help, showHelp] = useState(false)
  return (
    <StageNotice
      tv={tv}
      header={
        <StageHeader
          tv={tv}
          back={back}
          backLabel="Voltar ao Cartaz"
          more={more}
          help={{
            label: 'Ajuda',
            expanded: help,
            open: () => showHelp(!help),
          }}
        />
      }
      title={sharedVoting.title}
      lead={
        help
          ? sharedVoting.help
          : view.sharedPlan && sharedVoting.plan(view.sharedPlan)
      }
      body={
        <View className="w-full max-w-[480px] flex-row flex-wrap gap-group pt-group">
          {view.members.map((member, index) => (
            <Button
              key={member.person}
              focusable
              hasTVPreferredFocus={index === 0}
              accessibilityLabel={sharedVoting.start(member.name)}
              onPress={() => start(member.person)}
              className="min-w-[40%] flex-1 gap-2 py-4"
            >
              <PersonMark person={member} size="tile" />
              <Words className="text-center">{member.name}</Words>
            </Button>
          ))}
        </View>
      }
    >
      {error}
      <Choice quiet onPress={mixed}>
        <Text className={link + ' text-center'}>{sharedVoting.individual}</Text>
      </Choice>
    </StageNotice>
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
          <View
            key={id}
            className="flex-row items-center gap-4 rounded-md bg-raised p-3"
          >
            <View className="w-24">
              <Artwork film={card} lettering="small" />
            </View>
            <View className="flex-1 gap-2">
              <SectionTitle>{card.title}</SectionTitle>
              {voteLines(card.namedVotes).map((line) => (
                <Words key={line} variant="muted">
                  {line}
                </Words>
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
          Os Votos fecharam. Depois de assistir, conte como foi.
        </Text>
      )}
    </View>
  )
}

/** The Presentes, each with whether she sent her Votos. */
function Members({ view }: { view: SessionView }) {
  return (
    <View className="flex-row flex-wrap gap-x-3">
      {view.members.map((member) => (
        <Text key={member.person} className={body}>
          {member.name} · {member.voted ? 'votou' : 'falta votar'}
        </Text>
      ))}
    </View>
  )
}

const INVITE_QR = 'QR para entrar na Sessão'
const SCAN_INVITE =
  'Leia o QR com a câmera do celular para entrar na Sessão e votar.'

/** The night: what was asked and who is here. The TV is where the others read
 * the QR (#1533), beside it, so the films still start on the first screen
 * (#2982). */
function Head({
  view,
  invite,
}: {
  view: SessionView
  invite: DeviceInvite | undefined
}) {
  return (
    <View className="flex-row items-start gap-8">
      <View className="flex-1 gap-2">
        <PageTitle>
          {view.anime
            ? 'Sessão de anime'
            : view.kind === 'show'
              ? 'Sessão de séries'
              : 'Sessão de hoje'}
        </PageTitle>
        <Text className={body}>{view.request}</Text>
        <Members view={view} />
        {invite && (
          <View className="mt-2 gap-1">
            {invite.qr && <Text className={body}>{SCAN_INVITE}</Text>}
            <HiddenCode
              television
              link={invite.qr ? undefined : 'Mostrar o código'}
              code={invite.code}
              help={inviteWords(invite)}
            />
          </View>
        )}
      </View>
      {invite?.qr && (
        <Image
          source={{ uri: invite.qr }}
          accessible
          accessibilityLabel={INVITE_QR}
          className="w-50 h-50"
        />
      )}
    </View>
  )
}

/** Chamar on the phone, after the films: the link to share, the QR for the
 * phone beside it, and the Código behind its link (#3039). */
function Invite({ invite }: { invite: DeviceInvite }) {
  const { url, code, qr } = invite
  const help = inviteWords(invite)
  const share = (
    <Choice onPress={() => void Share.share({ message: url })}>
      <Text className={label}>Compartilhar o link</Text>
    </Choice>
  )
  if (!qr)
    return (
      <View className="gap-4">
        {share}
        <HiddenCode
          television={false}
          link="Mostrar o código"
          code={code}
          help={help}
        />
      </View>
    )
  return (
    <QrFirst
      television={false}
      qr={qr}
      label={INVITE_QR}
      code={code}
      codeHelp={help}
    >
      <Text className={body}>{SCAN_INVITE}</Text>
      {share}
    </QrFirst>
  )
}

/** Her Sim and Não on a card (#2172): one não takes the film out, and each
 * is saved the moment she taps it. */
function CardVote({ card, vote }: { card: SessionCard; vote: Vote }) {
  const [saving, save] = useState<SharedVote>()
  const [failed, fail] = useState(false)
  const choose = (value: SessionVote) => {
    if (saving) return
    save(value)
    fail(false)
    void vote(card.id, value)
      .catch(() => fail(true))
      .finally(() => save(undefined))
  }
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
  return (
    <View className="gap-2">
      <View className="flex-row gap-2 px-1.5">
        {half('yes', 'Sim')}
        {half('no', 'Não')}
      </View>
      {failed && (
        <Text accessibilityRole="alert" className={alert}>
          Não deu para salvar o Voto.
        </Text>
      )}
    </View>
  )
}
