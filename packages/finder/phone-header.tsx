// The phone's header: the brand, which goes to Início.
import { View } from 'react-native'
import { Brand } from './cinema'

export const PhoneHeader = ({ onHome }: { onHome: () => void }) => (
  // The brand's own target brings the air around it.
  <View className="px-gutter py-1">
    <Brand onHome={onHome} />
  </View>
)
