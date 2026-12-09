// A field (DESIGN.md, Campos), the same as `ds/field.tsx` draws (#1035):
// sunken, no outline until focus (the brand ink's border and a 2px ring
// outside it, never the browser's own, #1166), at least 44px tall, the
// system's font, the placeholder in `fg-2`; a field marked `aria-invalid`
// takes the error outline. Inputs, selects and textareas all take it; the
// label over it is `FieldLabel` (`field-label.tsx`).
export const FIELD =
  'min-h-touch rounded-md border-(length:--border-width-stroke) border-transparent bg-sunken px-3.5 py-[9px] font-ui text-body-m text-fg placeholder:text-fg-2 focus:border-brand-ink focus:outline-2 focus:outline-offset-2 focus:outline-brand-ink aria-invalid:border-error aria-invalid:focus:border-error aria-invalid:focus:outline-error'
