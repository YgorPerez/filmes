import type { Ref } from 'react'
import type { LayoutChangeEvent } from 'react-native'
import { label as plain } from './access'
import { cn } from './cn'
import { stateWord, type TriState } from './filter-cycle'
import type { ViewNode } from './native-refs'
import { Button } from './ui/button'
import { Text } from './ui/text'

const WORDS = {
  none: plain,
  include: plain,
  exclude: 'text-title-s text-on-excluded',
}

/** A value of the cycle as a chip (#2941), the same in Explorar's row and in
 * Filtros: included with a check, excluded filled and struck through. It
 * keeps the focus as it is pressed, and only its name says the new state. */
export function TriSeat({
  ref,
  label,
  state,
  preferred,
  wraps = false,
  onLayout,
  onPress,
}: {
  ref?: Ref<ViewNode>
  label: string
  state: TriState
  preferred?: boolean
  /** Its words may be longer than the screen: they take another line. */
  wraps?: boolean
  onLayout?: (event: LayoutChangeEvent) => void
  onPress: () => void
}) {
  return (
    <Button
      ref={ref}
      size="seat"
      className={cn('flex-row gap-1.5', wraps && 'max-w-full')}
      focusable
      selected={state === 'include'}
      excluded={state === 'exclude'}
      hasTVPreferredFocus={preferred}
      onLayout={onLayout}
      onPress={onPress}
      accessibilityState={{ selected: state === 'include' }}
      accessibilityLabel={label + stateWord(state)}
      accessibilityLiveRegion="polite"
    >
      {state !== 'none' && (
        <Text className={WORDS[state]}>{state === 'exclude' ? '⊘' : '✓'}</Text>
      )}
      <Text
        className={cn(
          WORDS[state],
          state === 'exclude' && 'line-through',
          wraps && 'shrink',
        )}
      >
        {label}
      </Text>
    </Button>
  )
}
