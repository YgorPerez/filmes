import type { CastMember } from '@filmes/engine'
import { initialsOf, personHref } from './ficha-words'
import {
  CarouselItem,
  Carousel,
  CarouselPrevious,
  CarouselNext,
  CarouselContent,
} from './shadcn/carousel'
import { AppLink } from './ds/button'
import { useId } from 'react'
import { SECTION_IDS, SECTION_SCROLL } from './film-sections'
import { FILM_DETAILS } from './ficha-words'

function PageFace({ member }: { member: CastMember }) {
  const ring = 'size-16 shrink-0 rounded-full border border-line bg-sunken'
  return member.photo ? (
    <img
      src={member.photo}
      alt=""
      width={64}
      height={64}
      decoding="async"
      loading="lazy"
      className={`${ring} object-cover`}
    />
  ) : (
    <span
      aria-hidden="true"
      className={`${ring} inline-flex items-center justify-center text-title-s text-fg-2`}
    >
      {initialsOf(member.name)}
    </span>
  )
}

function PageCastItem({ member }: { member: CastMember }) {
  const body = (
    <>
      <PageFace member={member} />
      <span className="text-control-s break-words text-fg">{member.name}</span>
    </>
  )
  return (
    <CarouselItem className="w-22">
      <div className="flex flex-col items-center gap-1 text-center">
        {member.id ? (
          <AppLink
            href={personHref(member.id)}
            className="flex flex-col items-center gap-1.5 rounded-md hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          >
            {body}
          </AppLink>
        ) : (
          body
        )}
        {member.character && (
          <span className="text-caption break-words text-fg-2">
            {member.character}
          </span>
        )}
      </div>
    </CarouselItem>
  )
}

export function PageCast({ cast }: { cast: ReadonlyArray<CastMember> }) {
  const heading = useId()
  if (cast.length === 0) return null
  return (
    <Carousel>
      <div
        id={SECTION_IDS.cast}
        className={`flex flex-col gap-2 ${SECTION_SCROLL}`}
      >
        <div className="flex items-center justify-between gap-3">
          <h3 id={heading} className="text-title-s">
            {FILM_DETAILS.cast}
          </h3>
          <div className="flex gap-1">
            <CarouselPrevious />
            <CarouselNext />
          </div>
        </div>
        <CarouselContent aria-labelledby={heading} variant="cast">
          {cast.map((member) => (
            <PageCastItem key={member.id || member.name} member={member} />
          ))}
        </CarouselContent>
      </div>
    </Carousel>
  )
}
