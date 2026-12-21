import { Text } from 'react-native'
import type { ReactNode } from 'react'
import { body } from './cinema'
import { PairedDownload, type DownloadPreview } from './paired-download'
export function phoneDestination(
  household: string,
  person: string,
  button: (label: string, action: () => void) => ReactNode,
  network: (
    action: string,
    data: Record<string, unknown>,
  ) => Promise<DownloadPreview>,
) {
  return function sendToPhone(id: string, season?: number, episodeId?: string) {
    return (
      <PairedDownload
        key={JSON.stringify([household, person, id, season, episodeId])}
        button={button}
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
