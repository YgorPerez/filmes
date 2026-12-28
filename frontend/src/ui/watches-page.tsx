import { titleLine } from '@filmes/finder/title-card'
import type { PublicCommentJson } from '@filmes/engine'
import { FEED_ITEM } from '@filmes/finder/feed-words'
import type { ReactNode } from 'react'
import { historyWatchPath } from '#/content/history-paths'
import { type ReactionAnswer } from '#/content/reaction-search'
import type {
  BlockWatchCard,
  ReactionsData,
  WatchesPage,
} from '#/platform/lists'
import { shortDate } from './dates'
import { AppLink } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Notice } from './ds/notice'
import { blockWhen, PROFILE, REACTIONS } from './social-labels'
import { Reactions } from './profile'
import { Company, SocialPage, WatchTile } from './feed'

// `/u/<handle>/historico/<id>` for many watches: a block of the Feed (#2960), what one Pessoa saw close together, or one
// import day of her Histórico, `<kind>.<day>` (#1747, map #1740), whose links from before still open. Each film is its
// poster, with her Nota and a link to its own page; then the Curtidas and comments of the whole. The older films are the
// next page, `?antes=`. With her Histórico off the Perfil, it shows to her alone, with nothing to heart or comment; an
// Oculto one, to her and the admins with the notice.

export function WatchesScreen({
  author,
  block,
  reactions,
  answer,
  editing,
  moderation,
  notice,
}: Pick<WatchesPage, 'author' | 'block'> & {
  /** Null for private ones, which take none. */
  reactions: ReactionsData | null
  answer?: ReactionAnswer
  editing?: string
  moderation?: (comment: PublicCommentJson) => ReactNode
  /** What the last Moderação form said. */
  notice?: ReactNode
}) {
  const here = historyWatchPath(author.handle, block.id)
  const t = PROFILE.watches
  return (
    <SocialPage
      title={FEED_ITEM.watchedMany(author.name, block.films)}
      lead={<span className="tabular-nums">{blockWhen(block)}</span>}
      back={{
        href: `/u/${encodeURIComponent(author.handle)}#historico`,
        label: `${PROFILE.entry.of} ${author.name}`,
      }}
    >
      {block.hidden && (
        <Notice tone="alert">
          {REACTIONS.hidden(shortDate(block.hidden.on), block.hidden.reason)}
        </Notice>
      )}
      {block.visibility === 'private' && <Notice>{t.private}</Notice>}
      <ul
        aria-label={t.films}
        className="grid grid-cols-3 gap-x-3 gap-y-5 min-[600px]:grid-cols-5"
      >
        {block.watches.map((watch) => (
          <li key={watch.id} className="flex min-w-0 flex-col gap-1">
            <WatchTile
              handle={author.handle}
              watch={watch}
              sizes="(min-width: 600px) 128px, 30vw"
            />
            <About watch={watch} />
          </li>
        ))}
      </ul>
      {block.next !== null && (
        <AppLink
          href={`${here}?antes=${encodeURIComponent(block.next)}`}
          className={buttonClass({
            variant: 'secondary',
            className: 'self-center',
          })}
        >
          {t.more}
        </AppLink>
      )}
      {reactions && (
        <Reactions
          data={reactions}
          back={here}
          answer={answer}
          editing={editing}
          moderation={moderation}
          notice={notice}
        />
      )}
    </SocialPage>
  )
}

/** Under the poster: the film, its year, a Resenha to read on its page and who watched with her. */
function About({ watch }: { watch: BlockWatchCard }) {
  return (
    <>
      <p aria-hidden="true" className="line-clamp-2 text-body-m text-fg">
        {titleLine(watch)}
      </p>
      {(watch.year !== null || watch.text !== null) && (
        <p className="text-caption text-fg-2 tabular-nums">
          {[watch.year, watch.text !== null && PROFILE.watches.wrote]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      {watch.with && <Company company={watch.with} />}
    </>
  )
}
