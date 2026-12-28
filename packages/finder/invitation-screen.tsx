import { useState, useEffect, useRef } from 'react'
import { Linking, Modal, ScrollView, Text, View } from 'react-native'
import type { ScrollNode } from './native-refs'
import { screenOpening } from './app-openings'
import { PageSkeleton } from './page-skeleton'
import { Choice, label, link, primaryLabel } from './access'
import { body, alert } from './cinema'
import { NotOpened, WaysOut } from './not-opened'
import { BackLink, PageTitle, SectionTitle } from './page-parts'
import { optionRowLabel } from './player-options'
import { TextField } from './text-field'
import {
  personalLinkHint,
  guestSession,
  readInvitation,
  invitationStep,
  type InvitationStep,
  type Invitation,
  type GuestResponse,
} from './invitation'
import { deckAnswers, type InviteDrafts } from './invite-drafts'
import { ask, type Answer } from './question'
import { sharedAnswer, type SharedChoice } from './session-view'
import { StarScale } from './star-scale'
import { starsLabel } from './stars'
import { BarRoom } from './viewport-root'
import { toast } from './toast'
import { Practice } from './vote-practice'
import {
  ReactionDeck,
  StageHeader,
  StageNotice,
  StageProgress,
  VoteDeck,
  type VotedCard,
} from './vote-stage'
import { LEAVES } from './vote-swipe'
import { useVisitState, visit } from './use-visit'

export function useInvitation(origin: string) {
  const [start, set] = useVisitState<string | null>('invitation', () => null)
  useEffect(() => {
    let active = true
    const launch = ({ url }: { url: string }) => {
      const path = readInvitation(url, origin)
      if (active && path) set(path)
    }
    const subscription = Linking.addEventListener('url', launch)
    // Of a visit that goes on, it was already followed.
    if (!visit.begun())
      void Linking.getInitialURL().then((url) => {
        if (url) launch({ url })
      })
    return () => {
      active = false
      subscription.remove()
    }
  }, [origin, set])
  return {
    start,
    enter: () => set(''),
    /** Opens the Link da Sessão Ler QR read (#3038). */
    follow: (path: string) => set(path),
    exit: () => set(null),
  }
}
type Props = {
  initial: string
  /** Opens the page of the site in a browser, never through its link: a
   * verified one would come straight back here (#3038). */
  browse: (path: string) => Promise<unknown>
  send: (data: object) => Promise<GuestResponse>
  tv: boolean
  posterWidth: number
  /** Her answers not sent yet, on this device (#5006). */
  drafts: InviteDrafts
  /** Opens the sheet of "Relatar problema" (#2931). */
  report: (child?: boolean) => void
  exit: () => void
}
function useGuest({ send, drafts, initial, exit }: Props) {
  const [view, show] = useState<Invitation>()
  const [error, warn] = useState('')
  const [expired, end] = useState(false)
  const [unopened, stay] = useState(false)
  const [busy, wait] = useState(!!initial)
  const [session] = useState(() =>
    guestSession(drafts.sending(send), (response) => {
      wait(false)
      if ('view' in response) {
        show(response.view)
        warn('')
        return
      }
      warn(response.error)
      stay(!!response.unopened)
      if (response.expired) {
        end(true)
        show(undefined)
      }
    }),
  )
  useEffect(() => {
    if (!initial) return () => session.exit()
    const opened = screenOpening('/participar')
    void session.post({ path: initial }).finally(() => opened())
    return () => {
      opened()
      session.exit()
    }
  }, [initial, session])
  const post = (data: object) => {
    if (!busy) {
      wait(true)
      void session.post(data)
    }
  }
  return {
    view,
    busy,
    error,
    expired,
    unopened: unopened && !!initial && !view,
    post,
    close: () => {
      session.exit()
      exit()
    },
  }
}
type Page = Pick<Props, 'tv'> & {
  view: Invitation
  post: (data: object) => void
  go: (step: InvitationStep) => void
}
const button = (name: string, press: () => void, key = name) => (
  <Choice key={key} onPress={press}>
    <Text className={label}>{name}</Text>
  </Choice>
)

/** The step's main action, its one velvet button. */
const main = (name: string, press: () => void) => (
  <Choice primary onPress={press}>
    <Text className={primaryLabel}>{name}</Text>
  </Choice>
)

export function InvitationScreen(props: Props) {
  const { view, post, busy, expired, unopened, error, close } = useGuest(props)
  const scroll = useRef<ScrollNode>(null)
  const go = (step: InvitationStep) => {
    if (view) post({ path: invitationStep(view.path, step) })
  }
  const back = () => (view?.step ? go('') : close())
  const browser = () =>
    void props
      .browse(view?.path || props.initial)
      .then(close, () => toast('Não foi possível abrir o navegador.'))
  useEffect(() => {
    if (view) scroll.current?.scrollTo({ y: 0, animated: false })
  }, [view])
  const page = !busy && unopened && (
    <WaysOut value={{ home: close }}>
      <NotOpened again={() => post({ path: props.initial })} />
    </WaysOut>
  )
  const browserWords = 'Continuar no navegador'
  const leave = 'Sair do convite'
  // Her Votos have the whole screen, as the Sessão's (#3313).
  if (view && !page && voting(view))
    return (
      <Modal visible onRequestClose={back}>
        <View
          className={props.tv ? 'flex-1 bg-canvas py-7' : 'flex-1 bg-canvas'}
        >
          <View
            className={
              props.tv ? 'w-full max-w-[720px] flex-1 self-center' : 'flex-1'
            }
          >
            <Round
              key={view.selected! + view.version}
              view={view}
              post={post}
              go={go}
              drafts={props.drafts}
              tv={props.tv}
              busy={busy}
              error={error}
              ways={[
                { text: browserWords, onPress: browser },
                { text: leave, onPress: close },
                {
                  text: optionRowLabel('report'),
                  onPress: () => props.report(view.child),
                },
              ]}
            />
          </View>
        </View>
      </Modal>
    )
  return (
    <Modal visible onRequestClose={back}>
      <BarRoom className="bg-canvas">
        <ScrollView
          ref={scroll}
          className="bg-canvas"
          contentContainerClassName={
            props.tv
              ? 'w-full max-w-[680px] gap-4 self-center py-7'
              : 'gap-4 px-4.5 py-7'
          }
          keyboardShouldPersistTaps="handled"
        >
          {page || (
            <>
              {!!view?.step && (
                <BackLink label="Voltar à lista" onPress={() => go('')} />
              )}
              <PageTitle>{view?.selected || 'Entrar pelo convite'}</PageTitle>
              {!!error && (
                <Text className={alert} accessibilityRole="alert">
                  {error}
                </Text>
              )}
              {busy && !view && (
                <PageSkeleton shape="list" poster={props.posterWidth} />
              )}
              {busy && !!view && <Text className={body}>Aguarde…</Text>}
              {view ? (
                <Step
                  key={view.step + view.selected + view.version}
                  view={view}
                  go={go}
                  post={post}
                  tv={props.tv}
                />
              ) : (
                !busy &&
                !expired && (
                  <Entry initial={props.initial} post={post} tv={props.tv} />
                )
              )}
              {!expired && !!(view || props.initial) && (
                <Choice quiet onPress={browser}>
                  <Text className={link}>{browserWords}</Text>
                </Choice>
              )}
              <Choice quiet onPress={close}>
                <Text className={link}>{leave}</Text>
              </Choice>
              <Choice quiet onPress={() => props.report(view?.child)}>
                <Text className={link}>{optionRowLabel('report')}</Text>
              </Choice>
            </>
          )}
        </ScrollView>
      </BarRoom>
    </Modal>
  )
}

function Field({
  placeholder,
  action,
  submit,
  tv,
  primary = false,
}: {
  placeholder: string
  action: string
  tv: boolean
  /** Sending it is the step's main action. */
  primary?: boolean
  submit: (text: string) => void
}) {
  const [value, set] = useState('')
  const send = () => submit(value.trim())
  return (
    <View className="gap-2.5">
      <TextField
        label={placeholder}
        television={tv}
        value={value}
        onChangeText={set}
        onSubmitEditing={send}
      />
      {primary ? main(action, send) : button(action, send)}
    </View>
  )
}
function Entry({
  initial,
  post,
  tv,
}: Pick<Props, 'initial' | 'tv'> & Pick<Page, 'post'>) {
  if (initial) return main('Tentar de novo', () => post({ path: initial }))
  return (
    <>
      <Text className={body}>
        Use o código do Cartaz para entrar só nesta Sessão, sem Conta.
      </Text>
      <Field
        placeholder="Código de seis caracteres"
        action="Entrar"
        tv={tv}
        primary
        submit={(code) => post({ code })}
      />
    </>
  )
}

function Step(page: Page) {
  const { view, post, tv } = page
  if (view.rating != null)
    return <SectionTitle>Anotado: {starsLabel(view.rating)}</SectionTitle>
  if (!view.selected)
    return (
      <>
        <Text className={body}>Quem é você?</Text>
        {view.names.map(({ person, name }) =>
          button(
            name,
            () => post({ path: invitationStep(view.path, view.step, person) }),
            person,
          ),
        )}
        <Field
          placeholder="Seu nome"
          action="Não estou na lista • entrar"
          tv={tv}
          submit={(name) => post({ action: 'join', name })}
        />
      </>
    )
  if (view.step === '/votar' && !view.confirmed)
    return button('Votos enviados • ver a lista', () => page.go(''))
  if (view.questions) return <Questions {...page} />
  if (view.step === '/indicar') return <Nominate {...page} />
  if (view.step === '/importar' && view.guest)
    return (
      <ImportTaste
        post={post}
        go={page.go}
        tv={tv}
        traktOff={view.traktOff === true}
      />
    )
  return <Films {...page} />
}
function Films({ view, go, post }: Page) {
  const [telling, tell] = useState(false)
  const voted = view.films.some((f) => f.mine)
  return (
    <>
      {view.confirmed ? (
        <>
          <SectionTitle>Hoje é este • {view.confirmed}</SectionTitle>
          {view.rating === undefined ? (
            <Text className={body}>{personalLinkHint}</Text>
          ) : !telling ? (
            main('Contar como foi', () => tell(true))
          ) : (
            <>
              <StarScale
                title={view.selected + ', qual é a sua nota?'}
                focus
                choose={(rating) =>
                  post({ action: 'tell', film: view.film, rating })
                }
              />
              {button('Agora não', () => tell(false))}
            </>
          )}
        </>
      ) : (
        <>
          {main('Votar', () => go('/votar'))}
          {voted &&
            button('Mudar meus votos', () =>
              post({ path: invitationStep(view.path, '/votar') + '&mudar=1' }),
            )}
          {button('Indicar um título', () => go('/indicar'))}
        </>
      )}
      {view.rating === undefined &&
        button('Responder perguntas', () => go('/perguntas'))}
      {view.guest && button('Trazer minhas notas', () => go('/importar'))}
      {view.films.map((f) => (
        <Text className={body} key={f.id}>
          {f.position}. {f.title}
          {f.mine === 'yes' ? ' • Sim' : f.mine === 'no' ? ' • Não' : ''}
        </Text>
      ))}
    </>
  )
}
function ImportTaste({
  post,
  go,
  tv,
  traktOff,
}: Pick<Page, 'post' | 'go' | 'tv'> & { traktOff: boolean }) {
  return (
    <>
      <Text className={body}>Importar minhas notas para esta Sessão</Text>
      <Field
        placeholder="Usuário do Letterboxd"
        action="Trazer do Letterboxd"
        tv={tv}
        submit={(user) => post({ action: 'taste', source: 'rss', user })}
      />
      {!traktOff && (
        <Field
          placeholder="Usuário do Trakt"
          action="Trazer do Trakt"
          tv={tv}
          submit={(user) => post({ action: 'taste', source: 'trakt', user })}
        />
      )}
      <Text className={body}>
        Para enviar um arquivo ou marcar sagas, continue no navegador.
      </Text>
      {button('Pular e ir às perguntas', () => go('/perguntas'))}
    </>
  )
}
function Nominate({ view, post, tv }: Page) {
  return (
    <>
      <Field
        placeholder="Título"
        action="Buscar"
        tv={tv}
        submit={(title) =>
          post({
            path:
              invitationStep(view.path, '/indicar') +
              '&buscar=' +
              encodeURIComponent(title),
          })
        }
      />
      {view.results?.length === 0 && (
        <Text className={body}>Nenhum título encontrado.</Text>
      )}
      {view.results?.map((f) =>
        button(
          'Indicar ' + f.title,
          () => post({ action: 'nominate', film: f.id }),
          f.id,
        ),
      )}
    </>
  )
}
function Questions({ view, post, go }: Page) {
  const [groups, set] = useState<string[]>([])
  const { pair, answered, total, groups: picks } = view.questions!
  if (picks)
    return (
      <>
        <Text className={body}>
          Quais grupos combinam com você? Escolha até {picks.max}.
        </Text>
        {picks.choices.map(({ id, name, labels }) => {
          const checked = groups.includes(id)
          return button(
            (checked ? '✓ ' : '') + name + ' • ' + labels.join(', '),
            () => {
              if (checked) set(groups.filter((g) => g !== id))
              else if (groups.length < picks.max) set([...groups, id])
            },
            id,
          )
        })}
        {button(groups.length ? 'Enviar escolhas' : 'Nenhum', () =>
          post({ action: 'groups', groups }),
        )}
      </>
    )
  if (!pair) return button('Concluído • ver a lista', () => go(''))
  const choose = (choice: string) =>
    post({ action: 'answer', first: pair[0]!.id, second: pair[1]!.id, choice })
  return (
    <>
      <Text className={body}>
        {answered + 1} de {total} • Qual você prefere?
      </Text>
      {pair.map((f) => button(f.title, () => choose(f.id), f.id))}
      {button('Pular', () => choose(''))}
    </>
  )
}

/** She has titles to vote on, and nothing was chosen yet. */
const voting = (view: Invitation) =>
  !!view.selected &&
  view.rating == null &&
  view.step === '/votar' &&
  !view.confirmed &&
  view.films.length > 0

/** Her turn over the titles, kept on this device until she sends it whole. */
function Round({
  view,
  post,
  go,
  drafts,
  tv,
  busy,
  error,
  ways,
}: Page & {
  drafts: InviteDrafts
  busy: boolean
  error: string
  /** Behind the •••. */
  ways: readonly Answer[]
}) {
  const [{ films, answers }, set] = useState(() => drafts.open(view))
  const [stage, question] = useState<'vote' | 'reaction' | 'rewatch'>('vote')
  const film = films[answers.length]
  if (view.tutorial)
    return <Practice tv={tv} close={() => post({ action: 'practice' })} />
  const seen = !!film && stage !== 'vote'
  const change = (next: typeof answers) => {
    drafts.keep(view, films, next)
    set({ films, answers: next })
  }
  const back = () => {
    question('vote')
    change(answers.slice(0, -1))
  }
  const header = (
    <StageHeader
      tv={tv}
      back={seen ? () => question('vote') : () => go('')}
      backLabel={seen ? 'Voltar à votação' : 'Voltar à lista'}
      title={film && view.selected}
      more={{
        label: 'Mais ações',
        open: () =>
          ask({ title: view.selected ?? 'Votação', even: true, answers: ways }),
      }}
    />
  )
  const notice = !!error && (
    <Text className={alert} accessibilityRole="alert">
      {error}
    </Text>
  )
  if (!film)
    return (
      <StageNotice
        tv={tv}
        header={header}
        title="Pronto para enviar"
        lead={
          busy
            ? 'Aguarde…'
            : answers.length === 1
              ? 'Você votou no único título.'
              : `Você votou nos ${answers.length} títulos.`
        }
      >
        {notice}
        {main('Enviar meus votos', () =>
          post({
            action: 'vote',
            answers: deckAnswers(view.films, answers),
            version: view.version,
          }),
        )}
        {button('Revisar desde o início', () => {
          drafts.clear(view)
          set({ films, answers: [] })
        })}
      </StageNotice>
    )
  const top = (
    <View>
      {header}
      <StageProgress
        tv={tv}
        at={answers.length + 1}
        total={films.length}
        undo={!seen && answers.length > 0 ? back : undefined}
      />
    </View>
  )
  const answer = (choice: SharedChoice) => {
    const vote = sharedAnswer(stage, choice)
    if (vote === 'reaction' || vote === 'rewatch') {
      question(vote)
      return
    }
    question('vote')
    return new Promise<void>((done) => {
      // The card leaves the screen before the next one takes its place.
      setTimeout(done, stage === 'vote' && !tv ? LEAVES : 0)
    }).then(() => change([...answers, { film: film.id, vote }]))
  }
  const card = cardOf(film)
  if (stage !== 'vote')
    return (
      <ReactionDeck
        tv={tv}
        stage={stage === 'reaction' ? 'proposal' : stage}
        film={card}
        header={top}
        notice={notice}
        press={(choice) => void answer(choice)}
      />
    )
  const next = films[answers.length + 1]
  return (
    <VoteDeck
      key={film.id}
      tv={tv}
      film={card}
      next={next && cardOf(next)}
      last={!next}
      header={top}
      notice={notice}
      answer={answer}
    />
  )
}

const cardOf = ({
  id,
  title,
  card,
}: Invitation['films'][number]): VotedCard => ({
  id,
  title,
  poster: card?.poster ?? undefined,
  year: card?.year ?? undefined,
})
