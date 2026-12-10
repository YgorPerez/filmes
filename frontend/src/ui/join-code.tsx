import { useId } from 'react'
import { JOIN_CODE_ACTION, type JoinCodeRefusal } from '#/content/join-code'
import { buttonVariants } from './session-actions'
import { FIELD } from './kit/field'
import { FieldLabel } from './kit/field-label'
import { PostForm } from './kit/post-form'
import { JOIN_CODE } from './join-code.copy'
import { BusyLabel } from './kit/busy-label'

// "Tenho um código" (#646): on a TV browser or a borrowed phone, the
// Session's six characters from under the Cartaz's QR instead of the long
// link. A plain form: it works before the JavaScript. The field keeps one
// width, empty or with its error under it (#1357).

type JoinCodeFormProps = {
  refusal?: JoinCodeRefusal
  page?: boolean
}

/** The field, with why the server sent the last code back. `page`: it is
 * the whole page (no link at all), so its title is the page's. */
export function JoinCodeForm({ refusal, page = false }: JoinCodeFormProps) {
  const heading = useId()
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
      <PostForm
        action={JOIN_CODE_ACTION}
        label={JOIN_CODE.title}
        className="flex flex-col gap-md"
      >
        {(busy) => (
          <>
            <FieldLabel
              label={JOIN_CODE.label}
              hint={JOIN_CODE.hint}
              error={
                refusal && { id: problem, text: JOIN_CODE.refusals[refusal] }
              }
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
                aria-invalid={refusal ? true : undefined}
                aria-describedby={refusal ? problem : undefined}
                className={`${FIELD} w-[280px] max-w-full text-display font-stretch-condensed tracking-widest uppercase`}
              />
            </FieldLabel>
            <button
              type="submit"
              disabled={busy}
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
      </PostForm>
    </section>
  )
}
