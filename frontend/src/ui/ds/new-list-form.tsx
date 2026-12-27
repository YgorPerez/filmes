import { useState, type FormEvent, type RefObject } from 'react'
import { LIST_TITLE_MAX } from '@filmes/finder/list-card'
import { NEW_LIST } from '@filmes/finder/new-list-words'
import { Button } from './button'
import { TextField } from './field'
import { Alert } from './notice'

/** The form of a new Lista (#2986): its title. The sheet of Listas and the
 * sheet of a film's card hold it, and each sends what it gives. */
export function NewListForm({
  field,
  hint,
  busy,
  failed,
  send,
}: {
  /** The title's field, for the sheet to start on. */
  field: RefObject<HTMLInputElement | null>
  hint: string
  busy: boolean
  /** The last try made no Lista. */
  failed: boolean
  send: (form: HTMLFormElement, title: string) => void
}) {
  const [missing, setMissing] = useState(false)
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const title = field.current?.value.trim() ?? ''
    setMissing(title === '')
    if (title === '') field.current?.focus()
    else if (!busy) send(event.currentTarget, title)
  }
  return (
    <form
      method="post"
      noValidate
      className="flex flex-col gap-4 font-ui"
      onSubmit={submit}
    >
      {failed && <Alert>{NEW_LIST.failed}</Alert>}
      <TextField
        ref={field}
        label={NEW_LIST.field}
        name="titulo"
        hint={hint}
        error={missing ? NEW_LIST.missing : undefined}
        required
        maxLength={LIST_TITLE_MAX}
        autoComplete="off"
        onInput={() => setMissing(false)}
      />
      <Button type="submit" variant="primary" size="lg" disabled={busy}>
        {NEW_LIST.submit}
      </Button>
    </form>
  )
}
