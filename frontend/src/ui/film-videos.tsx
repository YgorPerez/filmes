import {
  OTHER_VIDEOS,
  videoType,
  type OtherVideo,
} from '@filmes/finder/other-videos'
import { useState } from 'react'
import { PlayIcon } from './ds/icons'
import { FoldRead } from './film-fold-read'
import { otherVideosQuery } from './other-videos-query'
import { PlayingVideo } from './trailer-player'

// "Vídeos" (#3838), closed on the title's page: its videos besides the trailer, whose list loads when it opens. One
// plays at a time, in its place, by the trailer's own player; nothing of YouTube loads before she taps it.

export function FilmVideos({ film }: { film: string }) {
  return (
    <FoldRead
      title={OTHER_VIDEOS.title}
      failed={OTHER_VIDEOS.failed}
      query={otherVideosQuery(film)}
    >
      {(videos) => <Videos videos={videos} />}
    </FoldRead>
  )
}

function Videos({ videos }: { videos: readonly OtherVideo[] }) {
  const [playing, play] = useState<string | null>(null)
  // Closing one gives the focus back to its row.
  const [closed, setClosed] = useState<string | null>(null)
  return (
    <ul>
      {videos.map((video) => {
        const { link, name, language } = video
        return (
          <li key={link} className="border-b border-line last:border-b-0">
            {playing === link ? (
              <div className="py-2">
                <PlayingVideo
                  link={link}
                  name={name}
                  closeWords={OTHER_VIDEOS.close}
                  closeLabel={`${OTHER_VIDEOS.close}: ${name}`}
                  close={() => {
                    play(null)
                    setClosed(link)
                  }}
                />
              </div>
            ) : (
              <button
                type="button"
                ref={(row) => {
                  if (closed === link) row?.focus()
                }}
                onClick={() => {
                  setClosed(null)
                  play(link)
                  // The muted trailer over the page stops, as for any other
                  // player there (`film-trailer`).
                  document.dispatchEvent(new Event('play'))
                }}
                className="flex min-h-control w-full cursor-pointer items-center gap-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
              >
                <PlayIcon />
                <span className="flex min-w-0 flex-col">
                  <span
                    lang={language === 'en' ? 'en' : undefined}
                    className="text-body-m break-words"
                  >
                    {name}
                  </span>
                  <span className="text-caption text-fg-2">
                    {videoType(video)}
                  </span>
                </span>
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}
