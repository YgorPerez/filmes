import { openStorage } from './billboard-marks'

export const REQUEST_CHOICES = {
  /** After the kind in Editar o pedido: a redo keeps it (#512). */
  kindFixed: 'para trocar, abra outra Sessão',
} as const

type StoredControl = {
  name: string
  value: string
  checked?: boolean
}

export type RequestDraft = {
  controls: StoredControl[]
  step: string
}

const keyOf = (owner: string) => `filmes-pedido:${owner}`
const listeners = new Set<() => void>()
let revision = 0
let clears = 0

const changed = () => {
  revision += 1
  for (const listener of listeners) listener()
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function parseRequestDraft(text: string | null): RequestDraft | null {
  try {
    const value: unknown = text === null ? null : JSON.parse(text)
    if (!isRecord(value) || !Array.isArray(value.controls)) return null
    const controls = value.controls.filter(
      (control): control is StoredControl =>
        isRecord(control) &&
        typeof control.name === 'string' &&
        typeof control.value === 'string' &&
        (control.checked === undefined || typeof control.checked === 'boolean'),
    )
    return {
      controls,
      step: typeof value.step === 'string' ? value.step : 'quem',
    }
  } catch {
    return null
  }
}

export const storedRequestDraft = (owner: string): string | null =>
  openStorage()?.getItem(keyOf(owner)) ?? null

export function subscribeRequestDraft(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = () => {
    revision += 1
    listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export const requestDraftRevision = (): number => revision

/** The saved draft's text at a revision of the store: read again only
 * when the revision moves (a save as she types does not move it, so the
 * page does not read it again under her). The server's revision, -1, has
 * no draft: the storage is the browser's. */
export const requestDraftAt = (
  owner: string | undefined,
  at: number,
): string | null => (owner && at >= 0 ? storedRequestDraft(owner) : null)

/** Saves without `changed()`: the form itself writes this as she types,
 * and the page reading it again would remount the form under her. */
export function saveRequestDraft(owner: string, draft: RequestDraft): void {
  openStorage()?.setItem(keyOf(owner), JSON.stringify(draft))
}

export function clearRequestDraft(owner: string): void {
  openStorage()?.removeItem(keyOf(owner))
  clears += 1
  changed()
}

/** How many times a draft was cleared: an edit made before a clear is not
 * saved after it (the form unmounting once the Session opened). */
export const requestDraftClears = (): number => clears

export function mergeRequestDraft(
  draft: RequestDraft,
  additions: { similar?: string; people?: string },
): RequestDraft {
  const controls = [...draft.controls]
  const similar = [
    ...controls
      .filter((control) => control.name === 'parecido')
      .flatMap((control) => control.value.split(',')),
    ...(additions.similar ?? '').split(','),
  ].filter(Boolean)
  if (similar.length > 0) {
    const unique = [...new Set(similar)]
    const first = controls.findIndex((control) => control.name === 'parecido')
    for (let i = controls.length - 1; i >= 0; i--)
      if (controls[i]?.name === 'parecido') controls.splice(i, 1)
    controls.splice(first < 0 ? controls.length : first, 0, {
      name: 'parecido',
      value: unique.join(','),
    })
  }
  for (const person of (additions.people ?? '').split(',').filter(Boolean)) {
    const name = `com~${person}`
    if (
      !controls.some(
        (control) =>
          control.name === name &&
          control.value === 'so' &&
          control.checked !== false,
      )
    )
      controls.push({ name, value: 'so', checked: true })
  }
  return { ...draft, controls }
}

export function controlsOf(form: HTMLFormElement): StoredControl[] {
  return Array.from(form.elements).flatMap((element) => {
    if (
      !(element instanceof HTMLInputElement) &&
      !(element instanceof HTMLSelectElement) &&
      !(element instanceof HTMLTextAreaElement)
    )
      return []
    if (!element.name || element.disabled) return []
    if (element instanceof HTMLSelectElement && element.multiple)
      return Array.from(element.selectedOptions, (option) => ({
        name: element.name,
        value: option.value,
      }))
    return [
      {
        name: element.name,
        value: element.value,
        ...(element instanceof HTMLInputElement &&
          (element.type === 'checkbox' || element.type === 'radio') && {
            checked: element.checked,
          }),
      },
    ]
  })
}

export function restoreControls(
  form: HTMLFormElement,
  controls: readonly StoredControl[],
): void {
  const byName = new Map<string, StoredControl[]>()
  for (const control of controls) {
    const group = byName.get(control.name) ?? []
    group.push(control)
    byName.set(control.name, group)
  }
  for (const [name, saved] of byName) {
    const fields = Array.from(form.elements).filter(
      (
        element,
      ): element is
        | HTMLInputElement
        | HTMLSelectElement
        | HTMLTextAreaElement =>
        (element instanceof HTMLInputElement ||
          element instanceof HTMLSelectElement ||
          element instanceof HTMLTextAreaElement) &&
        element.name === name,
    )
    if (fields.length === 0) continue
    if (fields[0] instanceof HTMLInputElement && fields[0].type === 'radio') {
      for (const field of fields)
        if (field instanceof HTMLInputElement)
          field.checked = saved.some(
            (entry) => entry.value === field.value && entry.checked !== false,
          )
    } else if (
      fields[0] instanceof HTMLInputElement &&
      fields[0].type === 'checkbox'
    ) {
      for (const [index, field] of fields.entries()) {
        if (!(field instanceof HTMLInputElement)) continue
        const entry = saved[index]
        if (entry) {
          field.value = entry.value
          field.checked = entry.checked ?? true
        }
      }
    } else if (fields[0] instanceof HTMLSelectElement && fields[0].multiple) {
      const selected = new Set(saved.map((entry) => entry.value))
      for (const field of fields) {
        if (field instanceof HTMLSelectElement)
          for (const option of Array.from(field.options))
            option.selected = selected.has(option.value)
      }
    } else {
      for (const [index, field] of fields.entries())
        field.value = saved[index]?.value ?? (index === 0 ? '' : field.value)
    }
    for (const field of fields) {
      field.dispatchEvent(new Event('input', { bubbles: true }))
      field.dispatchEvent(new Event('change', { bubbles: true }))
    }
  }
}
