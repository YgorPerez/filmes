import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useRef,
  useState,
} from 'react'
import {
  ShadcnCombobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '../shadcn/combobox'
import type { ComboboxProps } from './combobox'
import { useBackClose } from './dismiss'

// What `combobox.tsx` loads: the field and its list on shadcn's Combobox over Base UI.

/** The list, in a host beside the field: in the same region and form as
 * it, so the page around reads it there. */
function Options({
  popup,
  host,
  note,
  listLabel,
  keyOf,
  renderItem,
}: Pick<
  ComboboxProps<unknown>,
  'note' | 'listLabel' | 'keyOf' | 'renderItem'
> & {
  popup: RefObject<HTMLDivElement | null>
  host: HTMLElement | null
}) {
  return (
    <ComboboxContent
      ref={popup}
      container={host}
      // The press keeps the focus in the field, so the tap lands before
      // the list closes.
      onMouseDown={(event) => event.preventDefault()}
    >
      {note}
      <ComboboxList aria-label={listLabel}>
        {(item: unknown) => (
          <ComboboxItem key={keyOf(item)} value={item}>
            {renderItem(item) as ReactNode}
          </ComboboxItem>
        )}
      </ComboboxList>
    </ComboboxContent>
  )
}

export function LoadedCombobox({
  items,
  keyOf,
  textOf,
  renderItem,
  open,
  onOpenChange,
  inputValue,
  onInputValueChange,
  onPick,
  listLabel,
  note,
  autoHighlight = false,
  onHighlight,
  inputRef,
  inputProps,
  focused,
}: ComboboxProps<unknown> & { focused: boolean }) {
  const popup = useRef<HTMLDivElement>(null)
  // A second tap of the field closes what the first (or the focus) opened.
  const wasOpen = useRef(false)
  // An element, not a ref: the portal waits for it.
  const [host, setHost] = useState<HTMLSpanElement | null>(null)
  useBackClose(open, () => onOpenChange(false), popup)
  return (
    <ShadcnCombobox
      items={items}
      filter={null}
      itemToStringLabel={(item) => textOf(item)}
      isItemEqualToValue={(a, b) => keyOf(a) === keyOf(b)}
      value={null}
      onValueChange={(item) => {
        if (item !== null) onPick(item)
      }}
      inputValue={inputValue}
      onInputValueChange={(text, details) => {
        // Only what she types: Base UI also empties the field on its own.
        if (details.reason === 'input-change') onInputValueChange(text)
      }}
      open={open}
      onOpenChange={(next, details) => {
        if (details.reason !== 'input-press') onOpenChange(next)
      }}
      onItemHighlighted={(item) => onHighlight?.(item)}
      autoHighlight={autoHighlight}
      highlightItemOnHover={false}
      openOnInputClick={false}
    >
      <ComboboxInput
        {...inputProps}
        ref={inputRef}
        // The plain field had the focus: it moves over.
        autoFocus={focused}
        autoComplete="off"
        onFocus={() => onOpenChange(true)}
        onPointerDown={() => (wasOpen.current = open)}
        onClick={() => onOpenChange(!wasOpen.current)}
        // A key the screen took (its Enter) is not Base UI's.
        onKeyDown={(
          event: KeyboardEvent<HTMLInputElement> & {
            preventBaseUIHandler: () => void
          },
        ) => {
          inputProps.onKeyDown?.(event)
          if (event.defaultPrevented) event.preventBaseUIHandler()
        }}
      />
      <span ref={setHost} className="contents" />
      <Options
        popup={popup}
        host={host}
        note={note}
        listLabel={listLabel}
        keyOf={keyOf}
        renderItem={renderItem}
      />
    </ShadcnCombobox>
  )
}
