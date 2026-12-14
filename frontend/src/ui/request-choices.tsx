import { useState } from 'react'
import {
  DEFAULT_KIND_CHOICE,
  KIND_CHOICES,
  type KindChoice,
} from '#/content/session-request'
import { Segmented } from './ds/segmented'
import { REQUEST_CHOICES } from './request-choices.copy'
import { SESSIONS } from './sessions.copy'

const KINDS = (Object.keys(KIND_CHOICES) as KindChoice[]).map((value) => ({
  value,
  label: SESSIONS.form.kinds[value],
}))

/** Films or Séries de TV (#512): the whole list is one kind. `fixed`, the
 * kind is the Session's, shown as words: a redo cannot change it. */
export function Kind({
  kind,
  fixed,
}: {
  kind: 'film' | 'show'
  fixed: boolean
}) {
  const { form } = SESSIONS
  const [chosen, setChosen] = useState<KindChoice>(
    kind === 'show' ? 'serie' : DEFAULT_KIND_CHOICE,
  )
  if (fixed)
    return (
      <p>
        <span className="font-semibold">{form.kinds[chosen]}</span>
        <span className="text-caption text-fg-2">
          {' · '}
          {REQUEST_CHOICES.kindFixed}
        </span>
      </p>
    )
  return (
    <Segmented
      label={form.kind}
      name="tipo"
      options={KINDS}
      value={chosen}
      onChange={setChosen}
    />
  )
}

/** A group's title inside the card: a step under a section's. */
export const CHOICE_TITLE = 'font-display text-field-label'
