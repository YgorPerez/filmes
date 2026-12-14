import { useId, useState, type KeyboardEvent } from 'react'
import { FIELD } from './ds/field-class'
import { FieldLabel } from './ds/field-label'
import { InlineIcon as Icon } from './ds/icons'
import { SESSIONS } from './session-actions'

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

type ComboboxProps = {
  options: readonly AttendeeChoice[]
  onPick: (person: string) => void
  /** "Criar pessoa nova", with the name typed so far. Absent, the list
   * has no such option (Editar o pedido). */
  onCreate?: (typed: string) => void
}

/** The combobox's state: what was typed, the options it finds, the one
 * the arrows walked to and what the keys do. */
function useAttendeeList({ options, onPick, onCreate }: ComboboxProps) {
  const [typed, setTyped] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const found = matching(options, typed)
  const count = found.length + (onCreate ? 1 : 0)

  const close = () => {
    setOpen(false)
    setActive(-1)
  }
  const type = (text: string) => {
    setTyped(text)
    setOpen(true)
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
  const show = () => setOpen(true)
  return { typed, open, active, found, close, type, take, onKeyDown, show }
}

type AttendeeList = ReturnType<typeof useAttendeeList>

const optionId = (id: string, index: number) => `${id}-option-${index}`

/** An option of the list: a tap, or Enter on it, takes it. */
function ListOption({
  id,
  selected,
  onTake,
  className = OPTION,
  children,
}: {
  id: string
  selected: boolean
  onTake: () => void
  className?: string
  children: string
}) {
  return (
    <li
      id={id}
      role="option"
      tabIndex={-1}
      aria-selected={selected}
      onClick={onTake}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onTake()
      }}
      className={className}
    >
      {children}
    </li>
  )
}

/** The list under the field: the Pessoas found, then "Criar pessoa nova". */
function Options({
  id,
  list,
  create,
}: {
  id: string
  list: AttendeeList
  create: boolean
}) {
  const { typed, open, active, found, take } = list
  return (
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
        <ListOption
          key={option.person}
          id={optionId(id, index)}
          selected={index === active}
          onTake={() => take(index)}
        >
          {option.name}
        </ListOption>
      ))}
      {create && (
        <ListOption
          id={optionId(id, found.length)}
          selected={active === found.length}
          onTake={() => take(found.length)}
          className={`${OPTION} font-display font-bold`}
        >
          {typed.trim() === '' ? copy.create : copy.createNamed(typed.trim())}
        </ListOption>
      )}
    </ul>
  )
}

export function AttendeeCombobox(props: ComboboxProps) {
  const id = useId()
  const list = useAttendeeList(props)
  const { open, active } = list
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
              open && active !== -1 ? optionId(id, active) : undefined
            }
            autoComplete="off"
            placeholder={copy.placeholder}
            value={list.typed}
            onChange={(event) => list.type(event.target.value)}
            onFocus={list.show}
            onClick={list.show}
            onBlur={list.close}
            onKeyDown={list.onKeyDown}
            className={`${FIELD} w-full pl-10`}
          />
        </span>
      </FieldLabel>
      <Options id={id} list={list} create={Boolean(props.onCreate)} />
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
