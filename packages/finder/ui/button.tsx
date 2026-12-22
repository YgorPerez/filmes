// React Native Reusables' Button (#2748), added by `pnpm --filter
// @filmes/finder ui:add button`, drawn as the site's buttons: the variants
// are choice-look.ts's (primary, secondary, quiet, danger, under The One
// Velvet Rule), which follow `frontend/src/ui/ds/button-class.ts`. The box
// keeps a transparent 3px border that only focus paints (the TV's ring), and
// the variant's own fill or outline is a face drawn inside it. `Choice`
// (access.tsx) is this Button with the props the screens already pass.
import * as React from 'react'
import { Platform, Pressable, View } from 'react-native'
import { cn } from '@/cn'
import { useLanding } from '../use-landing'
import { choiceLook, type ChoiceVariant } from '../choice-look'
import { focusOn } from '../question'
import { startsFocus } from '../tv-focus'
import { TextClassContext } from './text'

type ButtonProps = Omit<React.ComponentProps<typeof Pressable>, 'children'> & {
  children?: React.ReactNode
  variant?: ChoiceVariant
  /** A round chip, a filter's chip (`seat`), a card that is a choice (a
   * poster), a list's row, or a field the TV's remote opens. */
  size?: 'default' | 'chip' | 'seat' | 'card' | 'row' | 'field'
  selected?: boolean
  excluded?: boolean
  className?: string
}

/** The classes of a Button: its box, the face inside the focus ring, and
 * the words a `Text` inside it takes. */
function buttonVariants({
  variant = 'secondary',
  size = 'default',
  selected,
  excluded,
  disabled,
}: Pick<
  ButtonProps,
  'variant' | 'size' | 'selected' | 'excluded' | 'disabled'
>) {
  return choiceLook({
    compact: size === 'chip',
    card: size === 'card',
    quiet: variant === 'quiet',
    primary: variant === 'primary',
    danger: variant === 'danger',
    selected,
    excluded,
    disabled: !!disabled,
    shape:
      size === 'row' || size === 'field' || size === 'seat' ? size : undefined,
  })
}

function Button({
  className,
  variant,
  size,
  selected,
  excluded,
  children,
  hasTVPreferredFocus,
  onFocus,
  ref,
  ...props
}: ButtonProps) {
  const [node, land] = useLanding(!!hasTVPreferredFocus, ref)
  const look = buttonVariants({
    variant,
    size,
    selected,
    excluded,
    disabled: props.disabled,
  })
  return (
    <TextClassContext.Provider value={look.label}>
      <Pressable
        // `role` wins over `accessibilityRole` in React Native: a switch
        // (Choice's `checked`) stays a switch.
        role={props.accessibilityRole ? undefined : 'button'}
        {...props}
        hasTVPreferredFocus={startsFocus(Platform.isTV, hasTVPreferredFocus)}
        ref={node}
        onFocus={(event) => {
          if (Platform.isTV) focusOn(node.current)
          land()
          onFocus?.(event)
        }}
        className={cn(look.box, className)}
      >
        {look.face && <View className={look.face} />}
        {children}
      </Pressable>
    </TextClassContext.Provider>
  )
}

export { Button }
export type { ButtonProps }
