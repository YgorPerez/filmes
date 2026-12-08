import { useEffect, useRef, useState } from 'react'
import { PRESENT_CHILD, PRESENT_CHILD_SHOWN } from '#/content/session-request'
import { Option } from './kit/option'
import { PRESENT_CHILD_COPY } from './present-child.copy'
import { type ChildPerson, youngestPresent } from './youngest-present'

// "Por causa de" (#1116): when a Presente marked on the form is a child
// (her age is on her Pessoa), the child Restrição comes checked for the
// youngest one, with her name; unchecked, the night has no age limit
// (`child: false`). It follows the form's `presentes` boxes as the Dono
// marks them; before the JavaScript, the ones the page came with.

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
  const [present, setPresent] = useState(selected)
  const anchor = useRef<HTMLDivElement>(null)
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
  }, [])
  const youngest = youngestPresent(people, present)
  return (
    <div ref={anchor} className="flex flex-col gap-xs empty:hidden">
      {youngest && (
        <>
          <input type="hidden" name={PRESENT_CHILD_SHOWN} value="sim" />
          <div>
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
        </>
      )}
    </div>
  )
}
