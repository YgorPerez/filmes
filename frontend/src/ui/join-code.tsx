import { useId } from 'react'
import { JOIN_CODE_ACTION, type JoinCodeRefusal } from '#/content/join-code'
import { buttonVariants } from './kit/button-variants'
import { FIELD } from './kit/field'
import { FieldLabel } from './kit/field-label'
import { PostForm } from './kit/post-form'
import { JOIN_CODE } from './join-code.copy'

// "Tenho um código" (#646): on a TV browser or a borrowed phone, the
// Session's six characters from under the Cartaz's QR instead of the long
// link. A plain form: it works before the JavaScript.

/** The field, with why the server sent the last code back. `page`: it is
 * the whole page (no link at all), so its title is the page's. */
export function JoinCodeForm({
  refusal,
  page = false,
}: {
  refusal?: JoinCodeRefusal
  page?: boolean
}) {
  const heading = useId()
  const problem = useId()
  const Title = page ? 'h1' : 'h2'
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-sm">
      <Title
        id={heading}
        className={`font-display ${page ? 'text-page-title' : 'text-step-title-small'}`}
      >
        {JOIN_CODE.title}
      </Title>
      <p className="max-w-[60ch] text-pretty text-ink-2">{JOIN_CODE.lead}</p>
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
                autoCorrect="off"
                spellCheck={false}
                aria-invalid={refusal ? true : undefined}
                aria-describedby={refusal ? problem : undefined}
                className={`${FIELD} max-w-[12ch] font-display text-page-title tracking-widest uppercase`}
              />
            </FieldLabel>
            <button
              type="submit"
              disabled={busy}
              className={buttonVariants({ className: 'self-start' })}
            >
              {busy ? JOIN_CODE.entering : JOIN_CODE.enter}
            </button>
          </>
        )}
      </PostForm>
    </section>
  )
}
