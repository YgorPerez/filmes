import { TextField } from './text-field'
import type { TitleSearchField } from './title-search'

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
  return (
    <TextField
      label={field.label}
      placeholder={field.placeholder}
      television={television}
      start={start}
      maxLength={120}
      returnKeyType="search"
      value={field.value}
      onChangeText={field.change}
      onSubmitEditing={(event) => field.search(event.nativeEvent.text)}
    />
  )
}
