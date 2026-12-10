import type { ClaimLinkRead, ClaimLinkState } from '@filmes/engine'
import {
  claimKeeperActionPath,
  claimKeeperPath,
  claimLoginPath,
  type ClaimKeeperNotice,
  type ClaimKeeperRefusal,
  type ClaimRefusal,
} from '#/content/claim-link-address'
import { personPath } from '#/content/paths'
import { CLAIM_KEEPER, CLAIM_LANDING } from './claim-link.copy'
import { ImportsFrame } from './imports'
import { buttonVariants } from './kit/button-variants'
import { PageHead } from './kit/page-head'
import { RowArrow } from './kit/row-arrow'
import { SiteFooter } from './kit/site-footer'
import { Slip } from './kit/slip'
import { Alert, PlainNotice } from './kit/status'
import { ShadcnButton as Button } from './shadcn/button'

// The Link de reivindicação (#521). The keeper's page, under the Pessoa's:
// make a link (the address shows once, since only its hash is kept) or
// turn the live one off. The page the link opens, outside the app shell
// like `/entrar`: the Pessoa's name and the one orange button to Google,
// or why the link no longer works.

/** What the keeper's page receives. */
export type ClaimKeeperView = {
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
        <form method="post" action={action}>
          <input type="hidden" name="acao" value="criar" />
          <Button type="submit">
            {live ? CLAIM_KEEPER.createAgain : CLAIM_KEEPER.create}
          </Button>
        </form>
        {live && (
          <form method="post" action={action}>
            <input type="hidden" name="acao" value="revogar" />
            <Button type="submit" variant="option">
              {CLAIM_KEEPER.revoke}
            </Button>
          </form>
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
      <SiteFooter width="card" />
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
        <a href="/entrar" className={buttonVariants({ variant: 'option' })}>
          {CLAIM_LANDING.enter}
        </a>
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
      <a
        href={claimLoginPath(chave)}
        className={buttonVariants({ className: 'sm:self-start' })}
      >
        {CLAIM_LANDING.google}
      </a>
    </>
  )
}

/** The row on another Pessoa's page that leads to her keeper's page; none
 * for a Dono, who enters with her own account. */
export function ClaimLinkRow({ slug, name }: { slug: string; name: string }) {
  return (
    <a
      href={claimKeeperPath(slug)}
      className="flex min-h-touch items-center justify-between gap-md border-t border-dashed border-rule font-display text-row-title text-ink no-underline"
    >
      {CLAIM_KEEPER.title(name)}
      <RowArrow />
    </a>
  )
}
