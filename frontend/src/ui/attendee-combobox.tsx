import { useId, useState, type KeyboardEvent } from 'react'
import { FIELD } from './kit/field'
import { FieldLabel } from './kit/field-label'
import { KitIcon as Icon } from './kit/icon'
import { SESSIONS } from './sessions.copy'

// Whoever is not a chip of "Quem vai assistir?" (#1156): the Pessoas the
// Dono follows and the ones without a Conta she keeps, in a combobox (ARIA
// 1.2, list autocomplete) searched by name, with "Criar pessoa nova" as its
// last option. The arrows walk the list, Enter takes the option walked to
// (the first, with none walked to) and never sends the form around the
// field, Esc closes it. Before the JavaScript, `AttendeeSelect` is the same
// list in a select the form posts as one more Presente.

const copy = SESSIONS.form.others

/** A Pessoa the list offers. */
export type AttendeeChoice = { readonly person: string; readonly name: string }

/** `text` as the search compares it: no case, no accents. */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()

/** Whether the name has the text wanted, both as `plain` leaves them. */
const named = (name: string, wanted: string) => plain(name).includes(wanted)

/** The options whose name has what was typed, in the list's order. */
const matching = (options: readonly AttendeeChoice[], typed: string) => {
  const wanted = plain(typed)
  return wanted === ''
    ? options
    : options.filter((option) => named(option.name, wanted))
}

/** Where the arrows move `active` among `count` options; -1 is none. */
const step = (active: number, count: number, key: string) =>
  key === 'ArrowDown'
    ? (active + 1) % count
    : active <= 0
      ? count - 1
      : active - 1

const OPTION =
  'flex min-h-touch cursor-pointer items-center border-rule px-lg py-xs not-first:border-t hover:bg-surface-2 aria-selected:bg-surface-2'

export function AttendeeCombobox({
  options,
  onPick,
  onCreate,
}: {
  options: readonly AttendeeChoice[]
  onPick: (person: string) => void
  /** "Criar pessoa nova", with the name typed so far. Absent, the list
   * has no such option (Editar o pedido). */
  onCreate?: (typed: string) => void
}) {
  const id = useId()
  const [typed, setTyped] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const found = matching(options, typed)
  const count = found.length + (onCreate ? 1 : 0)
  const optionId = (index: number) => `${id}-option-${index}`

  const close = () => {
    setOpen(false)
    setActive(-1)
  }
  const take = (index: number) => {
    const option = found[index]
    if (option) onPick(option.person)
    else if (onCreate && index === found.length) onCreate(typed.trim())
    else return
    setTyped('')
    close()
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') return close()
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      if (count > 0) setActive((now) => step(now, count, event.key))
      return
    }
    if (event.key !== 'Enter') return
    // Enter is the list's, never the form's.
    event.preventDefault()
    if (open) take(active === -1 ? 0 : active)
    else setOpen(true)
  }

  return (
    <div className="relative">
      <FieldLabel label={copy.label} hint={copy.hint}>
        {/* The search mark says the field looks people up (#1166). */}
        <span className="relative flex">
          <Icon
            name="search"
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-fg-2"
          />
          <input
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={
              open && active !== -1 ? optionId(active) : undefined
            }
            autoComplete="off"
            placeholder={copy.placeholder}
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value)
              setOpen(true)
              setActive(-1)
            }}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onBlur={close}
            onKeyDown={onKeyDown}
            className={`${FIELD} w-full pl-10`}
          />
        </span>
      </FieldLabel>
      <ul
        id={`${id}-list`}
        role="listbox"
        aria-label={copy.list}
        hidden={!open}
        // The mouse down keeps the focus in the field, so the tap lands
        // before the list closes.
        onMouseDown={(event) => event.preventDefault()}
        className="absolute inset-x-0 top-[calc(100%+6px)] z-20 max-h-[min(50vh,320px)] overflow-y-auto rounded-card border border-rule bg-surface text-ink"
      >
        {found.length === 0 && (
          <li role="presentation" className="px-lg py-sm text-meta text-ink-2">
            {copy.none}
          </li>
        )}
        {found.map((option, index) => (
          <li
            key={option.person}
            id={optionId(index)}
            role="option"
            tabIndex={-1}
            aria-selected={index === active}
            onClick={() => take(index)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') take(index)
            }}
            className={OPTION}
          >
            {option.name}
          </li>
        ))}
        {onCreate && (
          <li
            id={optionId(found.length)}
            role="option"
            tabIndex={-1}
            aria-selected={active === found.length}
            onClick={() => take(found.length)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') take(found.length)
            }}
            className={`${OPTION} font-display font-bold`}
          >
            {typed.trim() === '' ? copy.create : copy.createNamed(typed.trim())}
          </li>
        )}
      </ul>
    </div>
  )
}

/** The same list before the JavaScript: a select the form posts as one
 * more of `presentes`; "Escolha" posts nobody. */
export function AttendeeSelect({
  options,
}: {
  options: readonly AttendeeChoice[]
}) {
  if (options.length === 0) return null
  return (
    <FieldLabel label={copy.label} hint={copy.hint}>
      <select name="presentes" defaultValue="" className={FIELD}>
        <option value="">{copy.choose}</option>
        {options.map((option) => (
          <option key={option.person} value={option.person}>
            {option.name}
          </option>
        ))}
      </select>
    </FieldLabel>
  )
}
