import { controlValues } from '#/content/form-fields'
import { type RefObject, useEffect, useRef, useState } from 'react'
import { PRESENT_CHILD, PRESENT_CHILD_SHOWN } from '#/content/session-request'
import { Option } from './ds/option'
import { SelectField } from './person-parts'
import { PRESENT_CHILD_COPY } from './present-child.copy'
import { type ChildPerson, youngestPresent } from './youngest-present'

// "Por causa de" (#1116): when a Presente marked on the form is a child
// (her age is on her Pessoa), the child Restrição comes checked for the
// youngest one, with her name; unchecked, the night has no age limit
// (`child: false`). It follows the form's `presentes` boxes as the Dono
// marks them; before the JavaScript, the ones the page came with.

/** The Presentes the form around `anchor` has marked, as the Dono marks
 * them; `selected` before the JavaScript. */
function useMarkedPresentes(
  anchor: RefObject<HTMLElement | null>,
  selected: readonly string[],
) {
  const [present, setPresent] = useState(selected)
  useEffect(() => {
    const form = anchor.current?.closest('form')
    if (!form) return
    const read = () => {
      const now = new FormData(form).getAll('presentes').map(String)
      setPresent((before) => (before.join() === now.join() ? before : now))
    }
    read()
    form.addEventListener('change', read)
    return () => form.removeEventListener('change', read)
  }, [anchor])
  return present
}

export function PresentChild({
  people,
  selected,
  off = false,
}: {
  people: readonly ChildPerson[]
  /** The Presentes the form starts with. */
  selected: readonly string[]
  /** The night had it off (`child: false`): the box starts unchecked. */
  off?: boolean
}) {
  const anchor = useRef<HTMLDivElement>(null)
  const present = useMarkedPresentes(anchor, selected)
  const youngest = youngestPresent(people, present)
  return (
    <div ref={anchor} className="flex flex-col gap-xs empty:hidden">
      {youngest && (
        <>
          <div ref={controlValues({ [PRESENT_CHILD_SHOWN]: 'sim' })}>
            <Option
              key={youngest.age}
              name={PRESENT_CHILD}
              value={String(youngest.age)}
              defaultChecked={!off}
            >
              {PRESENT_CHILD_COPY.label(youngest.age)}
            </Option>
          </div>
          <p className="text-caption text-fg-2">
            {PRESENT_CHILD_COPY.because(youngest.name)}
          </p>
          {youngest.birthYear !== undefined && youngest.age !== 0 && (
            <p className="text-caption text-fg-2">
              {PRESENT_CHILD_COPY.born(youngest.birthYear, youngest.age)}
            </p>
          )}
        </>
      )}
    </div>
  )
}

/** The Restrições' "Criança" (#1212): with the "por causa de" box on the
 * form it is not a second child control but another age in place of the
 * box's, which still wins over it (#1116), and its empty choice is the
 * box's. */
export function ChildSelect({
  people,
  selected,
  options,
  defaultValue,
}: {
  people: readonly ChildPerson[]
  selected: readonly string[]
  options: readonly { value: string; label: string }[]
  defaultValue: string
}) {
  const anchor = useRef<HTMLDivElement>(null)
  const youngest = youngestPresent(people, useMarkedPresentes(anchor, selected))
  const copy = PRESENT_CHILD_COPY.select
  return (
    <div ref={anchor} className="contents">
      <SelectField
        name="crianca"
        label={youngest === null ? copy.label : copy.other}
        {...(youngest !== null && { hint: copy.otherHint(youngest.name) })}
        options={
          youngest === null
            ? options
            : options.map((o) =>
                o.value === '' ? { value: '', label: copy.boxAge } : o,
              )
        }
        defaultValue={defaultValue}
      />
    </div>
  )
}
