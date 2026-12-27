// "Vídeos" on the phone (#3838, #4520) and the TV (#4521), as the site's: a rail
// of the title's videos by their stills, the trailer first and largest. Each
// opens in YouTube on the phone, and over the whole TV in a player of ours. The
// trailer comes with the page; the other videos, and all the stills, are asked
// for once the section is near.
import { use, useState } from 'react'
import { Linking, Text, useWindowDimensions, View } from 'react-native'
import { reportFailure } from './failure-report'
import { Image } from './image'
import {
  NO_STILL_WIDTH,
  titleVideos,
  videoLabel,
  videosAtOnce,
  videoType,
  type OtherVideo,
  type PageVideo,
} from './other-videos'
import { useColors } from './palette'
import { PlayGlyph } from './play-action'
import { PreviewCard, PreviewSection } from './preview-section'
import { toast } from './toast'
import { TvVideoPlayer } from './tv-video-player'
import { VideoStills } from './video-stills'

export type OtherVideosClient = {
  otherVideos(person: string, film: string): Promise<readonly OtherVideo[]>
}

export function TitleVideos({
  client,
  person,
  film,
  title,
  about: { trailer, otherVideos },
  television,
}: {
  client: OtherVideosClient
  person: string
  film: string
  title: string
  about: { readonly trailer?: string; readonly otherVideos?: true }
  television: boolean
}) {
  const { trailerWidth, ...card } = useVideoCard()
  const [playing, play] = useState<PageVideo>()
  const { known, words } = videosAtOnce({ title, trailer })
  return (
    <>
      <PreviewSection
        name={`videos ${film}`}
        words={words}
        known={known}
        read={
          otherVideos
            ? async () =>
                titleVideos({
                  title,
                  trailer,
                  others: await client.otherVideos(person, film),
                })
            : known
        }
        card={card}
        television={television}
      >
        {(videos) =>
          videos.map((video) => (
            <PreviewCard
              key={video.link}
              {...(video.leads && { width: trailerWidth })}
              accessibilityLabel={videoLabel(video)}
              onPress={() => (television ? play(video) : openInYouTube(video))}
            >
              <VideoCard video={video} />
            </PreviewCard>
          ))
        }
      </PreviewSection>
      {playing && (
        <TvVideoPlayer
          video={playing}
          film={film}
          close={() => play(undefined)}
        />
      )}
    </>
  )
}

const openInYouTube = ({ link }: PageVideo) =>
  void Linking.openURL(link).catch((error: unknown) => {
    toast('Não foi possível abrir o vídeo.')
    reportFailure({ operation: 'action', error })
  })

/** The focus ring's room around a card. */
const RING = 6
/** Between the picture and the words, and between the name and the type. */
const GAPS = 10
/** A line of the name and the one of the type (`text-title-s`,
 * `text-caption`). */
const NAME = 20
const TYPE = 16

const pictureHeight = (width: number) => ((width - RING) * 9) / 16

/** The cards' size at her font size: the trailer is wider and has one line of
 * name, the others two, and all are as tall as the tallest of them. */
export function useVideoCard() {
  const { width: screen, fontScale } = useWindowDimensions()
  const trailerWidth = Math.min(326, screen - 2 * 16 + RING)
  const width = Math.min(266, trailerWidth - 30)
  const tall = (wide: number, lines: number) =>
    pictureHeight(wide) + RING + GAPS + (lines * NAME + TYPE) * fontScale
  return {
    width,
    trailerWidth,
    height: Math.ceil(Math.max(tall(trailerWidth, 1), tall(width, 2))),
  }
}

export function VideoCard({ video }: { video: PageVideo }) {
  const { fg } = useColors()
  return (
    <View className="grow">
      <View className="aspect-video w-full items-center justify-center overflow-hidden rounded-md border border-line bg-sunken">
        <Still link={video.link} />
        <View className="size-14 items-center justify-center rounded-full bg-canvas">
          <PlayGlyph color={fg} />
        </View>
      </View>
      <Text
        numberOfLines={video.leads ? 1 : 2}
        className="mt-2 text-title-s text-fg"
      >
        {video.name}
      </Text>
      <Text numberOfLines={1} className="mt-0.5 text-caption text-fg-2">
        {videoType(video)}
      </Text>
    </View>
  )
}

/** The card's words say what it is. One that fails leaves them and the play
 * mark. */
function Still({ link }: { link: string }) {
  const uri = use(VideoStills)(link)
  const [failed, setFailed] = useState(false)
  if (!uri || failed) return null
  return (
    <Image
      source={{ uri }}
      accessible={false}
      // YouTube does not say it has no picture: the card draws without it, and
      // nothing is lost that a report would help with.
      onError={() => setFailed(true)}
      onLoad={({ nativeEvent }) => {
        if (nativeEvent.source?.width === NO_STILL_WIDTH) setFailed(true)
      }}
      className="absolute inset-0"
    />
  )
}
