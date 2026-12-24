import type { CastMember } from '@filmes/engine'
import { initialsOf } from '@filmes/finder/words'
import { personHref } from './ficha-words'
import { AppLink } from './ds/button'

// Elenco, a tab of a title's page (#2975): every face at once, in as many columns as fit, never a row to drag.

function PageFace({ member }: { member: CastMember }) {
  const ring = 'size-20 shrink-0 rounded-full border border-line bg-sunken'
  return member.photo ? (
    <img
      src={member.photo}
      alt=""
      width={80}
      height={80}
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
    <li className="flex min-w-0 flex-col items-center gap-1 text-center">
      {member.id ? (
        <AppLink
          href={personHref(member.id)}
          className="flex max-w-full flex-col items-center gap-1.5 rounded-md text-fg no-underline hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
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
    </li>
  )
}

export function PageCast({ cast }: { cast: ReadonlyArray<CastMember> }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))] gap-x-group gap-y-6">
      {cast.map((member) => (
        <PageCastItem key={member.id || member.name} member={member} />
      ))}
    </ul>
  )
}
