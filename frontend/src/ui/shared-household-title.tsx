import {
  offerGroups,
  TITLE_PAGE,
  titleShortcuts,
  type CastEntry,
  type TitlePage,
} from '@filmes/finder/title-page'
import type { Viewer } from '@filmes/finder/web-discovery'
import { useId, type ReactNode } from 'react'
import { Avatar } from './ds/avatar'
import {
  EvidenceKey,
  EvidenceLine,
  type EvidenceStrength,
} from './ds/film-header'
import { ServiceLogo } from './explore-tabs'
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from './shadcn/carousel'

// A title open in a Casa session (#2831): who watches it, and the sections of
// the title page over what the server sends of it. All of them open, as on
// `/filme`.

/** Her avatar, for a name beside it. */
export const CasaFace = ({ name, avatar }: Omit<Viewer, 'person'>) => (
  <Avatar
    named
    person={{
      ...avatar,
      name,
      initial: avatar?.initial ?? name.slice(0, 1),
      color: avatar?.color ?? 1,
    }}
  />
)

/** Who watches: each face with its name. */
export function CasaViewers({ viewers }: { viewers: readonly Viewer[] }) {
  const label = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <p id={label} className="text-caption text-fg-2">
        Quem está assistindo
      </p>
      <ul aria-labelledby={label} className="flex flex-wrap gap-x-4 gap-y-2">
        {viewers.map(({ person, name, avatar }) => (
          <li key={person} className="flex items-center gap-2 text-control-m">
            <CasaFace name={name} avatar={avatar} />
            {name}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Section({
  title,
  actions,
  children,
}: {
  title: string
  actions?: ReactNode
  children: ReactNode
}) {
  const heading = useId()
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id={heading} className="text-title-m">
          {title}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  )
}

const Quiet = ({ children }: { children: string }) => (
  <p className="text-body-m text-fg-2">{children}</p>
)

const STRENGTH: Readonly<Record<string, EvidenceStrength>> = {
  forte: 'strong',
  moderada: 'moderate',
  fraca: 'weak',
}

function Why({ you }: { you: TitlePage['you'] }) {
  if (!you?.why.length)
    return (
      <Section title={TITLE_PAGE.why}>
        <Quiet>{TITLE_PAGE.noReasons}</Quiet>
      </Section>
    )
  return (
    <Section title={you.whyTitle}>
      <EvidenceKey />
      <ul className="flex flex-col gap-2">
        {you.why.map((line) => (
          <EvidenceLine
            key={line.text}
            strength={STRENGTH[line.strength] ?? 'weak'}
            against={line.against}
            source={line.source}
          >
            {line.text}
          </EvidenceLine>
        ))}
      </ul>
    </Section>
  )
}

function Watch({ watch }: { watch: TitlePage['watch'] }) {
  if (!watch)
    return (
      <Section title={TITLE_PAGE.watch}>
        <Quiet>{TITLE_PAGE.unavailable}</Quiet>
      </Section>
    )
  const groups = offerGroups(watch)
  return (
    <Section title={TITLE_PAGE.watch}>
      {groups.length === 0 && <Quiet>{TITLE_PAGE.noOffer}</Quiet>}
      <dl className="flex flex-wrap gap-x-6 gap-y-3">
        {groups.map(({ label, offers }) => (
          <div key={label} className="flex flex-col gap-1.5">
            <dt className="text-caption text-fg-2">{label}</dt>
            {offers.map((offer) => (
              <dd
                key={offer.id}
                className="flex items-center gap-2 text-body-m"
              >
                <ServiceLogo name={offer.name} logo={offer.logo} />
                {offer.name}
              </dd>
            ))}
          </div>
        ))}
      </dl>
      <p className="text-caption text-fg-2">
        {TITLE_PAGE.checked(watch.checkedOn)}
      </p>
    </Section>
  )
}

function CastFace({ name, photo }: CastEntry) {
  const face = 'size-16 rounded-round border border-line bg-sunken'
  return photo ? (
    <img src={photo} alt="" loading="lazy" className={`${face} object-cover`} />
  ) : (
    <span
      aria-hidden="true"
      className={`${face} flex items-center justify-center text-title-s text-fg-2`}
    >
      {name.slice(0, 1)}
    </span>
  )
}

function Cast({ cast }: { cast: readonly CastEntry[] }) {
  return (
    <Carousel>
      <Section
        title={TITLE_PAGE.cast}
        actions={
          <div className="flex gap-1">
            <CarouselPrevious />
            <CarouselNext />
          </div>
        }
      >
        <CarouselContent aria-label={TITLE_PAGE.cast} variant="cast">
          {cast.map((person) => (
            <CarouselItem key={person.id ?? person.name} className="w-22">
              <div className="flex flex-col items-center gap-1 text-center">
                <CastFace {...person} />
                <span className="text-control-s break-words">
                  {person.name}
                </span>
                <span className="text-caption break-words text-fg-2">
                  {person.character}
                </span>
              </div>
            </CarouselItem>
          ))}
        </CarouselContent>
      </Section>
    </Carousel>
  )
}

function Ficha({ rows }: { rows: NonNullable<TitlePage['about']['ficha']> }) {
  return (
    <Section title={TITLE_PAGE.ficha}>
      <dl className="text-body-m">
        {rows.map(({ label, value }) => (
          <div
            key={label}
            className="grid grid-cols-[7.5rem_1fr] items-baseline gap-x-4 border-b border-line py-2.5 last:border-b-0"
          >
            <dt className="text-caption text-fg-2">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </Section>
  )
}

/** Onde assistir, Por que, Elenco and Ficha técnica: the ones it has. */
export function CasaSections({ page }: { page: TitlePage }) {
  const { about, you, watch } = page
  const drawn = {
    watch: <Watch key="watch" watch={watch} />,
    why: <Why key="why" you={you} />,
    cast: <Cast key="cast" cast={about.cast ?? []} />,
    ficha: <Ficha key="ficha" rows={about.ficha ?? []} />,
  }
  return <>{titleShortcuts(page).map((key) => drawn[key])}</>
}
