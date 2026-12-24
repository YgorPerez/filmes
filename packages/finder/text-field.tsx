import { useEffect, useState } from 'react'
import { Keyboard, type TextInputProps } from 'react-native'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Text } from './ui/text'

/** What the phone's remote reads of the closed field (`TvRemote.kt`, #3036):
 * how to type in it and its name, never its value. */
const fieldId = (label: string, input: TextInputProps) =>
  'field/' +
  ([
    input.secureTextEntry && 'secret',
    ['number-pad', 'numeric'].includes(input.keyboardType ?? '') && 'numeric',
  ]
    .filter(Boolean)
    .join('-') || 'text') +
  '/' +
  label

/** A text field the TV's remote reaches (#2804). Android TV skips an
 * EditText as the D-pad moves, so there it is a choice, drawn as the field,
 * that opens the input and its keyboard; closing the keyboard puts the focus
 * back on it. The phone draws the input itself. */
export function TextField({
  label,
  television,
  start = false,
  preferred = false,
  ...input
}: Omit<TextInputProps, 'autoFocus' | 'accessibilityLabel'> & {
  /** What the field asks for: its name, and its placeholder without one. */
  label: string
  television: boolean
  value: string
  /** The page opens on the keyboard. */
  start?: boolean
  /** The TV's focus lands here when the page opens. */
  preferred?: boolean
}) {
  const [mode, setMode] = useState<'closed' | 'editing' | 'returned'>(
    start ? 'editing' : 'closed',
  )
  const editing = mode === 'editing'
  // The remote's Back hides the keyboard without leaving the field.
  useEffect(() => {
    if (!television || !editing) return
    const listener = Keyboard.addListener('keyboardDidHide', () =>
      setMode('returned'),
    )
    return () => listener.remove()
  }, [television, editing])
  const { value, placeholder = label } = input
  if (television && !editing) {
    const shown = input.secureTextEntry ? '••••••••' : value
    return (
      <Button
        size="field"
        className={input.className}
        focusable
        testID={fieldId(label, input)}
        hasTVPreferredFocus={preferred || mode === 'returned'}
        accessibilityLabel={value ? `${label}, ${shown}` : label}
        onPress={() => setMode('editing')}
      >
        <Text className={value ? undefined : 'text-fg-2'}>
          {value ? shown : placeholder}
        </Text>
      </Button>
    )
  }
  return (
    <Input
      {...input}
      placeholder={placeholder}
      accessibilityLabel={label}
      autoFocus={television || start}
      onSubmitEditing={(event) => {
        input.onSubmitEditing?.(event)
        if (television) setMode('returned')
      }}
      onBlur={() => setMode((now) => (now === 'editing' ? 'closed' : now))}
    />
  )
}
