import { joinCodeSubmit } from '#/content/link-mutations'
import { useEffect, useId, useState } from 'react'
import { JOIN_CODE_ACTION, type JoinCodeRefusal } from '#/content/join-code'
import { buttonVariants } from './session-actions'
import { FIELD } from './ds/field-class'
import { FieldLabel } from './ds/field-label'
import { ValidatedForm } from './post-form'
import { JOIN_CODE } from './join-code.copy'
import { BusyLabel } from './ds/busy-label'
import { useHydrated } from './mutation-submit'

// "Tenho um código" (#646): on a TV browser or a borrowed phone, the
// Session's six characters from under the Cartaz's QR instead of the long
// link. A plain form: it works before the JavaScript. The field keeps one
// width, empty or with its error under it (#1357).

type JoinCodeFormProps = {
  refusal?: JoinCodeRefusal
  /** With `espera`, the seconds the field stays off (#1425). */
  wait?: number
  page?: boolean
}

/** A minute, when the address does not say the wait. */
const MINUTE_S = 60

/** Whether the wait of `espera` still runs: on from the page's first
 * paint after the JavaScript, off when its seconds are up. Before the
 * JavaScript, never: a field left off would stay off, and the server
 * says the wait again anyway. */
function useWaiting(refusal: JoinCodeRefusal | undefined, wait?: number) {
  const hydrated = useHydrated()
  const [over, setOver] = useState(false)
  const seconds = refusal === 'espera' ? (wait ?? MINUTE_S) : 0
  useEffect(() => {
    if (seconds === 0) return
    const timer = window.setTimeout(() => setOver(true), seconds * 1000)
    return () => window.clearTimeout(timer)
  }, [seconds])
  return { waiting: hydrated && seconds > 0 && !over, over }
}

/** The field, with why the server sent the last code back. `page`: it is
 * the whole page (no link at all), so its title is the page's. */
export function JoinCodeForm({
  refusal,
  wait,
  page = false,
}: JoinCodeFormProps) {
  const heading = useId()
  // Too many wrong codes (#1425): the field and Entrar stay off for the
  // rest of the minute, and the words go once it is up.
  const { waiting, over } = useWaiting(refusal, wait)
  const said = refusal === 'espera' && over ? undefined : refusal
  const problem = useId()
  const Title = page ? 'h1' : 'h2'
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-sm">
      <Title
        id={heading}
        className={`${page ? 'text-display font-stretch-condensed' : 'text-title-s'}`}
      >
        {JOIN_CODE.title}
      </Title>
      <p className="max-w-[60ch] text-pretty text-fg-2">{JOIN_CODE.lead}</p>
      <ValidatedForm
        submit={joinCodeSubmit}
        action={JOIN_CODE_ACTION}
        label={JOIN_CODE.title}
        className="flex flex-col gap-md"
      >
        {(busy) => (
          <>
            <FieldLabel
              label={JOIN_CODE.label}
              hint={JOIN_CODE.hint}
              error={said && { id: problem, text: JOIN_CODE.refusals[said] }}
            >
              <input
                type="text"
                name="codigo"
                required
                maxLength={9}
                autoComplete="off"
                autoCapitalize="characters"
                inputMode="text"
                enterKeyHint="go"
                autoCorrect="off"
                spellCheck={false}
                disabled={waiting}
                aria-invalid={said ? true : undefined}
                aria-describedby={said ? problem : undefined}
                className={`${FIELD} w-[280px] max-w-full text-display font-stretch-condensed tracking-widest uppercase`}
              />
            </FieldLabel>
            <button
              type="submit"
              disabled={busy || waiting}
              className={buttonVariants({ className: 'self-start' })}
            >
              <BusyLabel
                busy={busy}
                label={JOIN_CODE.enter}
                pending={JOIN_CODE.entering}
              />
            </button>
          </>
        )}
      </ValidatedForm>
    </section>
  )
}
