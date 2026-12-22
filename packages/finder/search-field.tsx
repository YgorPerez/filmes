import { useState } from 'react'
import { Text } from 'react-native'
import { Choice, label } from './access'
import type { TitleSearchField } from './title-search'
import { Input } from './ui/input'

// Android TV skips EditText during directional navigation. Let the remote
// select a normal focus target before opening the system keyboard.
// `start`: an empty Buscar opens on the keyboard, as on Netflix (#2103).
// Explorar's search and a facet's field (#2770) share it.
export function SearchField({
  field,
  television,
  start = false,
}: {
  field: TitleSearchField
  television: boolean
  start?: boolean
}) {
  const [editing, setEditing] = useState(start)
  if (television && !editing)
    return (
      <Choice onPress={() => setEditing(true)}>
        <Text className={label}>{field.value || field.placeholder}</Text>
      </Choice>
    )
  return (
    <Input
      autoFocus={television || start}
      onBlur={() => setEditing(false)}
      accessibilityLabel={field.label}
      placeholder={field.placeholder}
      maxLength={120}
      returnKeyType="search"
      value={field.value}
      onChangeText={field.change}
      onSubmitEditing={(event) => field.search(event.nativeEvent.text)}
    />
  )
}
