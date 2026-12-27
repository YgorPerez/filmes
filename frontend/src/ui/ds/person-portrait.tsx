import {
  portraitPhoto,
  portraitSrcSet,
  PORTRAIT_RATIO,
} from '@filmes/finder/portrait'
import { initialsOf } from '@filmes/finder/words'
import type { ReactNode } from 'react'
import { AppLink } from './button'
import { useBrokenImage } from './use-broken-image'

// Someone's portrait (#4525): a large photo over her name and what she did, as wide as the slot it is put in, or her
// initials where the photo does not come. The photo and the name are one link to her page, when she has one. The app's is
// `packages/finder/person-portrait.tsx`.

type Person = {
  name: string
  /** Under the name: her roles. */
  detail: ReactNode
  /** Her page. */
  href?: string
}

export function PersonPortrait({
  name,
  detail,
  photo,
  href,
  sizes = '112px',
}: Person & {
  photo?: string
  /** The slot's width, as the `sizes` attribute. */
  sizes?: string
}) {
  return (
    <PersonWords name={name} detail={detail} href={href}>
      <Photo
        // Another photo is another try.
        key={photo}
        name={name}
        photo={photo}
        sizes={sizes}
      />
    </PersonWords>
  )
}

function Photo({
  name,
  photo,
  sizes,
}: {
  name: string
  photo: string | undefined
  sizes: string
}) {
  const { broken, image, onError } = useBrokenImage()
  return (
    <span
      style={{ aspectRatio: PORTRAIT_RATIO }}
      className="mb-1.5 flex w-full items-center justify-center overflow-hidden rounded-md border border-line bg-sunken"
    >
      {photo && !broken ? (
        <img
          ref={image}
          src={portraitPhoto(photo, 0)}
          srcSet={portraitSrcSet(photo)}
          sizes={sizes}
          alt=""
          width={185}
          height={231}
          loading="lazy"
          decoding="async"
          onError={onError}
          className="size-full object-cover"
        />
      ) : (
        <span aria-hidden="true" className="text-title-m text-fg-2">
          {/* Out of the link's underline, which is the name's. */}
          <span className="inline-block">{initialsOf(name)}</span>
        </span>
      )}
    </span>
  )
}

/** Someone with no photo, in a compact list: her name and what she did. */
export function PersonWords({
  name,
  detail,
  href,
  children,
}: Person & {
  /** Over the name, in the same link. */
  children?: ReactNode
}) {
  const words = (
    <span className="text-control-s leading-tight break-words">{name}</span>
  )
  return (
    <div className="flex min-w-0 flex-col font-ui">
      {href ? (
        <AppLink
          href={href}
          className="tap-target flex flex-col rounded-md text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
        >
          {children}
          {words}
        </AppLink>
      ) : (
        <>
          {children}
          {words}
        </>
      )}
      <span className="text-caption break-words text-fg-2">{detail}</span>
    </div>
  )
}
