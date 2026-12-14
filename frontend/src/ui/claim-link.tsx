import {
  type ClaimKeeperNotice,
  type ClaimKeeperRefusal,
  type ClaimRefusal,
  claimKeeperActionPath,
  claimKeeperPath,
  claimLoginPath,
} from '#/content/claim-link-address'
import type {
  ClaimLinkClosed,
  ClaimLinkRead,
  ClaimLinkState,
} from '@filmes/engine'
import { shortDate } from './dates'
import { AppLink } from './ds/button'
import { claimKeeperActionSubmit } from '#/content/people-mutations'
import { MutationForm } from '#/ui/post-form'
import { personPath } from '#/content/paths'
import { ImportsFrame } from './imports'
import { formButtonClass } from './ds/button-class'
import { PageHead } from './ds/page-head'
import { RowArrow } from './ds/row-arrow'
import { Slip } from './ds/slip'
import { Alert, PlainNotice } from './ds/status'
import { ShadcnButton as Button } from './shadcn/button'

/** The keeper's page (#521): hand a Pessoa over to her own account. */
const CLAIM_KEEPER = {
  back: (name: string) => `Voltar para ${name}`,
  title: (name: string) => `Entregar ${name}`,
  lead: (name: string) =>
    `Um link para ${name} entrar com a própria conta Google e ficar com a Pessoa, as Notas e as Sessões. Você continua cuidando desta Pessoa.`,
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
    falha: 'Não deu para salvar. O erro ficou registrado.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
  } satisfies Record<ClaimKeeperRefusal, string>,
} as const

/** The page the link opens. */
const CLAIM_LANDING = {
  brand: 'filmes',
  title: (name: string) => `Você é ${name}?`,
  lead: (name: string) =>
    `Entre com a sua conta Google para ficar com a Pessoa ${name} no filmes. As Notas, os Vetos e as Sessões passam a ser seus.`,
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
      'Outra Pessoa do filmes já tem o e-mail desta conta Google. Entre com outra conta.',
  } satisfies Record<ClaimRefusal, string>,
  unavailable: 'Não deu para abrir o link agora. Tente de novo daqui a pouco.',
} as const

// The Link de reivindicação (#521). The keeper's page, under the Pessoa's:
// make a link (the address shows once, since only its hash is kept) or
// turn the live one off. The page the link opens, outside the app shell
// like `/entrar`: the Pessoa's name and the one orange button to Google,
// or why the link no longer works.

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
    <Slip id="link-de-reivindicacao" title="Link" lead={CLAIM_KEEPER.rules}>
      {page.address && (
        <div className="flex flex-col gap-sm">
          <p>{CLAIM_KEEPER.fresh}</p>
          <input
            readOnly
            aria-label={CLAIM_KEEPER.fresh}
            value={page.address}
            className="w-full rounded-field border border-rule bg-surface-2 px-md py-sm font-mono text-meta"
          />
        </div>
      )}
      <p className="text-ink-2">
        {live ? CLAIM_KEEPER.live(live.expiresOn) : CLAIM_KEEPER.none}
      </p>
      <div className="flex flex-wrap gap-md">
        <MutationForm
          submit={claimKeeperActionSubmit}
          values={{ acao: 'criar' }}
          action={action}
        >
          <Button type="submit">
            {live ? CLAIM_KEEPER.createAgain : CLAIM_KEEPER.create}
          </Button>
        </MutationForm>
        {live && (
          <MutationForm
            submit={claimKeeperActionSubmit}
            values={{ acao: 'revogar' }}
            action={action}
          >
            <Button type="submit" variant="option">
              {CLAIM_KEEPER.revoke}
            </Button>
          </MutationForm>
        )}
      </div>
    </Slip>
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
      <header className="bg-case">
        <p className="mx-auto flex min-h-[56px] max-w-[464px] items-center px-2xl font-display text-brand text-case-ink">
          {CLAIM_LANDING.brand}
        </p>
      </header>
      <main className="mx-auto w-full max-w-[464px] px-2xl pt-14 pb-3xl sm:pt-24">
        <section
          aria-labelledby="reivindicar"
          className="flex flex-col gap-2xl rounded-panel border border-rule bg-surface p-2xl text-ink sm:p-3xl"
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
    <h1 id="reivindicar" className="font-display text-counter-title">
      {text}
    </h1>
  )
  if (link === null)
    return (
      <>
        {title(CLAIM_LANDING.closedTitle)}
        <Alert className="bg-surface">{CLAIM_LANDING.unavailable}</Alert>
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
          className={formButtonClass({ variant: 'option' })}
        >
          {CLAIM_LANDING.enter}
        </AppLink>
      </>
    )
  return (
    <>
      {title(CLAIM_LANDING.title(link.name))}
      {refusal ? (
        <Alert className="bg-surface">{CLAIM_LANDING.refusals[refusal]}</Alert>
      ) : (
        <p className="text-balance">{CLAIM_LANDING.lead(link.name)}</p>
      )}
      <AppLink
        href={claimLoginPath(chave)}
        className={formButtonClass({ className: 'sm:self-start' })}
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
      className="flex min-h-touch items-center justify-between gap-md border-t border-rule font-display text-row-title text-ink no-underline"
    >
      {CLAIM_KEEPER.title(name)}
      <RowArrow />
    </AppLink>
  )
}
