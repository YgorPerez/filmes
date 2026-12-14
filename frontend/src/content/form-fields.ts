/** Text mutations carry repeated values. Only file uploads need multipart data. */
export type MutationFields = URLSearchParams | FormData

// Reading a plain HTML form the same way on every Dono screen (Pessoas,
// Imports, Feedback): a text field trimmed, with empty as absent, and the
// values a field or a query may hold. Client-safe: the pages and the
// server both use it.

/** The field's text, trimmed; undefined when absent, empty or a file. */
export const field = (
  form: MutationFields,
  name: string,
): string | undefined => {
  const value = form.get(name)
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

/** The non-empty values of a repeated field (checkboxes), once each. */
export const all = (form: MutationFields, name: string): string[] => [
  ...new Set(
    form
      .getAll(name)
      .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
      .map((v) => v.trim()),
  ),
]

/** Whether the post asks for the Catálogo search of the field `name`:
 * by its button ("Buscar", `buscar-catalogo=sim`), or by Enter (the form's
 * default button, `tecla=enter`) while the field holds text the page has
 * not searched yet (`buscado`, what the field came back with). Enter
 * elsewhere, with nothing new to search, sends the form. */
export const searchAsked = (form: MutationFields, name: string): boolean => {
  if (form.get('buscar-catalogo') === 'sim') return true
  const typed = field(form, name)
  return (
    form.get('tecla') === 'enter' &&
    typed !== undefined &&
    typed !== field(form, 'buscado')
  )
}

/** The value when it is one of `values`. */
export const oneOf = <T extends string>(
  values: readonly T[],
  value: string | undefined,
): T | undefined => values.find((v) => v === value)

/** A guard for a closed list: what a page keeps from its query. */
export const within =
  <T extends string>(values: readonly T[]) =>
  (value: unknown): value is T =>
    (values as readonly unknown[]).includes(value)

/** A count from the address, or nothing when it is not one: `saiu` of
 * Quem já viu? (#1226, #1291). */
export const countParam = (value: unknown): number | undefined => {
  const n =
    typeof value === 'string' && /^\d+$/u.test(value) ? Number(value) : value
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : undefined
}

export type ControlValues =
  | [string, string][]
  | Record<string, string | number | undefined | null | readonly string[]>

/** Collect a custom control's current value with the native controls, including
 * when a preview reads the form. React removes the listener on unmount. */
export const controlValues =
  (values: ControlValues | (() => ControlValues)) =>
  (element: HTMLElement | null) => {
    const form = element?.closest('form')
    if (!element || !form) return
    const add = ({ formData }: FormDataEvent) => {
      if (element.closest('fieldset[disabled]')) return
      const data = typeof values === 'function' ? values() : values
      for (const [name, value] of Array.isArray(data)
        ? data
        : Object.entries(data)) {
        if (value == null) continue
        if (typeof value === 'object')
          for (const entry of value) formData.append(name, entry)
        else formData.append(name, String(value))
      }
    }
    form.addEventListener('formdata', add)
    return () => form.removeEventListener('formdata', add)
  }
