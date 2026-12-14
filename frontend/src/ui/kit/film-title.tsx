import { AppLink } from '#/ui/app-link'
// A film's name, the same on every screen (#471): the title the engine chose
// (the Brazilian one first, #470) and, under it in smaller type, the
// original when the engine gives one. The original stays out of the
// heading, so a screen reader names the film once, by the title she reads.
// The engine already drops an original equal to the title; no screen picks
// a title of its own.
import type { MouseEvent, ReactNode, Ref } from 'react'
import { mergeClasses } from './class-merge'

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
  titleClassName,
  originalClassName,
}: FilmTitleProps) {
  const name = year ? `${title} (${year})` : title
  // A span inside a button or a row's span; a div around a heading.
  const Block = Tag === 'span' ? 'span' : 'div'
  return (
    <Block
      className={mergeClasses('flex min-w-0 flex-col gap-y-0.5', className)}
    >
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
            className="underline"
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
          className={mergeClasses(
            'font-body text-meta text-ink-2',
            originalClassName,
          )}
        >
          {original}
        </span>
      )}
    </Block>
  )
}
