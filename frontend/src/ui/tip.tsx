import type { ReactNode } from 'react'
import { filmActionPath } from '#/content/film-action'
import { ANY, tipPath, tipWhere, type TipSearch } from '#/content/tip-address'
import type { ServiceChoice } from '#/platform/only-ours'
import type { TipDraw, TipFilm, TipPage } from '#/platform/tip'
import { buttonClass } from './ds/button-class'
import { EmptyState } from './ds/empty-state'
import { Icon } from './ds/icons'
import { formatNota } from './ds/nota'
import { Notice } from './ds/notice'
import { PageHeader } from './ds/page-header'
import { Poster } from './ds/poster'
import { PostForm } from './kit/post-form'
import { ServiceLogo } from './service-logo'
import { reasonText, TIP } from './tip.copy'
import { WatchProvidersBlock } from './watch-providers'

// The Dica (#1179): one film for the logged-in Dono outside a Sessão. Three
// taps, each a link that adds its choice to the address (so the page works
// without the JavaScript): filme ou série, a Clima or "tanto faz", and
// where (a Casa's Serviços, one service, or "tanto faz"). Then one film,
// with its poster, its Motivo, the first "Por que" lines and Onde assistir,
// and "Outra" (the address carries the films already given, so none
// repeats), "Quero ver" (the film page's form: her Lista do filmes) and
// "Abrir uma Sessão com este" (Nova Sessão with the film as the Parecido).
// Nothing is recorded by looking.

const OPTION = buttonClass({ variant: 'secondary', className: 'w-full' })

/** One step: its place, its question and its options. */
function Step({
  n,
  title,
  children,
}: {
  n: number
  title: string
  children: ReactNode
}) {
  return (
    <section aria-labelledby="dica-passo" className="flex flex-col gap-3">
      <h2 id="dica-passo" className="flex flex-col gap-1">
        <span className="text-overline text-fg-2">{TIP.step(n)}</span>
        <span className="text-title-m">{title}</span>
      </h2>
      {children}
    </section>
  )
}

function Options({ children }: { children: ReactNode }) {
  return (
    <ul className="grid grid-cols-2 gap-2 min-[600px]:grid-cols-3">
      {children}
    </ul>
  )
}

function Option({ href, children }: { href: string; children: ReactNode }) {
  return (
    <li className="flex">
      <a href={href} className={OPTION}>
        {children}
      </a>
    </li>
  )
}

function KindStep({ search }: { search: TipSearch }) {
  return (
    <Step n={1} title={TIP.kind.title}>
      <Options>
        <Option href={tipPath({ ...search, tipo: 'filme' })}>
          {TIP.kind.film}
        </Option>
        <Option href={tipPath({ ...search, tipo: 'serie' })}>
          {TIP.kind.show}
        </Option>
      </Options>
    </Step>
  )
}

function MoodStep({ search, moods }: { search: TipSearch; moods: string[] }) {
  return (
    <Step n={2} title={TIP.mood.title}>
      <Options>
        <Option href={tipPath({ ...search, clima: ANY })}>{TIP.any}</Option>
        {moods.map((mood) => (
          <Option key={mood} href={tipPath({ ...search, clima: mood })}>
            <span className="first-letter:uppercase">{mood}</span>
          </Option>
        ))}
      </Options>
    </Step>
  )
}

const serviceName = (service: ServiceChoice) =>
  service.name ?? `Serviço ${service.id}`

function WhereStep({
  search,
  page,
}: {
  search: TipSearch
  page: Pick<TipPage, 'households' | 'services'>
}) {
  return (
    <Step n={3} title={TIP.where.title}>
      <Options>
        <Option href={tipPath({ ...search, onde: ANY })}>{TIP.any}</Option>
        {page.households.map((casa) => (
          <Option
            key={casa.slug}
            href={tipPath({ ...search, onde: `casa:${casa.slug}` })}
          >
            {TIP.where.household(casa.name)}
          </Option>
        ))}
      </Options>
      {page.services.length === 0 ? (
        <p className="text-body-m text-fg-2">{TIP.where.noServices}</p>
      ) : (
        <>
          <h3 className="mt-2 text-overline text-fg-2">{TIP.where.service}</h3>
          <Options>
            {page.services.map((service) => (
              <Option
                key={service.id}
                href={tipPath({ ...search, onde: String(service.id) })}
              >
                <ServiceLogo
                  name={serviceName(service)}
                  logo={service.logo}
                  className="size-6"
                />
                <span className="truncate">{serviceName(service)}</span>
              </Option>
            ))}
          </Options>
        </>
      )}
    </Step>
  )
}

/** Where she chose, in words. */
function whereLabel(page: TipPage): string | null {
  const where = tipWhere(page.search.onde)
  if (page.search.onde === undefined) return null
  if (where === null) return null
  if ('household' in where)
    return page.households.find((h) => h.slug === where.household)?.name ?? null
  const service = page.services.find((s) => s.id === where.service)
  return service ? serviceName(service) : `Serviço ${where.service}`
}

/** What she tapped so far, and the way back to the start. */
function Chosen({ page }: { page: TipPage }) {
  const { tipo, clima } = page.search
  if (tipo === undefined) return null
  const parts = [
    tipo === 'serie' ? TIP.kind.show : TIP.kind.film,
    clima === undefined || clima === ANY ? null : clima,
    whereLabel(page),
  ].filter((part) => part !== null)
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body-m text-fg-2">
      <span>
        <span className="sr-only">{TIP.chosen}: </span>
        {parts.join(' · ')}
      </span>
      <a
        href={tipPath()}
        className="inline-flex min-h-11 items-center text-brand-ink underline underline-offset-4"
      >
        {TIP.restart}
      </a>
    </p>
  )
}

const filmPath = (film: TipFilm) =>
  `/${film.kind === 'show' ? 'serie' : 'filme'}/${encodeURIComponent(film.id)}`

const sessionPath = (film: TipFilm) =>
  `/sessoes/nova?parecido=${encodeURIComponent(film.id)}${film.kind === 'show' ? '&tipo=serie' : ''}`

/** The film: its poster, its title, the Motivo and her first lines. */
function Film({ film }: { film: TipFilm }) {
  const reason = reasonText(film.reason)
  return (
    <div className="grid grid-cols-[112px_1fr] items-start gap-4 min-[600px]:grid-cols-[160px_1fr]">
      <Poster
        src={film.poster}
        title={film.title}
        sizes="(min-width: 600px) 160px, 112px"
        priority
      />
      <div className="flex min-w-0 flex-col gap-2">
        <h2 className="text-title-l text-balance font-stretch-semi-condensed">
          <a
            href={filmPath(film)}
            className="inline-flex min-h-11 items-center text-fg no-underline"
          >
            {film.title}
          </a>
          {film.year !== null && (
            <span className="text-fg-2"> ({film.year})</span>
          )}
        </h2>
        {reason && <p className="text-body-m">{reason}</p>}
        {film.lines.length > 0 && (
          <ul className="flex flex-col gap-1 text-body-m text-fg-2">
            {film.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        {film.predicted !== null && (
          <p className="text-caption text-fg-2">
            {TIP.predicted(formatNota(film.predicted))}
          </p>
        )}
      </div>
    </div>
  )
}

/** "Outra", "Quero ver" and "Abrir uma Sessão com este". */
function Actions({
  film,
  draw,
  search,
}: {
  film: TipFilm
  draw: TipDraw
  search: TipSearch
}) {
  const other = tipPath({ ...search, fora: [...draw.after, film.id].join(',') })
  return (
    <div className="flex flex-col gap-2 min-[600px]:flex-row min-[600px]:flex-wrap">
      {draw.left > 0 && (
        <a href={other} className={buttonClass()}>
          {TIP.other}
        </a>
      )}
      <PostForm action={filmActionPath(film.id)} className="flex">
        {(busy) => (
          <>
            <input type="hidden" name="acao" value="quero-ver" />
            <button
              type="submit"
              disabled={busy}
              className={buttonClass({
                variant: 'secondary',
                className: 'w-full',
              })}
            >
              <Icon name="bookmark" size={20} />
              {TIP.want}
            </button>
          </>
        )}
      </PostForm>
      <a
        href={sessionPath(film)}
        className={buttonClass({ variant: 'secondary' })}
      >
        {TIP.session}
      </a>
    </div>
  )
}

/** The film that came out, or why none did. */
function Drawn({ draw, search }: { draw: TipDraw; search: TipSearch }) {
  const { film } = draw
  if (film === null) {
    const words = draw.after.length > 0 ? TIP.done : TIP.none
    return (
      <EmptyState icon="search" title={words.title}>
        {words.text}
      </EmptyState>
    )
  }
  return (
    <section aria-label={film.title} className="flex flex-col gap-5">
      <Film film={film} />
      <Actions film={film} draw={draw} search={search} />
      <WatchProvidersBlock providers={film.providers} />
    </section>
  )
}

function Body({ page }: { page: TipPage }) {
  const { search } = page
  if (search.tipo === undefined) return <KindStep search={search} />
  if (search.clima === undefined)
    return <MoodStep search={search} moods={page.moods} />
  if (search.onde === undefined)
    return <WhereStep search={search} page={page} />
  if (page.draw === null) return <Notice tone="alert">{TIP.failed}</Notice>
  return <Drawn draw={page.draw} search={search} />
}

export function TipScreen({ page }: { page: TipPage }) {
  return (
    <main className="mx-auto flex max-w-page flex-col gap-6 bg-canvas px-4 pt-6 pb-10 font-ui text-fg min-[900px]:pt-10">
      <PageHeader title={TIP.title} lead={TIP.lead} back={TIP.back} />
      <Chosen page={page} />
      <Body page={page} />
    </main>
  )
}
