import { TextField } from './text-field'
import type { TitleSearchField } from './title-search'

// `start`: an empty Buscar opens on the keyboard, as on Netflix (#2103).
// Explorar's search and a facet's field (#2770) share it.
export function SearchField({
  field,
  television,
  start = false,
  level = false,
  preferred,
}: {
  field: TitleSearchField
  television: boolean
  start?: boolean
  /** As tall as the buttons beside it, in Explorar's row (#2942). */
  level?: boolean
  /** The TV's focus lands on it as the page opens. */
  preferred?: boolean
}) {
  return (
    <TextField
      label={field.label}
      placeholder={field.placeholder}
      television={television}
      start={start}
      preferred={preferred}
      className={level ? 'min-h-control py-2' : undefined}
      maxLength={120}
      returnKeyType="search"
      value={field.value}
      onChangeText={field.change}
      onSubmitEditing={(event) => field.search(event.nativeEvent.text)}
    />
  )
}
