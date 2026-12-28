import { Text, View } from 'react-native'
import { Choice, label } from './access'
import { SectionTitle } from './page-parts'
import { PREVIEW } from './preview-words'

/** The top of a sheet over a title's page: what it is, and "Fechar", where the
 * TV's remote starts. */
export const SheetHeader = ({
  title,
  close,
  television,
}: {
  title: string
  close: () => void
  television: boolean
}) => (
  <View className="flex-row items-center justify-between gap-4 px-5 pt-4 pb-2">
    <View className="shrink">
      <SectionTitle>{title}</SectionTitle>
    </View>
    <Choice quiet preferred={television} onPress={close}>
      <Text className={label}>{PREVIEW.close}</Text>
    </Choice>
  </View>
)
