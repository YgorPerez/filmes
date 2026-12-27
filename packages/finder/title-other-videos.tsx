// "Vídeos" on the phone (#3838), as the site's: a rail of the title's videos
// besides its trailer, each of which opens where the trailer does. The TV has
// none.
import { Linking } from 'react-native'
import { reportFailure } from './failure-report'
import { OTHER_VIDEOS, videoType, type OtherVideo } from './other-videos'
import {
  PreviewCard,
  PreviewSection,
  TextCard,
  useTextCard,
} from './preview-section'
import { toast } from './toast'

export type OtherVideosClient = {
  otherVideos(person: string, film: string): Promise<readonly OtherVideo[]>
}

export const OtherVideos = ({
  client,
  person,
  film,
}: {
  client: OtherVideosClient
  person: string
  film: string
}) => (
  <PreviewSection
    name={`videos ${film}`}
    words={OTHER_VIDEOS}
    read={() => client.otherVideos(person, film)}
    card={useTextCard()}
    television={false}
  >
    {(videos) =>
      videos.map((video) => (
        <PreviewCard
          key={video.link}
          accessibilityLabel={`${video.name}, ${videoType(video)}`}
          onPress={() =>
            void Linking.openURL(video.link).catch((error: unknown) => {
              toast('Não foi possível abrir o vídeo.')
              reportFailure({ operation: 'action', error })
            })
          }
        >
          <TextCard name={video.name} detail={videoType(video)} />
        </PreviewCard>
      ))
    }
  </PreviewSection>
)
