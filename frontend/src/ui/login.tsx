import { SAVE_REFUSALS } from '@filmes/finder/words'
import { Checkbox } from './shadcn/checkbox'
import {
  EXAMPLE_PATH,
  MY_TASTE,
  type LoginRefusal,
  googleLoginPath,
  JOIN_PATH,
  type ClaimKeeperNotice,
  type ClaimKeeperRefusal,
  type ClaimRefusal,
  claimKeeperActionPath,
  claimKeeperPath,
  claimLoginPath,
  personPath,
} from '#/content/paths'
import {
  TRAKT_CONNECT,
  TRAKT_DISCONNECT,
  type TraktError,
} from '#/content/gallery-search'
import { LOGIN, TRAKT_SCREEN as TRAKT } from './account-labels'
import { Alert, PlainNotice } from './ds/notice'
import { PageHead, PageHeader } from './ds/page-header'
import { Panel } from './ds/panel'
import type { ScreenBack } from './ds/screen-back'
import { Input } from './shadcn/input'
import { BrandBar } from './brand-bar'
import { ReportProblem } from './report-button'
import { SiteFooter } from './feed'
import { NOTICES_PATH } from '#/content/paths'
import { ENTRIES, TextColumn } from './legal-page'
import { HouseholdSignIn } from '@filmes/finder/screens'
import { buttonClass } from './ds/button-class'
import type {
  ClaimLinkClosed,
  ClaimLinkRead,
  ClaimLinkState,
  CreditSource,
  Credit,
} from '@filmes/engine'
import { shortDate } from './dates'
import { AppLink, Button, FormButton } from './ds/button'
import { cx } from './ds/cx'
import { PRIVACY_PATH, TERMS_PATH } from '#/content/terms'
import { claimKeeperActionSubmit } from '#/content/people-mutations'
import { MutationForm } from '#/ui/post-form'
import { ImportsFrame } from './imports'
import { RowArrow } from './ds/row-arrow'
import tmdbLogo from './tmdb-logo.svg?url'
import type { ReactNode } from 'react'

/** `back`: the TV's page she came from; the server takes no other (#4068). */
export function HouseholdLoginForm({
  household,
  back,
}: {
  household?: string
  back?: string
}) {
  return (
    <form
      method="post"
      action={household ? '/api/casa/salvar' : '/api/casa/entrar'}
    >
      {household && <input type="hidden" name="casa" value={household} />}
      {back && <input type="hidden" name="voltar" value={back} />}
      <HouseholdSignIn
        setting={!!household}
        field={(name, label) => (
          <label className="mb-4 flex flex-col gap-2 text-body-m">
            {label}
            <Input
              required
              name={name}
              type={name === 'senha' ? 'password' : 'text'}
              autoComplete={
                name === 'identificador'
                  ? 'username'
                  : household
                    ? 'new-password'
                    : 'current-password'
              }
              minLength={4}
              maxLength={name === 'senha' ? 128 : 48}
              pattern={
                name === 'identificador' ? '[a-zA-Z0-9\\-]{4,48}' : undefined
              }
            />
          </label>
        )}
        submit={(label) => (
          <Button type="submit" variant={household ? 'secondary' : 'primary'}>
            {label}
          </Button>
        )}
      />
    </form>
  )
}

// The pages without a Dono, so outside the app shell: `/entrar`, and `/trakt` before the login (a Dono sees it in the
// shell).
//
// `/entrar`: the bar with the Finder mark, what Finder is (#921) and one raised
// card with the one brand button (#1035, the Sala de cinema system). The button is a link, since `/auth/google` answers a GET with the
// redirect to Google. When sign-in is off here the velvet button says
// "Tentar de novo" (#345): the retry is the only thing to do there, and the
// same link lands on Google once the server has sign-in again, or back on
// this refusal. Both pages end with the footer that
// links the sources' credits. On `/entrar` the bar and the footer take the
// page's column, so the mark sits over its left edge.

/** Under the title: the refusal, the deleted Conta, or the lead. */
function LoginLead({
  refusal,
  deleted,
}: {
  refusal: LoginRefusal | undefined
  deleted: boolean
}) {
  if (refusal) return <Alert>{LOGIN.refusals[refusal]}</Alert>
  return deleted ? (
    <p role="status" className="text-balance">
      {LOGIN.deleted}
    </p>
  ) : (
    <p className="text-balance">{LOGIN.lead}</p>
  )
}

/** What Finder is, under the card on a phone, where who comes to enter finds the button first (#2990), and at its left
 * from 900px (#921): one sentence, a small Cartaz,
 * the way to a whole one (#1178: "Ver um exemplo", a made-up night's
 * Cartaz on a page of its own, so its weight stays out of `/entrar`) and
 * the three steps of a night. The Cartaz is drawn, not a screenshot, so
 * `/entrar` loads no image. */
function LoginIntro() {
  const { intro } = LOGIN
  return (
    <div className="flex flex-col gap-4 min-[900px]:order-first">
      <p className="text-title-m text-balance font-stretch-condensed">
        {intro.lead}
      </p>
      <ol
        role="img"
        aria-label={intro.picture}
        className="flex flex-col gap-2 rounded-lg border border-line bg-raised p-3"
      >
        {intro.films.map((film, index) => (
          <li
            key={film.title}
            className="flex items-baseline gap-3 rounded-md bg-sunken px-3 py-2"
          >
            <span className="text-title-s text-fg-2 tabular-nums">
              {index + 1}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="text-title-s">{film.title}</span>
              <span className="text-caption text-pretty text-fg-2">
                {film.why}
              </span>
            </span>
          </li>
        ))}
      </ol>
      <a
        href={EXAMPLE_PATH}
        className={buttonClass({
          variant: 'quiet',
          className: '-mt-2 -ml-2 self-start',
        })}
      >
        {intro.example}
      </a>
      <ol
        aria-label={intro.stepsLabel}
        className="flex list-decimal flex-col gap-1 pl-4 text-body-m text-pretty"
      >
        {intro.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </div>
  )
}

type LoginProps = {
  refusal?: LoginRefusal
  deleted?: boolean
  back?: string
}

function googleButtonLabel(refusal: LoginProps['refusal']) {
  if (refusal === 'reivindicar') return LOGIN.otherAccount
  return refusal === 'indisponivel' ? LOGIN.retry : LOGIN.google
}

const NOTE_LINK = 'text-fg underline underline-offset-3 hover:text-fg-2'

/** The minimum age and the links to the Termos de uso and the privacy
 * policy, at the card's foot (#2533). */
function TermsNote() {
  const note = LOGIN.terms
  return (
    <p className="text-caption text-pretty text-fg-2">
      {note.lead}{' '}
      <AppLink href={TERMS_PATH} className={NOTE_LINK}>
        {note.terms}
      </AppLink>{' '}
      {note.and}{' '}
      <AppLink href={PRIVACY_PATH} className={NOTE_LINK}>
        {note.privacy}
      </AppLink>
      .
    </p>
  )
}

/** One column of a card's width; from 900px what the Finder is and the card,
 * side by side (#2990). */
const LOGIN_COLUMN = 'max-w-[464px] min-[900px]:max-w-page'

/** `deleted`: she just deleted her Conta (#606), and the page says so.
 * `back`: the title's page the login comes back to (#1175). */
export function Login({ refusal, deleted = false, back }: LoginProps) {
  return (
    <div className="flex min-h-dvh flex-col">
      <BrandBar column={LOGIN_COLUMN} />
      <main
        className={cx(
          LOGIN_COLUMN,
          'mx-auto flex w-full flex-col gap-8 px-4 py-8 sm:pt-14 min-[900px]:grid min-[900px]:grid-cols-2 min-[900px]:items-start min-[900px]:gap-x-12',
        )}
      >
        <section
          aria-labelledby="entrar"
          className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-6 text-fg"
        >
          <div className="flex flex-col gap-4">
            <h1
              id="entrar"
              className="text-display text-balance font-stretch-condensed"
            >
              {LOGIN.title}
            </h1>
            <LoginLead refusal={refusal} deleted={deleted} />
            <a href={googleLoginPath(back)} className={buttonClass()}>
              {googleButtonLabel(refusal)}
            </a>
            <a
              href={
                back ? `/perfis?voltar=${encodeURIComponent(back)}` : '/perfis'
              }
              data-reload
              className={buttonClass({ variant: 'secondary' })}
            >
              Entrar com uma Casa
            </a>
            {/* Votar numa Sessão needs no account (#1037). */}
            <a href={JOIN_PATH} className={buttonClass({ variant: 'quiet' })}>
              {LOGIN.joinCode}
            </a>
            {refusal !== 'reivindicar' && (
              <p className="border-t border-line pt-4 text-caption text-pretty text-fg-2">
                {LOGIN.access}
              </p>
            )}
            <TermsNote />
          </div>
        </section>
        <LoginIntro />
      </main>
      <SiteFooter width="login" still />
    </div>
  )
}

// `/trakt` (#295): any Pessoa with an email signs in with Google, consents and connects her own Trakt, or disconnects
// it.

type TraktPage =
  | { status: 'unavailable' }
  | { status: 'login' }
  | { status: 'connected' | 'disconnected'; name: string }

export function TraktScreen({
  page,
  error,
  inApp = false,
}: {
  page: TraktPage
  error?: TraktError
  /** A Dono is logged in: the page sits in the app shell, with the way
   * back to Importar (#274). */
  inApp?: boolean
}) {
  const body = (
    <main
      className={`mx-auto flex w-full max-w-page flex-col gap-6 px-gutter min-[900px]:pt-6 ${inApp ? 'pt-2' : 'pt-6'}`}
    >
      <PageHeader
        title={TRAKT.heading}
        back={
          inApp
            ? { href: `${MY_TASTE}/importar`, label: TRAKT.back }
            : undefined
        }
      />
      {error && <Alert>{TRAKT.errors[error]}</Alert>}
      <Panel id="trakt-history" title={TRAKT.title}>
        <div className="flex flex-col items-start gap-3 text-body-m">
          <TraktBody page={page} />
        </div>
      </Panel>
      <p className="text-caption text-fg-2">{TRAKT.notEndorsed}</p>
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

/** What the connection holds: sign in, consent and connect, or the
 * connected account and the way to disconnect it. */
function TraktBody({ page }: { page: TraktPage }) {
  if (page.status === 'unavailable') return <p>{TRAKT.unavailable}</p>
  if (page.status === 'login')
    return (
      <>
        <p>{TRAKT.login}</p>
        <a href="/auth/google" className={buttonClass()}>
          {TRAKT.google}
        </a>
      </>
    )
  return (
    <>
      <p className="font-semibold">{page.name}</p>
      {page.status === 'connected' ? (
        <>
          <p>{TRAKT.connected}</p>
          <form action={TRAKT_DISCONNECT} method="post">
            <FormButton type="submit" variant="option">
              {TRAKT.disconnect}
            </FormButton>
          </form>
        </>
      ) : (
        <form
          action={TRAKT_CONNECT}
          method="post"
          className="flex w-full flex-col items-start gap-3"
        >
          <TraktConsent />
          <label className="flex min-h-control w-full cursor-pointer items-center gap-2.5 rounded-md bg-sunken px-3 py-2">
            <Checkbox name="consentir" value="sim" required />
            <span>{TRAKT.consent}</span>
          </label>
          <FormButton type="submit">{TRAKT.connect}</FormButton>
          <p className="text-caption text-fg-2">{TRAKT.after}</p>
        </form>
      )}
    </>
  )
}

/** What the connection reads and what it sends, apart (#274). */
function TraktConsent() {
  return (
    <div className="flex flex-col gap-3">
      {TRAKT.does.map(({ title, items }) => (
        <div key={title} className="flex flex-col gap-1">
          <p className="font-semibold">{title}</p>
          <ul className="flex list-disc flex-col gap-1 pl-4">
            {items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

/** The keeper's page (#521): hand a Pessoa over to her own account. */
const CLAIM_KEEPER = {
  back: (name: string) => `Voltar para ${name}`,
  title: (name: string) => `Entregar ${name}`,
  lead: (name: string) =>
    `Um link para ${name} entrar com a própria conta Google e ficar com a Pessoa, as Notas e as Sessões. Você continua cuidando desta Pessoa.`,
  link: 'Link de entrega',
  rules: 'O link vale uma vez, por 7 dias. Fazer outro desliga o anterior.',
  create: 'Criar link',
  createAgain: 'Criar outro link',
  creating: 'Criando…',
  live: (expiresOn: string) =>
    `Há um link ativo, que vence em ${shortDate(expiresOn)}.`,
  none: 'Nenhum link ativo.',
  revoke: 'Desligar o link',
  fresh: 'Mande este link só para quem vai entrar. Ele aparece só agora:',
  owner: (name: string) =>
    `${name} já entra com a própria conta. Não há o que entregar.`,
  unavailable:
    'Não deu para ler esta Pessoa agora. Tente de novo daqui a pouco.',
  notices: {
    criado: 'Link criado.',
    revogado: 'Link desligado. Quem o abrir vê que não vale mais.',
  } satisfies Record<ClaimKeeperNotice, string>,
  refusals: {
    pedido: 'Não entendi o pedido. Tente de novo.',
    dono: 'Esta Pessoa já entra com a própria conta.',
    falha: SAVE_REFUSALS.falha,
    indisponivel: SAVE_REFUSALS.indisponivel,
  } satisfies Record<ClaimKeeperRefusal, string>,
} as const

/** The page the link opens. */
const CLAIM_LANDING = {
  title: (name: string) => `Você é ${name}?`,
  lead: (name: string) =>
    `Entre com a sua conta Google para ficar com a Pessoa ${name} no Finder. As Notas, os Vetos e as Sessões passam a ser seus.`,
  google: 'Entrar com Google',
  closedTitle: 'Este link não vale mais',
  closed: {
    unknown:
      'Este link está incompleto ou não existe. Peça um novo a quem o mandou.',
    used: 'Este link já foi usado. Se foi você, entre.',
    expired: 'Este link venceu. Peça um novo a quem o mandou.',
    revoked: 'Este link foi desligado. Peça um novo a quem o mandou.',
  } satisfies Record<ClaimLinkClosed, string>,
  enter: 'Entrar',
  refusals: {
    notas:
      'A sua conta já tem uma Pessoa com Notas, e cada conta fica com uma só. Entre com outra conta Google, ou avise quem mandou o link.',
    email:
      'Outra Pessoa do Finder já tem o e-mail desta conta Google. Entre com outra conta.',
    mudou:
      'A sua conta acabou de ficar com outra Pessoa. Confira e tente de novo.',
  } satisfies Record<ClaimRefusal, string>,
  unavailable: 'Não deu para abrir o link agora. Tente de novo daqui a pouco.',
} as const

// The Link de reivindicação (#521). The keeper's page, under the Pessoa's: make a link (the address shows once, since
// only its hash is kept) or turn the live one off. The page the link opens, outside the app shell like `/entrar`: the
// Pessoa's name and the one velvet button to Google, or why the link no longer works.

/** What the keeper's page receives. */
type ClaimKeeperView = {
  name: string
  state: ClaimLinkState
  address: string | null
}

export function ClaimKeeper({
  slug,
  page,
  notice,
  refusal,
}: {
  slug: string
  page: ClaimKeeperView | null
  notice?: ClaimKeeperNotice
  refusal?: ClaimKeeperRefusal
}) {
  const name = page?.name ?? slug
  return (
    <ImportsFrame
      back={CLAIM_KEEPER.back(name)}
      backTo={personPath(slug, false)}
    >
      <PageHead
        title={CLAIM_KEEPER.title(name)}
        lead={CLAIM_KEEPER.lead(name)}
      />
      {refusal && <Alert>{CLAIM_KEEPER.refusals[refusal]}</Alert>}
      {notice && <PlainNotice>{CLAIM_KEEPER.notices[notice]}</PlainNotice>}
      {page === null ? (
        <Alert>{CLAIM_KEEPER.unavailable}</Alert>
      ) : page.state.claimable ? (
        <KeeperForms slug={slug} page={page} />
      ) : (
        <p>{CLAIM_KEEPER.owner(name)}</p>
      )}
    </ImportsFrame>
  )
}

function KeeperForms({ slug, page }: { slug: string; page: ClaimKeeperView }) {
  const { live } = page.state
  const action = claimKeeperActionPath(slug)
  return (
    <Panel
      id="link-de-reivindicacao"
      title={CLAIM_KEEPER.link}
      lead={CLAIM_KEEPER.rules}
    >
      {page.address && (
        <div className="flex flex-col gap-2">
          <p>{CLAIM_KEEPER.fresh}</p>
          <Input
            readOnly
            aria-label={CLAIM_KEEPER.fresh}
            value={page.address}
          />
        </div>
      )}
      <p className="text-body-m text-fg-2">
        {live ? CLAIM_KEEPER.live(live.expiresOn) : CLAIM_KEEPER.none}
      </p>
      <div className="flex flex-wrap gap-2.5">
        <MutationForm
          submit={claimKeeperActionSubmit}
          values={{ acao: 'criar' }}
          action={action}
        >
          <FormButton type="submit">
            {live ? CLAIM_KEEPER.createAgain : CLAIM_KEEPER.create}
          </FormButton>
        </MutationForm>
        {live && (
          <MutationForm
            submit={claimKeeperActionSubmit}
            values={{ acao: 'revogar' }}
            action={action}
          >
            <FormButton type="submit" variant="option">
              {CLAIM_KEEPER.revoke}
            </FormButton>
          </MutationForm>
        )}
      </div>
    </Panel>
  )
}

/** The page the link opens. `link` null: the engine could not read it. */
export function ClaimLanding({
  chave,
  link,
  refusal,
}: {
  chave: string | null
  link: ClaimLinkRead | null
  refusal?: ClaimRefusal
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <BrandBar column="max-w-[464px]" />
      <main className="mx-auto w-full max-w-[464px] px-4 py-8 sm:pt-14">
        <section
          aria-labelledby="reivindicar"
          className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-6 text-fg"
        >
          <LandingBody chave={chave} link={link} refusal={refusal} />
        </section>
      </main>
    </div>
  )
}

function LandingBody({
  chave,
  link,
  refusal,
}: {
  chave: string | null
  link: ClaimLinkRead | null
  refusal?: ClaimRefusal
}) {
  const title = (text: string) => (
    <h1
      id="reivindicar"
      className="text-display text-balance font-stretch-condensed"
    >
      {text}
    </h1>
  )
  if (link === null)
    return (
      <>
        {title(CLAIM_LANDING.closedTitle)}
        <Alert>{CLAIM_LANDING.unavailable}</Alert>
      </>
    )
  if (link.status !== 'valid' || chave === null)
    return (
      <>
        {title(CLAIM_LANDING.closedTitle)}
        <p className="text-balance">
          {
            CLAIM_LANDING.closed[
              link.status === 'valid' ? 'unknown' : link.status
            ]
          }
        </p>
        <AppLink
          href="/entrar"
          className={buttonClass({ variant: 'secondary' })}
        >
          {CLAIM_LANDING.enter}
        </AppLink>
      </>
    )
  return (
    <>
      {title(CLAIM_LANDING.title(link.name))}
      {refusal ? (
        <Alert>{CLAIM_LANDING.refusals[refusal]}</Alert>
      ) : (
        <p className="text-balance">{CLAIM_LANDING.lead(link.name)}</p>
      )}
      <AppLink
        href={claimLoginPath(chave)}
        className={buttonClass({ className: 'sm:self-start' })}
      >
        {CLAIM_LANDING.google}
      </AppLink>
    </>
  )
}

/** The row on another Pessoa's page that leads to her keeper's page; none
 * for a Dono, who enters with her own account. */
export function ClaimLinkRow({ slug, name }: { slug: string; name: string }) {
  return (
    <AppLink
      href={claimKeeperPath(slug)}
      className="flex min-h-control items-center justify-between gap-2.5 border-t border-line text-title-s text-fg no-underline"
    >
      {CLAIM_KEEPER.title(name)}
      <RowArrow />
    </AppLink>
  )
}

const CREDITS_PAGE = {
  title: 'Créditos',
  lead: 'Os filmes, as capas e as notas vêm destas fontes. O aviso que cada uma pede fica aqui, não nos cards. Só a JustWatch aparece também em Onde assistir.',
  sources: 'Fontes',
  notices: 'Bibliotecas de terceiros e as licenças delas',
  source: 'Código-fonte',
  sourceText:
    'O código do Finder é aberto, sob a licença AGPL-3.0. O cliente do Finder, que inclui o app para Android e TV, está sob a GPLv3, porque o app leva o decodificador FFmpeg.',
  sourceLink: 'Código-fonte no GitHub',
} as const

/** The repository, offered to whoever uses the site (AGPL-3.0 §13, #2536). */
const SOURCE_URL = 'https://github.com/YgorPerez/filmes'

/** What Finder takes from each source of the engine's `CREDITS`. */
const CREDIT_USES: Readonly<Record<CreditSource, string>> = {
  IMDb: 'Os filmes, o elenco, a nota e os votos, e as notas que cada Pessoa importa.',
  TMDB: 'As capas, os logos dos filmes, os títulos em português e as sinopses.',
  JustWatch:
    'Onde cada filme está no Brasil (assinatura, grátis, aluguel e compra), pelo TMDB.',
  Wikidata:
    'Quem fez cada filme, séries, prêmios, a Criterion Collection, datas de estreia, subgêneros e classificação etária.',
  Wikipedia:
    'Os filmes da competição principal de Cannes, Berlim e Veneza, das páginas de cada edição, e os enredos dos filmes, de onde um modelo tira tags. Essas tags também ficam sob a CC BY-SA 4.0.',
  MovieLens:
    'As notas de quem deu 4 ou mais a um filme e a outro, e as tags dos filmes que o Tag Genome 2021 não tem.',
  'Tag Genome': 'As tags dos filmes, que movem o Clima e o Parecido.',
  OMDb: 'A classificação etária, quando falta no Wikidata, e a nota da crítica dos primeiros filmes.',
  'Rotten Tomatoes': 'O Tomatometer, pelo OMDb, na linha do filme.',
  Metacritic: 'O Metascore, pelo OMDb, na linha do filme.',
  'Does the Dog Die': 'Os avisos de conteúdo ("um cachorro morre").',
  Trakt:
    'O histórico, as notas e a lista para ver que cada Pessoa importa. Quem conecta a conta recebe lá o que viu e a nota que deu. E as resenhas de fora, na página do título.',
  Letterboxd:
    'O histórico, as notas e a lista para ver do export que cada Pessoa baixa.',
  Simkl:
    'O histórico, as notas e a lista para ver do backup que cada Pessoa baixa.',
  'TV Time':
    'Os filmes vistos, as notas e a lista para ver do export que cada Pessoa baixa.',
  YouTube: 'Os trailers, pelo link do card.',
  OpenSubtitles:
    'Legendas para o arquivo que toca, achadas pelo código do arquivo ou pelo título.',
  Subdl: 'Legendas para o título que toca, quando o OpenSubtitles não tem.',
  SubSource:
    'Legendas para o título que toca, quando as outras fontes não têm.',
  DeepL:
    'A tradução da legenda em inglês, com a chave da Casa, quando nenhuma fonte tem legenda no idioma do perfil.',
  AniSkip:
    'Onde começam e terminam as aberturas e os encerramentos dos animes.',
  IntroDB:
    'Onde começam o resumo, a abertura e os créditos de cada episódio, para os botões de pular.',
  SkipTheFiller: 'Quais episódios de anime são canônicos, mistos ou fillers.',
  AniBridge:
    'Qual episódio do Finder é cada episódio de um anime no AniList, no MyAnimeList e no AniDB.',
  'Fribb/anime-lists':
    'Qual título do Finder é cada anime no Kitsu e no Simkl, e nos outros sites quando o AniBridge não diz.',
  'The Guardian':
    'As manchetes sobre um filme e a foto de cada matéria, em Notícias, na página dele. Ficam em inglês, como vieram.',
}

// `/creditos` (#292): every source Finder reads, linked, with what it gives (`CREDIT_USES`) and the notice its terms
// ask for, word for word (`CREDITS` in the engine), its addresses as links. Open to anyone and reached from every
// page's footer: the route puts it in the app shell for a Dono and in `OutsideShell` for anyone else. TMDB's terms
// also ask for its logo, smaller than the Finder mark of the bar: its approved short logo, 14px high, is TMDB's name in
// the heading.

/** TMDB's approved "blue short" logo
 * (themoviedb.org/about/logos-attribution), the file as TMDB serves it.
 * It names the source, so the heading does not write "TMDB" twice. */
function TmdbLogo() {
  return (
    <img src={tmdbLogo} alt="TMDB" data-logo="tmdb" className="h-3.5 w-auto" />
  )
}

/** An address in a notice, up to a space or a parenthesis, without the
 * sentence's closing stop. */
const ADDRESS = /https?:\/\/[^\s()]+[^\s().,;]/g

/** The notice word for word, each address in it a link. */
function Notice({ text }: { text: string }) {
  const parts: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(ADDRESS)) {
    const [url] = match
    parts.push(text.slice(last, match.index))
    parts.push(
      <AppLink
        key={match.index}
        href={url}
        className="tap-target text-fg-2 underline underline-offset-2 hover:text-fg"
      >
        {url}
      </AppLink>,
    )
    last = match.index + url.length
  }
  parts.push(text.slice(last))
  return (
    <p className="text-caption text-pretty break-words text-fg-2">{parts}</p>
  )
}

/** A link alone on its line, in a 44px row (#2837). */
const CREDITS_LINK =
  'inline-flex min-h-11 items-center self-start text-fg-2 underline underline-offset-2 hover:text-fg'

/** The page itself, the column under the bar. */
export function Credits({
  credits,
  back,
}: {
  credits: readonly Credit[]
  /** Você, for a Dono. */
  back?: ScreenBack | undefined
}) {
  return (
    <TextColumn title={CREDITS_PAGE.title} lead={CREDITS_PAGE.lead} back={back}>
      <ul aria-label={CREDITS_PAGE.sources} className={ENTRIES}>
        {credits.map(({ source, url, notice }) => (
          <li
            key={source}
            className="flex flex-col gap-1 border-t border-line pt-2"
          >
            <h2 className="text-title-m">
              <AppLink
                href={url}
                className="inline-flex min-h-11 items-center text-fg underline underline-offset-3"
              >
                {source === 'TMDB' ? <TmdbLogo /> : source}
              </AppLink>
            </h2>
            <p className="text-pretty text-fg-2">{CREDIT_USES[source]}</p>
            {notice && <Notice text={notice} />}
          </li>
        ))}
      </ul>
      <AppLink href={NOTICES_PATH} className={CREDITS_LINK}>
        {CREDITS_PAGE.notices}
      </AppLink>
      <section
        aria-labelledby="codigo-fonte"
        className="flex flex-col gap-1.5 border-t border-line pt-4"
      >
        <h2 id="codigo-fonte" className="text-title-m">
          {CREDITS_PAGE.source}
        </h2>
        <p className="text-pretty text-fg-2">{CREDITS_PAGE.sourceText}</p>
        <AppLink href={SOURCE_URL} className={CREDITS_LINK}>
          {CREDITS_PAGE.sourceLink}
        </AppLink>
      </section>
    </TextColumn>
  )
}
