// React Native Reusables' Toggle (#2748), added by `pnpm --filter
// @filmes/finder ui:add toggle`: an on/off choice (a switch to the reader)
// drawn as the site's buttons (choice-look.ts). On keeps the look; its
// words say it (✓), as `Choice`'s `checked` did. `chip` is the round one.
import { Root as ToggleRoot } from '@rn-primitives/toggle'
import { View } from 'react-native'
import { cn } from '@/cn'
import { choiceLook } from '../choice-look'
import { TextClassContext } from './text'

function Toggle({
  className,
  size = 'default',
  children,
  ...props
}: React.ComponentProps<typeof ToggleRoot> & {
  size?: 'default' | 'chip'
  children?: React.ReactNode
}) {
  const look = choiceLook({
    compact: size === 'chip',
    quiet: false,
    card: false,
    primary: false,
  })
  return (
    <TextClassContext.Provider value={look.label}>
      <ToggleRoot
        focusable
        className={cn(props.disabled && 'opacity-50', look.box, className)}
        {...props}
      >
        {look.face && <View className={look.face} />}
        {children}
      </ToggleRoot>
    </TextClassContext.Provider>
  )
}

export { Toggle }
