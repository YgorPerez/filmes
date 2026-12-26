// The phone's header: the brand, which goes to Início, and her face, which
// opens the menu of the profiles (#3672).
import type { ComponentProps } from 'react'
import { View } from 'react-native'
import { Brand } from './cinema'
import { FaceButton } from './profile-menu-view'

export const PhoneHeader = ({
  onHome,
  ...face
}: {
  onHome: () => void
} & Omit<ComponentProps<typeof FaceButton>, 'television'>) => (
  // The targets bring the air around what they hold.
  <View className="flex-row items-center justify-between px-gutter py-1">
    <Brand onHome={onHome} />
    <FaceButton {...face} television={false} />
  </View>
)
