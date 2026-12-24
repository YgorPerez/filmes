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
  type GuestAnswer,
  type GuestResponse,
} from './invitation'
import { CardVote, Practice } from './session-screen'
import { sharedQuestion } from './session-view'
import { StarScale } from './star-scale'
import { starsLabel } from './stars'
import { BarRoom } from './viewport-root'
import { toast } from './toast'

export function useInvitation(origin: string) {
  const [start, set] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    const launch = ({ url }: { url: string }) => {
      const path = readInvitation(url, origin)
      if (active && path) set(path)
    }
    const subscription = Linking.addEventListener('url', launch)
    void Linking.getInitialURL().then((url) => {
      if (url) launch({ url })
    })
    return () => {
      active = false
      subscription.remove()
    }
  }, [origin])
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
  /** Opens the sheet of "Relatar problema" (#2931). */
  report: (child?: boolean) => void
  exit: () => void
}
function useGuest({ send, initial, exit }: Props) {
  const [view, show] = useState<Invitation>()
  const [error, warn] = useState('')
  const [expired, end] = useState(false)
  const [unopened, stay] = useState(false)
  const [busy, wait] = useState(!!initial)
  const [session] = useState(() =>
    guestSession(send, (response) => {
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
type Page = Pick<Props, 'posterWidth' | 'tv'> & {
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
                <BackLink
                  label="Voltar aos meus filmes"
                  onPress={() => go('')}
                />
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
                  posterWidth={props.posterWidth}
                />
              ) : (
                !busy &&
                !expired && (
                  <Entry initial={props.initial} post={post} tv={props.tv} />
                )
              )}
              {!expired && !!(view || props.initial) && (
                <Choice quiet onPress={browser}>
                  <Text className={link}>Continuar no navegador</Text>
                </Choice>
              )}
              <Choice quiet onPress={close}>
                <Text className={link}>Sair do convite</Text>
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
  if (view.step === '/votar' && !view.confirmed) return <Round {...page} />
  if (view.questions) return <Questions {...page} />
  if (view.step === '/indicar') return <Nominate {...page} />
  if (view.step === '/importar' && view.guest)
    return <ImportTaste post={post} go={page.go} tv={tv} />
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
          {button('Indicar um filme', () => go('/indicar'))}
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
function ImportTaste({ post, go, tv }: Pick<Page, 'post' | 'go' | 'tv'>) {
  return (
    <>
      <Text className={body}>Importar minhas notas para esta Sessão</Text>
      <Field
        placeholder="Usuário do Letterboxd"
        action="Trazer do Letterboxd"
        tv={tv}
        submit={(user) => post({ action: 'taste', source: 'rss', user })}
      />
      <Field
        placeholder="Usuário do Trakt"
        action="Trazer do Trakt"
        tv={tv}
        submit={(user) => post({ action: 'taste', source: 'trakt', user })}
      />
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
        placeholder="Título do filme"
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
        <Text className={body}>Nenhum filme encontrado.</Text>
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
  if (!pair) return button('Concluído • ver meus filmes', () => go(''))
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

function Round({ view, post, tv, posterWidth, go }: Page) {
  const [answers, set] = useState<GuestAnswer[]>([])
  const [stage, ask] = useState<'vote' | 'reaction' | 'rewatch'>('vote')
  const card = view.films[answers.length]
  if (!view.films.length)
    return button('Votos enviados • ver meus filmes', () => go(''))
  if (view.tutorial)
    return (
      <Practice
        tv={tv}
        posterWidth={posterWidth}
        close={() => post({ action: 'practice' })}
      />
    )
  if (!card)
    return (
      <>
        {main('Enviar meus votos', () =>
          post({ action: 'vote', answers, version: view.version }),
        )}
        {button('Revisar desde o início', () => set([]))}
      </>
    )
  return (
    <>
      <Text className={body}>
        {answers.length + 1} de {view.films.length} •{' '}
        {stage === 'vote' ? 'Quer ver hoje?' : sharedQuestion(stage)}
      </Text>
      <CardVote
        key={card.id}
        card={{
          id: card.id,
          title: card.title,
          number: card.position,
          poster: card.card?.poster ?? undefined,
          year: card.card?.year ?? undefined,
        }}
        shared={{
          tv,
          posterWidth,
          stage: stage === 'reaction' ? 'proposal' : stage,
          ask,
        }}
        vote={async (film, vote) => {
          set([...answers, { film, vote }])
          ask('vote')
        }}
      />
      {stage !== 'vote' && button('Cancelar reação', () => ask('vote'))}
      {answers.length > 0 &&
        button('Voltar um filme', () => {
          ask('vote')
          set(answers.slice(0, -1))
        })}
    </>
  )
}
