import { OTHER_VIDEOS, videoType } from '@filmes/finder/other-videos'
import { useState } from 'react'
import { PlayIcon } from './ds/icons'
import { SECTION_IDS } from './film-sections'
import { otherVideosQuery } from './other-videos-query'
import { PreviewCard, PreviewSection, TEXT_CARD } from './preview-section'
import { PlayingVideo } from './trailer-player'

// "Vídeos" (#3838), on the title's page: a rail of its videos besides the trailer. One plays at a time, under the rail,
// by the trailer's own player; nothing of YouTube loads before she taps it.

export function FilmVideos({ film }: { film: string }) {
  const [playing, play] = useState<string | null>(null)
  // Closing one gives the focus back to its card.
  const [closed, setClosed] = useState<string | null>(null)
  return (
    <PreviewSection
      id={SECTION_IDS.videos}
      words={OTHER_VIDEOS}
      query={otherVideosQuery(film)}
      card={TEXT_CARD}
      below={(videos) =>
        videos
          ?.filter(({ link }) => link === playing)
          .map(({ link, name }) => (
            <PlayingVideo
              key={link}
              link={link}
              name={name}
              closeWords={OTHER_VIDEOS.close}
              closeLabel={`${OTHER_VIDEOS.close}: ${name}`}
              close={() => {
                play(null)
                setClosed(link)
              }}
            />
          ))
      }
    >
      {(videos) =>
        videos.map((video) => {
          const { link, name, language } = video
          return (
            <PreviewCard key={link}>
              <button
                type="button"
                aria-expanded={playing === link}
                ref={(card) => {
                  if (closed === link) card?.focus()
                }}
                onClick={() => {
                  setClosed(null)
                  play(link)
                  // The muted trailer over the page stops, as for any other
                  // player there (`film-trailer`).
                  document.dispatchEvent(new Event('play'))
                }}
                className="flex size-full cursor-pointer flex-col justify-between gap-1 rounded-md border border-line bg-raised p-3 text-left hover:bg-sunken focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-ink"
              >
                <span
                  lang={language === 'en' ? 'en' : undefined}
                  className="line-clamp-2 text-title-s break-words"
                >
                  {name}
                </span>
                <span className="flex items-center gap-2 text-caption text-fg-2">
                  <PlayIcon />
                  {videoType(video)}
                </span>
              </button>
            </PreviewCard>
          )
        })
      }
    </PreviewSection>
  )
}
