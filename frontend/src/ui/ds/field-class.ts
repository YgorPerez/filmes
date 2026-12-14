// A field (DESIGN.md, Campos), the same as `ds/field.tsx` draws (#1035):
// sunken, no outline until focus (one 2px ring of ink against the box,
// never the browser's own, #1166, nor the velvet's double ring, which read
// as the screen's action, #1458), at least 44px tall, the
// system's font, the placeholder in `fg-2`; a field marked `aria-invalid`
// takes the error outline. Inputs, selects and textareas all take it; the
// label over it is `FieldLabel` (`field-label.tsx`).
/** A search field's lens, drawn at its start (#1458); the field takes
 * `FIELD_LENS_ROOM` so the text clears it. */
export const SEARCH_LENS =
  'pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-fg-2'
export const FIELD_LENS_ROOM = 'pl-10'

export const FIELD_BOX =
  'rounded-md border-(length:--border-width-stroke) border-transparent bg-sunken px-3.5 font-ui text-body-m text-fg placeholder:text-fg-2 focus:outline-2 focus:outline-offset-0 focus:outline-fg aria-invalid:border-error aria-invalid:focus:border-error aria-invalid:focus:outline-error'

export const FIELD = `min-h-touch py-[9px] ${FIELD_BOX}`
