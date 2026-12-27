// "Vídeos" on the phone (#3838), as the site's: closed, each of the title's
// videos besides its trailer, which opens where the trailer does. The TV has
// none.
import { useCallback } from 'react'
import { Linking } from 'react-native'
import { reportFailure } from './failure-report'
import { OTHER_VIDEOS, videoType, type OtherVideo } from './other-videos'
import { ListRow, RowGroup } from './page-parts'
import { FoldRead } from './title-fold-read'
import { toast } from './toast'

export type OtherVideosClient = {
  otherVideos(person: string, film: string): Promise<readonly OtherVideo[]>
}

export function OtherVideos({
  client,
  person,
  film,
  open,
  turn,
}: {
  client: OtherVideosClient
  person: string
  film: string
  open: boolean
  /** Opens it, or closes it. */
  turn: () => void
}) {
  const read = useCallback(
    () => client.otherVideos(person, film),
    [client, person, film],
  )
  return (
    <FoldRead
      title={OTHER_VIDEOS.title}
      failed={OTHER_VIDEOS.failed}
      open={open}
      turn={turn}
      read={read}
    >
      {(videos) => (
        <RowGroup>
          {videos.map((video) => (
            <ListRow
              key={video.link}
              title={video.name}
              detail={videoType(video)}
              onPress={() =>
                void Linking.openURL(video.link).catch((error: unknown) => {
                  toast('Não foi possível abrir o vídeo.')
                  reportFailure({ operation: 'action', error })
                })
              }
            />
          ))}
        </RowGroup>
      )}
    </FoldRead>
  )
}
