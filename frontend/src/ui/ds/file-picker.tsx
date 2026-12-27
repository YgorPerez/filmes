import { useEffect, useId, useRef, useState } from 'react'
import { InlineIcon as Icon } from './icons'

// A file field as a full-width drop zone (#274): the native input is visually hidden inside a label the size of the
// zone, so a tap anywhere picks the file and the zone says which one was picked, where the browser's own control
// truncated it to "Nenhum a…o escolhido". A file of the wrong kind is caught on picking, before the upload: the field
// is marked (`aria-invalid`, the alert under it) and the form will not post it. `error` is the server's refusal of
// the last post, shown in the same place.

/** The file picked, and what is wrong with it: a file of another kind, or
 * the server's refusal of the last post. */
function usePicked({
  extensions,
  wrongType,
  error,
  onPick,
}: {
  extensions: readonly string[]
  wrongType: string
  error: string | undefined
  onPick: ((file: File | null) => void) | undefined
}) {
  const input = useRef<HTMLInputElement>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const [wrong, setWrong] = useState(false)
  // The server's refusal stays until she picks another file; a new post
  // may bring it back.
  const [dismissed, setDismissed] = useState<string | undefined>(undefined)
  // The form emptied after a post that went through: so is the zone.
  useEffect(() => {
    const form = input.current?.form
    if (!form) return
    const reset = () => {
      setChosen(null)
      setWrong(false)
    }
    const submit = () => setDismissed(undefined)
    form.addEventListener('reset', reset)
    form.addEventListener('submit', submit)
    return () => {
      form.removeEventListener('reset', reset)
      form.removeEventListener('submit', submit)
    }
  }, [])
  const pick = (field: HTMLInputElement) => {
    const file = field.files?.[0]
    const bad =
      file !== undefined &&
      !extensions.some((end) => file.name.toLowerCase().endsWith(end))
    setChosen(file?.name ?? null)
    setWrong(bad)
    setDismissed(error)
    field.setCustomValidity(bad ? wrongType : '')
    onPick?.(file === undefined || bad ? null : file)
  }
  const problem = wrong
    ? wrongType
    : error !== undefined && error !== dismissed
      ? error
      : undefined
  return { input, chosen, pick, problem }
}

function Problem({ id, children }: { id: string; children: string }) {
  return (
    <p
      id={id}
      role="alert"
      className="flex items-start gap-1 text-caption text-fg"
    >
      <Icon name="alert" className="mt-px size-4 shrink-0" />
      {children}
    </p>
  )
}

type FilePickerProps = {
  /** A neutral label when the export filename identifies a profile. */
  pickedLabel?: string
  name: string
  /** The field's name over it, or the id of the heading that already says
   * it (#2832). */
  label: string | { headingId: string }
  /** The input's `accept`. */
  accept: string
  /** The endings a right file has, lower case: `.zip`. */
  extensions: readonly string[]
  /** What the field says of a file of another kind. */
  wrongType: string
  copy: { pick: string; none: string; change: string }
  /** The server's refusal of this field's last post. */
  error?: string
  /** The file picked, of the right kind, or null (#645: the CSV mapper
   * reads its header). */
  onPick?: (file: File | null) => void
}

export function FilePicker({
  pickedLabel,
  name,
  label,
  accept,
  extensions,
  wrongType,
  copy,
  error,
  onPick,
}: FilePickerProps) {
  const id = useId()
  const { input, chosen, pick, problem } = usePicked({
    extensions,
    wrongType,
    error,
    onPick,
  })
  const problemId = `${id}-problema`
  const labelId = typeof label === 'string' ? `${id}-rotulo` : label.headingId
  return (
    <div className="flex flex-col gap-1.5">
      {typeof label === 'string' && (
        <label
          id={labelId}
          htmlFor={`${id}-arquivo`}
          className="text-control-s"
        >
          {label}
        </label>
      )}
      <label
        className={`flex min-h-16 cursor-pointer items-center gap-2.5 rounded-md bg-sunken px-3 py-2.5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-fg hover:border-fg ${
          problem
            ? 'border-2 border-fg'
            : 'border-(length:--border-width-stroke) border-line-strong'
        }`}
      >
        <Icon name="upload" className="size-6 shrink-0" />
        <span className="flex min-w-0 flex-col">
          <span className="text-title-s break-all">
            {chosen === null ? copy.pick : (pickedLabel ?? chosen)}
          </span>
          <span className="text-caption text-fg-2">
            {chosen === null ? copy.none : copy.change}
          </span>
        </span>
        <input
          ref={input}
          id={`${id}-arquivo`}
          type="file"
          name={name}
          required
          accept={accept}
          aria-labelledby={labelId}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? problemId : undefined}
          className="sr-only"
          onChange={(event) => pick(event.currentTarget)}
        />
      </label>
      {problem && <Problem id={problemId}>{problem}</Problem>}
    </div>
  )
}
