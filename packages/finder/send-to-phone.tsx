import { Text } from 'react-native'
import type { ReactNode } from 'react'
import { body } from './cinema'
import { PairedDownload, type DownloadPreview } from './paired-download'
export function phoneDestination(
  household: string,
  person: string,
  button: (label: string, action: () => void, landing: boolean) => ReactNode,
  network: (
    action: string,
    data: Record<string, unknown>,
  ) => Promise<DownloadPreview>,
  /** The room it takes on the page: more once it `open`s. */
  frame?: (content: ReactNode, open: boolean) => ReactNode,
) {
  return function sendToPhone(id: string, season?: number, episodeId?: string) {
    return (
      <PairedDownload
        key={JSON.stringify([household, person, id, season, episodeId])}
        button={button}
        frame={frame}
        // The TV's remote stays on the button it pressed while the Casa answers.
        waiting={(text) => button(text, () => undefined, true)}
        message={(text) => <Text className={body}>{text}</Text>}
        request={(data) =>
          network('baixar', {
            ...data,
            household,
            person,
            film: id,
            season,
            episodeId,
          })
        }
      />
    )
  }
}
