import { View } from 'react-native'
import { framed, phone, tv } from './story-rooms'
import { SuppliedChoice } from './supplied-choice'

// The phone's field and button words on React Native Reusables (#2748): the
// Input of Usar arquivo ou link próprio (#2581), its Choices' words through
// the Button's text context.

export default { title: 'Screens/Field', decorators: [framed] }

function Field() {
  return (
    <View className="p-4">
      <SuppliedChoice />
    </View>
  )
}

/** The choice opened, as a person opens it, so the field shows. */
async function open({
  canvas,
  userEvent,
}: {
  canvas: { getByText: (text: string) => HTMLElement }
  userEvent: { click: (element: HTMLElement) => Promise<void> }
}) {
  await userEvent.click(canvas.getByText('Usar arquivo ou link próprio'))
  if (!document.body.querySelector('[aria-label="Link HTTPS do vídeo"]'))
    throw new Error('The field did not open')
}

export const Phone = { ...phone, render: () => <Field />, play: open }

export const TV = { ...tv, render: () => <Field />, play: open }
