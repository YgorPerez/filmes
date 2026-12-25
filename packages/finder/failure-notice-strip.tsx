import type { Ref } from 'react'
import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { body } from './cinema'
import type { ViewNode } from './native-refs'
import { SETTINGS } from './settings'

/** The Faixa da Política as it is drawn (#2930): on the phone's Início
 * (`FailureNotice`), and at the top of the TV's Você (`YouNotices`, #3425). */
export function FailureNoticeStrip({
  first,
  preferred,
  see,
  close,
}: {
  /** Its first button. */
  first?: Ref<ViewNode>
  /** The TV's page opens on it. */
  preferred?: boolean
  /** To the page of the switch. */
  see: () => void
  close: () => void
}) {
  return (
    <View className="my-2 gap-2 self-stretch rounded-md bg-sunken p-4">
      <Text className={body}>
        A Política de privacidade mudou: quando algo falha, o Finder manda um
        relatório para a gente consertar, com o título e o arquivo que você via.
      </Text>
      <View className="flex-row flex-wrap gap-2">
        <Choice
          ref={first}
          preferred={preferred}
          onPress={() => {
            close()
            see()
          }}
        >
          <Text className={label}>{SETTINGS.reports.see}</Text>
        </Choice>
        <Choice onPress={close}>
          <Text className={label}>{SETTINGS.reports.seen}</Text>
        </Choice>
      </View>
    </View>
  )
}
