import type { FilmPage } from '@filmes/engine'
import {
  NO_STILL_WIDTH,
  OTHER_VIDEOS,
  titleVideos,
  type PageVideo,
  videoLabel,
  videosAtOnce,
  videoType,
} from '@filmes/finder/other-videos'
import { VideoStills } from '@filmes/finder/video-stills'
import type { UseQueryOptions } from '@tanstack/react-query'
import { type Ref, use, useState } from 'react'
import { useInSight } from './ds/near-end'
import { PlayIcon } from './ds/icons'
import { SECTION_IDS } from './film-sections'
import { otherVideosQuery } from './other-videos-query'
import { PreviewCard, PreviewSection } from './preview-section'
import { PlayingVideo } from './trailer-player'

// "Vídeos" (#3838, #4520), on the title's page: a rail of its videos by their stills, the trailer first and largest.
// The trailer's card comes with the page, and stays if the list of the others fails. One plays at a time, inside its
// card, by the trailer's own player. YouTube is asked for the stills once the section is
// near the screen, and for the player only when she taps a card.

/** 356px, so that the player in it can be watched, or the whole column where it is narrower. The words under the picture
 * and the player's buttons fit in what is left of the height. */
const CARD = {
  width: 'w-[min(22.25rem,100cqi)]',
  // On the narrowest phones the player's two buttons take a line each.
  height:
    'h-[calc(min(22.25rem,100cqi)*9/16+4.75rem)] @max-[19rem]:h-[calc(100cqi*9/16+6rem)]',
}
/** As tall as the others: what its picture takes more, its one line of name gives. */
const TRAILER_WIDTH = 'w-[min(25rem,100cqi)]'

export function FilmVideos({
  page: { id, title, trailer, otherVideos },
}: {
  page: Pick<FilmPage, 'id' | 'title' | 'trailer' | 'otherVideos'>
}) {
  const [playing, play] = useState<string | null>(null)
  // Closing one gives the focus back to its card.
  const [closed, setClosed] = useState<string | null>(null)
  // A list she read before is there from the start, and its stills still wait.
  const [near, setNear] = useState(false)
  const first = useInSight(near ? undefined : () => setNear(true), '600px')
  const query: UseQueryOptions<
    readonly PageVideo[],
    Error,
    readonly PageVideo[],
    string[]
  > = {
    ...otherVideosQuery(id),
    ...(!otherVideos && { initialData: [] }),
    select: (list) => titleVideos({ title, trailer, others: list }),
  }
  return (
    <PreviewSection
      id={SECTION_IDS.videos}
      {...videosAtOnce({ title, trailer })}
      query={query}
      card={CARD}
    >
      {(videos) =>
        videos.map((video, at) => {
          const { link, leads } = video
          return (
            <PreviewCard key={link} {...(leads && { width: TRAILER_WIDTH })}>
              <div ref={at === 0 ? first : undefined} className="size-full">
                {playing === link ? (
                  <PlayingVideo
                    link={link}
                    name={videoLabel(video)}
                    closeWords={OTHER_VIDEOS.close}
                    closeLabel={`${OTHER_VIDEOS.close}: ${videoLabel(video)}`}
                    close={() => {
                      play(null)
                      setClosed(link)
                    }}
                  />
                ) : (
                  <VideoCard
                    video={video}
                    near={near}
                    ref={(card) => {
                      if (closed === link) card?.focus()
                    }}
                    play={() => {
                      setClosed(null)
                      play(link)
                      // The muted trailer over the page stops, as for any other
                      // player there (`film-trailer`).
                      document.dispatchEvent(new Event('play'))
                    }}
                  />
                )}
              </div>
            </PreviewCard>
          )
        })
      }
    </PreviewSection>
  )
}

function VideoCard({
  video,
  near,
  play,
  ref,
}: {
  video: PageVideo
  near: boolean
  play: () => void
  ref: Ref<HTMLButtonElement>
}) {
  const { name, language, leads } = video
  return (
    <button
      type="button"
      ref={ref}
      onClick={play}
      className="group/video flex size-full cursor-pointer flex-col rounded-md text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
    >
      <span className="relative flex aspect-video w-full shrink-0 items-center justify-center overflow-hidden rounded-md border border-line bg-sunken group-hover/video:border-line-strong">
        {near && <Still link={video.link} />}
        <span className="relative flex size-14 items-center justify-center rounded-full bg-canvas text-fg transition-colors duration-(--duration-state) group-hover/video:bg-raised">
          <PlayIcon />
        </span>
      </span>
      <span
        lang={language === 'en' ? 'en' : undefined}
        className={`mt-2 ${leads ? 'line-clamp-1' : 'line-clamp-2'} text-title-s break-words`}
      >
        {name}
      </span>{' '}
      <span className="mt-0.5 text-caption text-fg-2">{videoType(video)}</span>
    </button>
  )
}

/** The card's words say what it is. One that fails leaves them and the play
 * mark. */
function Still({ link }: { link: string }) {
  const src = use(VideoStills)(link)
  const [failed, setFailed] = useState(false)
  if (!src || failed) return null
  return (
    <img
      src={src}
      alt=""
      width={480}
      height={360}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      // YouTube does not say it has no picture: the card draws without it, and
      // nothing is lost that a report would help with.
      onError={() => setFailed(true)}
      onLoad={({ currentTarget }) => {
        if (currentTarget.naturalWidth === NO_STILL_WIDTH) setFailed(true)
      }}
      className="absolute inset-0 size-full object-cover"
    />
  )
}
