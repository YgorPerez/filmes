/** The `aria-describedby` of a field's box: the error `Frame` shows under it, or the hint. */
export const describedBy = (id: string, hint?: string, error?: string) =>
  error ? `${id}-error` : hint ? `${id}-hint` : undefined
