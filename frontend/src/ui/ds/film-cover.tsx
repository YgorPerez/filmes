import { useBrokenImage } from './use-broken-image'
import { useState, type MouseEvent, type ReactNode, type Ref } from 'react'
import { coverWordStyle } from './nota'
import { TmdbImage, type ImageLoad } from './tmdb-image'
import { AppLink } from './button'
import { cx } from './cx'

// A film's cover in the Sala de cinema (#1035): the 2:3 poster on the sunken tone, as `ds/poster.tsx` draws it, with
// no black case around it. Without a poster, the title sits at the top, condensed, the way a cinema's board writes a
// title it has no art for, in a size and margin that shrink with the cover (`cover-title`), so a long word wraps
// whole and never runs off the edge (#1105), down to a narrow row's cover, never a lone initial (#1225). The cover is
// a size container: the width comes from `className` or the parent, never from the title.

export function BlankCover({
  cover,
  small = false,
  className = '',
}: {
  /** The poster or, without one, the title on `sunken`. */
  cover: ReactNode
  /** A narrow cover (80px, the queue's): the title in label size, with
   * less margin, so it still fits on the cover (#274). */
  small?: boolean
  className?: string
}) {
  return (
    <div
      className={`@container relative flex shrink-0 flex-col self-start ${className}`}
    >
      <div
        lang="pt-BR"
        className={`relative flex aspect-[2/3] min-h-min flex-col justify-start overflow-hidden rounded-md bg-sunken font-ui text-fg font-stretch-condensed ${small ? 'p-1 text-overline' : 'cover-title'}`}
      >
        {cover}
      </div>
    </div>
  )
}

/** The poster on the cover, or the title when there is none or it fails
 * to load (#274): a TMDB 404 shows the title cover DESIGN.md asks for,
 * never the broken-image glyph. An image that failed before the page
 * hydrated is caught when it mounts. */
export function PosterCover({
  src,
  title,
  alt,
  fallback,
  sizes,
  load = 'eager',
}: {
  src: string | null
  title: string
  alt: string
  /** What a small case shows instead of the title. */
  fallback?: ReactNode
  /** The case's width on the page, for the poster's `srcset`. */
  sizes: string
  load?: ImageLoad
}) {
  const [failed, setFailed] = useState<string | null>(null)
  const spine = fallback ?? (
    <span
      aria-hidden="true"
      className="cover-fit line-clamp-3"
      style={coverWordStyle(title)}
    >
      {title}
    </span>
  )
  if (src === null || failed === src) return spine
  // The title under the poster: while it loads, or broken before the
  // error is heard, the cover says the title, never a blank (#968).
  return (
    <>
      {spine}
      <TmdbImage
        src={src}
        kind="poster"
        sizes={sizes}
        load={load}
        alt={alt}
        onError={() => setFailed(src)}
        ref={(img) => {
          if (img?.complete && img.naturalWidth === 0) setFailed(src)
        }}
        className="absolute inset-0 size-full object-cover"
      />
    </>
  )
}

/** A film's cover: the poster or, without one (or when it fails to load),
 * the title on the cover (the Cartaz's rule), at any width: the type
 * shrinks with the cover (`cover-title`), so a narrow one reads as a
 * title, never as a lone letter (#1225). The poster is decorative: the title
 * is always written beside it. `sizes` is the cover's width on the page,
 * for the poster's `srcset`. */
export function FilmCover({
  poster,
  title,
  sizes,
  load = 'lazy',
  small = false,
  className,
}: {
  poster: string | null
  title: string
  sizes: string
  load?: ImageLoad
  small?: boolean
  /** The cover's width; a `small` one without it is 40px, so a row of
   * tapes keeps one height whatever the title (#1105). */
  className?: string
}) {
  const { broken, image, onError } = useBrokenImage()
  return (
    <BlankCover
      className={className ?? (small ? 'w-10' : '')}
      cover={
        poster && !broken ? (
          <TmdbImage
            ref={image}
            src={poster}
            kind="poster"
            sizes={sizes}
            load={load}
            alt=""
            onError={onError}
            className="absolute inset-0 size-full object-cover"
          />
        ) : (
          <span
            aria-hidden="true"
            className="cover-fit shrink-0 wrap-anywhere"
            style={coverWordStyle(title)}
          >
            {title}
          </span>
        )
      }
    />
  )
}

// A film's name, the same on every screen (#471): the title the engine chose (the Brazilian one first, #470) and,
// under it in smaller type, the original when the engine gives one. The original stays out of the heading, so a
// screen reader names the film once, by the title she reads. The engine already drops an original equal to the title;
// no screen picks a title of its own.

type TitleTag = 'h1' | 'h2' | 'h3' | 'p' | 'span'

/** `lang` for the original: only a language the engine gave that is not
 * Portuguese, which the page already is. */
function langOf(language: string | null | undefined): string | undefined {
  if (!language || /^pt\b/i.test(language)) return undefined
  return language
}

type FilmTitleProps = {
  title: string
  /** The original title, null when it is the same as `title`. */
  original?: string | null
  year?: number | null
  /** The original's language, when the engine knows it. */
  originalLanguage?: string | null
  as?: TitleTag
  /** The film's page: the title becomes its link. */
  href?: string
  /** The link opens in a new tab (a page outside the site). */
  newTab?: boolean
  /** A tap on the link, which may open the film over the page instead. */
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void
  id?: string
  titleRef?: Ref<HTMLHeadingElement>
  tabIndex?: number
  /** Inside the title, before it: the position for a screen reader. */
  before?: ReactNode
  className?: string
  linkClassName?: string
  titleClassName?: string
  originalClassName?: string
}

/** The title and, below, the original. `className` goes on the block,
 * `titleClassName` on the title and `originalClassName` on the original,
 * merged over their defaults. */
export function FilmTitle({
  title,
  original,
  year,
  originalLanguage,
  as: Tag = 'span',
  href,
  newTab = false,
  onClick,
  id,
  titleRef,
  tabIndex,
  before,
  className,
  linkClassName,
  titleClassName,
  originalClassName,
}: FilmTitleProps) {
  const name = year ? `${title} (${year})` : title
  // A span inside a button or a row's span; a div around a heading.
  const Block = Tag === 'span' ? 'span' : 'div'
  return (
    <Block className={cx('flex min-w-0 flex-col gap-y-0.5', className)}>
      <Tag
        id={id}
        ref={titleRef}
        tabIndex={tabIndex}
        className={titleClassName}
      >
        {before}
        {href ? (
          <AppLink
            href={href}
            onClick={onClick}
            className={cx('underline', linkClassName)}
            {...(newTab && { target: '_blank', rel: 'noreferrer' })}
          >
            {name}
          </AppLink>
        ) : (
          name
        )}
      </Tag>
      {original && (
        <span
          lang={langOf(originalLanguage)}
          className={cx('text-caption text-fg-2', originalClassName)}
        >
          {original}
        </span>
      )}
    </Block>
  )
}

/** A second line where the main title is already part of a heading or button. */
export function SecondName({ film }: { film: { secondTitle?: string } }) {
  return film.secondTitle ? (
    <span className="block text-caption font-normal text-fg-2 wrap-anywhere">
      {film.secondTitle}
    </span>
  ) : null
}
