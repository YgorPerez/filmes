import type { WaitingTitle } from '@filmes/engine'
import {
  SIMKL_CONNECT,
  SIMKL_DISCONNECT,
  SIMKL_PATH,
  SIMKL_READ,
  type SimklError,
} from '#/content/connected-services'
import { MY_TASTE } from '#/content/paths'
import type { SimklPageView } from '#/platform/service-pages'
import { dateTime } from './dates'
import { AppLink, FormButton } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Alert, PlainNotice } from './ds/notice'
import { PageHeader } from './ds/page-header'
import { Panel } from './ds/panel'
import { RowArrow } from './ds/row-arrow'
import { ReportProblem } from './report-button'
import { Checkbox } from './shadcn/checkbox'

// `/simkl` (#4197): a Pessoa reads what her Simkl gives and gets, connects it, sees when it was last read and what found no
// place in the Catálogo, and disconnects it. Simkl's rules ask its name and a link to each title's page there wherever its data
// shows.

const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`

const COPY = {
  heading: 'Simkl',
  back: 'Importar e exportar',
  title: 'Filmes, séries e animes',
  login: 'Entre com a sua conta Google para conectar sua conta do Simkl.',
  google: 'Entrar com Google',
  child:
    'O perfil de uma criança não conecta contas de fora. A lista dela não sai do Finder.',
  connect: 'Conectar o Simkl',
  does: [
    {
      title: 'O Finder lê do seu Simkl',
      items: [
        'o que você viu, as notas, os estados e a lista para ver, de filmes, séries e animes',
        'ao conectar, quando você abre o Finder ou uma Sessão (no máximo a cada 15 minutos), quando algo seu muda no Finder e quando você pedir aqui',
      ],
    },
    {
      title: 'O Finder guarda no servidor dele',
      items: [
        'essa lista, com o nome, os números e as datas de cada título, enquanto você estiver conectado',
        'a autorização que o Simkl dá, cifrada. A sua senha nunca passa por aqui',
        'nada de título adulto, nem o nome',
      ],
    },
    {
      title: 'O Finder envia ao seu Simkl',
      items: [
        'ao conectar, o histórico que já está aqui, inclusive o que veio de outros serviços',
        'depois, o que mudar nos filmes e episódios vistos, nas notas, nos estados e na lista para ver, inclusive o que você tirar',
      ],
    },
  ],
  consent: 'Autorizo a leitura, a guarda e o envio descritos acima',
  after:
    'O Simkl pede que você entre e aprove. Depois você volta para esta página, e a lista começa a entrar.',
  connected: 'Sua conta está conectada.',
  reading:
    'Lendo a sua lista e enviando o que falta lá. A primeira vez pode levar alguns minutos; você pode sair desta página.',
  never: 'A sua lista ainda não foi lida.',
  readAt: (at: string) => `Última leitura: ${at}`,
  brought: (n: number) =>
    `${plural(n, 'título', 'títulos')} do Simkl no Finder`,
  own: (n: number) =>
    `${plural(n, 'título já tinha', 'títulos já tinham')} uma nota sua no Finder: vale a que você deu aqui.`,
  readNow: 'Ler agora',
  failed:
    'A última atualização com o Simkl não deu certo. O que já entrou continua, e o Finder tenta de novo na sua próxima visita.',
  wait: (at: string) =>
    `O seu Simkl chegou ao limite de pedidos do dia. O Finder volta a ler depois de ${at}.`,
  stopped: (titles: number, of: number) =>
    `Sumiram ${titles.toLocaleString('pt-BR')} dos ${plural(of, 'título', 'títulos')} da sua lista no Simkl de uma vez. O Finder não apagou nada e parou de ler e de enviar. Se eles voltarem à lista de lá, ele continua sozinho.`,
  disconnect: 'Desconectar o Simkl',
  leaving:
    'Ao desconectar, o Finder apaga a autorização e o que veio só do Simkl. O que você marcou aqui ou trouxe de outro lugar fica, e a sua lista no Simkl continua como está, com o que o Finder enviou.',
  remains:
    'A conexão com o Simkl acabou, e o que veio dele continua aqui. Conecte de novo para atualizar, ou apague.',
  erase: 'Apagar o que veio do Simkl',
  waiting: {
    title: 'Sem lugar no Finder',
    lead: 'O Finder não achou com certeza o que são estes títulos, e não adivinha. Ele tenta de novo a cada leitura.',
    unnamed: (kind: 'film' | 'show', number: string) =>
      `${kind === 'film' ? 'Filme' : 'Série'} ${number} do Simkl`,
    hidden:
      'Não deu para saber se é um título adulto, então o nome não foi guardado.',
    there: (name: string) => `Ver ${name} no Simkl`,
    link: 'Ver no Simkl',
    episodes: (n: number) => plural(n, 'episódio', 'episódios'),
  },
  source: 'Dados do Simkl',
  notEndorsed:
    'O Finder usa o Simkl e não é endossado nem certificado por ele.',
  errors: {
    simkl: 'O Simkl não concluiu a conexão. Tente de novo.',
    consentimento: 'Marque a caixa para autorizar o que está acima.',
    apagar:
      'A conexão acabou, mas o que veio do Simkl ainda não foi apagado. Tente de novo daqui a pouco.',
  } satisfies Record<SimklError, string>,
} as const

/** Why a title waits, by the engine's reason. */
const REASONS: Readonly<Record<string, string>> = {
  not_in_catalog: 'O Catálogo não tem este título.',
  special: 'É um especial, que o Catálogo não lista como episódio.',
  no_episode: 'O Catálogo não tem um episódio com esse número.',
  not_aligned: 'As temporadas de lá e as daqui não batem com certeza.',
  several_titles: 'Pode ser mais de um título daqui.',
  source_unavailable: 'Faltou a resposta de uma fonte.',
}
const NO_MATCH = 'Nenhuma fonte diz qual título daqui é este.'

export function SimklScreen({
  page,
  error,
  inApp = false,
}: {
  page: SimklPageView
  error?: SimklError
  /** A Dono is logged in: the page sits in the app shell. */
  inApp?: boolean
}) {
  const waiting = 'waiting' in page ? page.waiting : []
  const body = (
    <main
      className={`mx-auto flex w-full max-w-page flex-col gap-6 px-gutter min-[900px]:pt-6 ${inApp ? 'pt-2' : 'pt-6'}`}
    >
      <PageHeader
        title={COPY.heading}
        back={
          inApp ? { href: `${MY_TASTE}/importar`, label: COPY.back } : undefined
        }
      />
      {error && <Alert>{COPY.errors[error]}</Alert>}
      <Panel id="simkl-list" title={COPY.title}>
        <div className="flex flex-col items-start gap-3 text-body-m">
          <Body page={page} />
        </div>
      </Panel>
      {waiting.length > 0 && <Waiting titles={waiting} />}
      <p className="text-caption text-fg-2">{COPY.notEndorsed}</p>
    </main>
  )
  if (inApp) return body
  return (
    <div className="flex min-h-dvh flex-col">
      {body}
      <ReportProblem />
    </div>
  )
}

function Body({ page }: { page: SimklPageView }) {
  switch (page.status) {
    case 'login':
      return (
        <>
          <p>{COPY.login}</p>
          <a href="/auth/google" className={buttonClass()}>
            {COPY.google}
          </a>
        </>
      )
    case 'child':
      return <p>{COPY.child}</p>
    case 'connected':
      return <Connected page={page} />
    case 'disconnected':
      return (
        <>
          <p className="font-semibold">{page.name}</p>
          {page.titles + page.waiting.length > 0 && (
            <>
              <PlainNotice>{COPY.remains}</PlainNotice>
              <PostButton action={SIMKL_DISCONNECT} label={COPY.erase} />
            </>
          )}
          <Consent />
        </>
      )
  }
}

function PostButton({ action, label }: { action: string; label: string }) {
  return (
    <form action={action} method="post">
      <FormButton type="submit" variant="option">
        {label}
      </FormButton>
    </form>
  )
}

function Connected({
  page,
}: {
  page: Extract<SimklPageView, { status: 'connected' }>
}) {
  const { reading, readAt, failed, waitUntil, titles, own, stopped } = page
  const at = (ms: number) => dateTime(new Date(ms).toISOString())
  return (
    <>
      <p className="font-semibold">{page.name}</p>
      <p>{COPY.connected}</p>
      <div role="status" className="flex flex-col gap-1">
        {reading ? (
          <p>{COPY.reading}</p>
        ) : (
          <p>{readAt === null ? COPY.never : COPY.readAt(at(readAt))}</p>
        )}
        {titles > 0 && <p>{COPY.brought(titles)}</p>}
        {own > 0 && <p className="text-fg-2">{COPY.own(own)}</p>}
      </div>
      {stopped && <Alert>{COPY.stopped(stopped.titles, stopped.of)}</Alert>}
      {waitUntil !== null ? (
        <PlainNotice>{COPY.wait(at(waitUntil))}</PlainNotice>
      ) : (
        <>
          {failed && !reading && <Alert>{COPY.failed}</Alert>}
          {!reading && <PostButton action={SIMKL_READ} label={COPY.readNow} />}
        </>
      )}
      <PostButton action={SIMKL_DISCONNECT} label={COPY.disconnect} />
      <p className="text-caption text-fg-2">{COPY.leaving}</p>
    </>
  )
}

/** What is read, kept and sent, and the yes to all of it. */
function Consent() {
  return (
    <form
      action={SIMKL_CONNECT}
      method="post"
      className="flex w-full flex-col items-start gap-3"
    >
      {COPY.does.map(({ title, items }) => (
        <div key={title} className="flex flex-col gap-1">
          <p className="font-semibold">{title}</p>
          <ul className="flex list-disc flex-col gap-1 pl-4">
            {items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ))}
      <label className="flex min-h-control w-full cursor-pointer items-center gap-2.5 rounded-md bg-sunken px-3 py-2">
        <Checkbox name="consentir" value="sim" required />
        <span>{COPY.consent}</span>
      </label>
      <FormButton type="submit">{COPY.connect}</FormButton>
      <p className="text-caption text-fg-2">{COPY.after}</p>
    </form>
  )
}

/** The titles with no place, each with its page on Simkl. */
function Waiting({ titles }: { titles: readonly WaitingTitle[] }) {
  const { waiting } = COPY
  return (
    <Panel id="simkl-waiting" title={waiting.title}>
      <div className="flex flex-col gap-3 text-body-m">
        <p className="text-fg-2">{waiting.lead}</p>
        <ul className="flex flex-col divide-y divide-line">
          {titles.map(
            ({ key, kind, name, year, number, page, reason, episodes }) => {
              const shown = name ?? waiting.unnamed(kind, number)
              return (
                <li
                  key={key}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2"
                >
                  <div className="flex min-w-0 flex-col">
                    <p className="font-semibold break-words">
                      {shown}
                      {year !== null && ` (${year})`}
                      {episodes > 0 && ` · ${waiting.episodes(episodes)}`}
                    </p>
                    <p className="text-caption text-fg-2">
                      {REASONS[reason] ?? NO_MATCH}
                      {name === null && ` ${waiting.hidden}`}
                    </p>
                  </div>
                  {page !== null && (
                    <a
                      href={page}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={waiting.there(shown)}
                      className={buttonClass({
                        variant: 'quiet',
                        className: '-mx-2',
                      })}
                    >
                      {waiting.link}
                    </a>
                  )}
                </li>
              )
            },
          )}
        </ul>
        <p className="text-caption text-fg-2">{COPY.source}</p>
      </div>
    </Panel>
  )
}

const ENTRY = {
  connect:
    'Conecte a sua conta para trazer o que você viu, as notas e a lista para ver, de filmes, séries e animes.',
  connected:
    'Sua conta está conectada. Veja a última leitura e o que ficou sem lugar.',
  open: 'Conectar o Simkl',
  manage: 'Ver a conexão',
}

/** Her Simkl on the page of Importar. */
export function SimklEntry({ connected }: { connected: boolean }) {
  return (
    <div className="flex flex-col gap-2.5">
      <p className="text-body-m text-fg-2">
        {connected ? ENTRY.connected : ENTRY.connect}
      </p>
      <AppLink
        href={SIMKL_PATH}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {connected ? ENTRY.manage : ENTRY.open}
        <RowArrow />
      </AppLink>
    </div>
  )
}
