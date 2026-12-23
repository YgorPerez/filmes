import { Input } from './shadcn/input'
import {
  personActionInput,
  personActionSubmit,
} from '#/content/people-mutations'
import { MutationForm } from '#/ui/post-form'
import {
  createContext,
  useContext,
  Fragment,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type Ref,
} from 'react'
import {
  formProblem,
  isPersonRefusal,
  type FieldProblem,
} from '#/content/person-action'
import { PERSON } from './account-labels'
import {
  useMutationSubmit,
  refusalOn,
  useRefusalInPlace,
} from './mutation-submit'
import { FieldLabel } from './ds/chip'
import { InlineIcon as Icon } from './ds/icons'
import { Alert, PlainNotice, PostFailed } from './ds/notice'
import { IconButton } from './ds/button'
import { FormButton as Button, ShadcnButton } from './shadcn/button'
import { CHOSEN_PART_LINE, CHOSEN_PART_TEXT } from './ds/option'
import { NativeSelect, NativeSelectOption } from './shadcn/native-select'

// The pieces the Pessoas screens share, and the other Dono screens with
// them: the alert and the notice, a section's card, the fields, the forms
// that post an action and their submit button. The alert and the notice
// are ds/status's; these screens take them from here with the rest of
// their parts, which keeps ds/status under fallow's coupling threshold
// (its fan-in at most the project's p95).

export { Alert, PlainNotice, PostFailed }

/** A section of the Pessoa's page: a card with its title. */
export function Section({
  id,
  title,
  lead,
  plain = false,
  titleHidden = false,
  children,
}: {
  id: string
  title: string
  lead?: string
  /** No card: a section inside a fold or another card, apart by its
   * heading and the space around it (#272). */
  plain?: boolean
  /** The heading for the screen reader only: the fold around the
   * section already shows its name (#1421). */
  titleHidden?: boolean
  children: ReactNode
}) {
  return (
    <section
      aria-labelledby={id}
      className={`flex flex-col gap-xl ${plain ? '' : 'rounded-card border border-rule bg-surface p-xl'}`}
    >
      <div className="flex flex-col gap-xs">
        <h2
          id={id}
          className={titleHidden ? 'sr-only' : 'font-display text-title-m'}
        >
          {title}
        </h2>
        {lead && <p className="text-meta text-ink-2">{lead}</p>}
      </div>
      {children}
    </section>
  )
}

/** The items of a section, one per row, or what to say when there are
 * none. */
export function Items({
  empty,
  children,
}: {
  empty: string
  children: ReactNode[]
}) {
  return children.length === 0 ? (
    <p className="text-ink-2">{empty}</p>
  ) : (
    <ul className="flex flex-col">{children}</ul>
  )
}

/** An item's row, for a list that draws its own `<li>` (#895). */
const ITEM_ROW =
  'flex scroll-mt-2xl flex-wrap items-start justify-between gap-sm border-rule py-sm not-first:border-t'

/** What goes in an item's row: the lines, then the actions. */
function ItemBody({
  children,
  actions,
}: {
  children: ReactNode
  actions?: ReactNode
}) {
  return (
    <>
      <div className="flex min-w-0 flex-1 basis-[240px] flex-col gap-0.5">
        {children}
      </div>
      {actions}
    </>
  )
}

export function Item({
  id,
  children,
  actions,
}: {
  /** For a link to the item (`#id`): an edit comes back to it (#330). */
  id?: string
  children: ReactNode
  actions?: ReactNode
}) {
  return (
    <li id={id} className={ITEM_ROW}>
      <ItemBody actions={actions}>{children}</ItemBody>
    </li>
  )
}

/** The line under an item: its parts joined by a middle dot. */
export function Meta({ parts }: { parts: readonly ReactNode[] }) {
  return (
    <span className="text-meta text-ink-2">
      {parts
        .filter((part) => part !== null && part !== false && part !== '')
        .map((part, index) => (
          <Fragment key={index}>
            {index > 0 && ' · '}
            {part}
          </Fragment>
        ))}
    </span>
  )
}

/** What the submit buttons of a form say while its post runs (they are
 * disabled then), null when none runs: `Submit` reads it. */
const Posting = createContext<string | null>(null)

/** After a post that went through: a form in a fold empties and the fold
 * closes, as a new page would have it, the focus on its summary. */
function settle(form: HTMLFormElement) {
  const fold = form.closest('details')
  if (!fold) return
  form.reset()
  fold.open = false
  fold.querySelector('summary')?.focus()
}

/** The `ActionForm` showing the refusal its post got (its id), null when
 * none does, and how a form says it: one alert at a time says what the
 * last post did. */
const RefusedIn = createContext<{
  form: string | null
  show: (form: string | null) => void
  /** Whose page: a refusal names her. */
  name: string
  /** What a form that went through does instead of going to the answer. */
  stay?: () => void
} | null>(null)

/** Who a refusal names outside a Pessoa's page. */
const NO_NAME = 'esta Pessoa'

/** The Pessoa's page's forms (`ActionForm`): the refusal one of them
 * shows in place hides the page's own notice and the refusals the others
 * showed before. `name` is hers, for the refusals. With `stay`, they sit on
 * another page than hers (her Perfil), which stays and reads itself again. */
export function ActionForms({
  name = NO_NAME,
  stay,
  children,
}: {
  name?: string
  stay?: () => void
  children: ReactNode
}) {
  const [form, show] = useState<string | null>(null)
  return (
    <RefusedIn.Provider value={{ form, show, name, stay }}>
      {children}
    </RefusedIn.Provider>
  )
}

/** True while an `ActionForm` shows its refusal in place: the notice or
 * refusal the page came with is no longer what the last post did. */
export const useRefusedInPlace = () =>
  (useContext(RefusedIn)?.form ?? null) !== null

/** The field of the `ActionForm` around that its action would refuse, and
 * what to say under it: `ActionTextField` and `SelectField` read it. */
const ProblemIn = createContext<FieldProblem | null>(null)

/** A field's `aria-invalid`, `aria-describedby` and the text under it, when
 * the form's problem is this field's (`name`). */
export function useFieldProblem(name: string) {
  const id = useId()
  const problem = useContext(ProblemIn)
  if (problem?.field !== name) return { error: undefined, aria: {} }
  return {
    error: { id, text: PERSON.fieldProblem(problem) },
    aria: { 'aria-invalid': true, 'aria-describedby': id } as const,
  }
}

/** The field a form would refuse, focused when it is marked. */
function useProblemFocus(initial: FieldProblem | null) {
  const [problem, setProblem] = useState<FieldProblem | null>(initial)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (!problem) return
    // A search field stands for the hidden one it fills (`TargetField`).
    const field =
      form.current?.querySelector(`[data-field="${problem.field}"]`) ??
      form.current?.elements.namedItem(problem.field)
    if (field instanceof HTMLElement) field.focus()
  }, [problem])
  return { form, problem, setProblem }
}

type ActionFormProps = {
  values?: Record<string, string | undefined>
  slug: string
  action: string
  label?: string
  className?: string
  busy?: string
  /** The field the server refused, when this form came back refused
   * from a plain post (#273): marked from the start. */
  problem?: FieldProblem | null
  /** After a post that went through, before the page reloads: an edit
   * closes (#330). */
  onDone?: () => void
  children: ReactNode
}

/** A form that posts one action to the Pessoa's route
 * (`platform/people.ts`, #235): a refusal shows here, over what was
 * typed; what went through reloads the page through the router. Its
 * submits say `busy` while the post runs. A field the action would refuse (`formProblem`) keeps the post: the field is marked,
 * says why under it and takes the focus (#268); typing clears it. */
export function ActionForm({
  values,
  slug,
  action,
  label,
  className,
  busy = PERSON.saving,
  problem: initialProblem = null,
  onDone,
  children,
}: ActionFormProps) {
  const id = useId()
  const shared = useContext(RefusedIn)
  const { refused, alert, onAnswer } = useRefusalInPlace(
    undefined,
    refusalOn(isPersonRefusal),
  )
  const {
    onSubmit,
    busy: running,
    failed,
  } = useMutationSubmit((to, form) => {
    const kept = onAnswer(to)
    shared?.show(kept ? id : null)
    if (kept) return true
    settle(form)
    onDone?.()
    shared?.stay?.()
    return shared?.stay !== undefined
  })
  const shown = shared === null || shared.form === id ? refused : undefined
  const { form, problem, setProblem } = useProblemFocus(initialProblem)
  return (
    <MutationForm
      submit={personActionSubmit}
      values={{ ...values, acao: action }}
      ref={form}

      action={`/pessoas/${encodeURIComponent(slug)}/acao`}
      aria-label={label}
      // `formProblem` says what is wrong in Portuguese, under the field: no
      // browser bubble in English (#1275).
      noValidate
      onSubmit={(event) => {
        const found = formProblem(
          personActionInput.read(new FormData(event.currentTarget)),
        )
        setProblem(found)
        if (found) event.preventDefault()
        else onSubmit(event)
      }}
      onInput={() => setProblem(null)}
      className={className ?? 'flex flex-col gap-xl'}
    >
      {shown && (
        <div ref={alert} className="basis-full">
          <Alert>{PERSON.refusals(shared?.name ?? NO_NAME)[shown]}</Alert>
        </div>
      )}
      <PostFailed failed={failed} />

      <ProblemIn.Provider value={problem}>
        <Posting.Provider value={running === null ? null : busy}>
          {children}
        </Posting.Provider>
      </ProblemIn.Provider>
    </MutationForm>
  )
}

type RemoveFormProps = {
  slug: string
  what: 'stated' | 'report' | 'veto' | 'seen'
  id: string
  label: string
  /** While it asks: its row hides what else it offers. */
  onAsking?: (asking: boolean) => void
  /** Whether it may ask now: an edit with changes elsewhere holds it. */
  mayAsk?: () => boolean
  /** A small text button, not the outlined one: a row of Você disse,
   * where every item carries it (#1456). The confirm keeps its look. */
  quiet?: boolean
}

/** "Tirar": takes one item out of her file. It asks first, in place
 * (#330): beside "Editar", a slip of the thumb would lose the item. */
export function RemoveForm({
  slug,
  what,
  id,
  label,
  onAsking,
  mayAsk = () => true,
  quiet = false,
}: RemoveFormProps) {
  const { asking, toggle, confirm, ask, keep } = useRemoveAsking(onAsking)
  return (
    <ActionForm
      values={{ tipo: what, id: id }}
      slug={slug}
      action="remover"
      className="flex shrink-0 flex-wrap gap-xs"
      busy={PERSON.removing}
    >
      {asking && (
        <p className="basis-full text-meta text-ink-2">
          {PERSON.removeWarning}
        </p>
      )}
      <RemoveButton
        asking={asking}
        quiet={quiet}
        label={label}
        askRef={ask}
        confirmRef={confirm}
        onAsk={() => {
          if (mayAsk()) toggle(true)
        }}
      />
      {asking && (
        <Button type="button" variant="link" onClick={keep}>
          {PERSON.removeKeep}
        </Button>
      )}
    </ActionForm>
  )
}

function RemoveButton({
  asking,
  quiet,
  label,
  askRef,
  confirmRef,
  onAsk,
}: {
  asking: boolean
  quiet: boolean
  label: string
  askRef: Ref<HTMLButtonElement>
  confirmRef: Ref<HTMLButtonElement>
  onAsk: () => void
}) {
  return !asking ? (
    <AskButton
      ref={askRef}
      quiet={quiet}
      label={PERSON.removeLabel(label)}
      onClick={onAsk}
    />
  ) : (
    <Submit
      ref={confirmRef}
      // The decisive step, in the commit look: no new colour, and not
      // the look of a marked option (#347).
      variant="commit"
      className=""
      aria-label={PERSON.removeSure(label)}
    >
      {PERSON.removeSureShort}
    </Submit>
  )
}

/** "Tirar" before it asks: outlined, or a row's quiet text button. */
function AskButton({
  ref,
  quiet,
  label,
  onClick,
}: {
  ref: Ref<HTMLButtonElement>
  quiet: boolean
  label: string
  onClick: () => void
}) {
  if (quiet)
    return (
      <ShadcnButton
        ref={ref}
        type="button"
        variant="quiet"
        aria-label={label}
        onClick={onClick}
      >
        {PERSON.remove}
      </ShadcnButton>
    )
  return (
    <Button
      ref={ref}
      type="button"
      variant="option"
      aria-label={label}
      onClick={onClick}
    >
      {PERSON.remove}
    </Button>
  )
}

/** Remover's question: the confirm takes the focus while it asks, and
 * Manter gives it back to Remover. */
function useRemoveAsking(onAsking: ((asking: boolean) => void) | undefined) {
  const [asking, setAsking] = useState(false)
  const toggle = (value: boolean) => {
    setAsking(value)
    onAsking?.(value)
  }
  const confirm = useRef<HTMLButtonElement>(null)
  const ask = useRef<HTMLButtonElement>(null)
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    if (asking) confirm.current?.focus()
    else if (asked) ask.current?.focus()
  }, [asking, asked])
  // Another form's post lets the question go (#347): the page comes back
  // with what that form did, not with this confirm still open.
  const letAskingGo = useEffectEvent(() => onAsking?.(false))
  useEffect(() => {
    if (!asking) return
    const letGo = (event: SubmitEvent) => {
      // Its own post went: what it is doing stays on screen.
      if (
        event.target instanceof Node &&
        confirm.current !== null &&
        event.target.contains(confirm.current)
      ) {
        document.removeEventListener('submit', letGo, true)
        return
      }
      setAsked(false)
      setAsking(false)
      letAskingGo()
    }
    document.addEventListener('submit', letGo, true)
    return () => document.removeEventListener('submit', letGo, true)
  }, [asking])
  const keep = () => {
    toggle(false)
    setAsked(true)
  }
  return { asking, toggle, confirm, ask, keep }
}

/** A form that opens on demand, as a `<details>`. */
export function Disclosure({
  id,
  summary,
  open,
  children,
}: {
  /** For a link to the fold (`#id`). */
  id?: string
  summary: string
  /** Open from the start: the form came back refused. */
  open?: boolean
  children: ReactNode
}) {
  return (
    <details
      id={id}
      open={open}
      className="scroll-mt-2xl rounded-field border border-rule"
    >
      <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-sm px-3 py-sm font-semibold select-none [&::-webkit-details-marker]:hidden">
        {summary}
        {/* The drawn chevron, turned up while open: the fold's state not by colour.
         * Only its own fold turns it: a group variant would match any open
         * fold around this one too. */}
        <Icon
          name="chevron"
          className="size-[18px] shrink-0 text-ink-2 transition-[rotate] motion-reduce:transition-none [details[open]>summary>&]:rotate-180"
        />
      </summary>
      <div className="border-t border-rule p-xl">{children}</div>
    </details>
  )
}

type ActionTextFieldProps = {
  name: string
  label: string
  hint?: string
  required?: boolean
  placeholder?: string
  pattern?: string
  type?: 'text' | 'number' | 'email'
  min?: number
  max?: number
  defaultValue?: string
  /** What a form outside `ActionForm` refused of this field (#347): said
   * under it, the field marked. */
  refusal?: string
  inputRef?: Ref<HTMLInputElement>
  onInput?: () => void
  /** False, the field is only typed in: a hidden field posts `name` from
   * it (the duration said as "1h40", #1424); a refusal of `name` is still
   * said under it. */
  posted?: boolean
}

export function ActionTextField({
  name,
  label,
  hint,
  required = false,
  placeholder,
  pattern,
  type = 'text',
  min,
  max,
  defaultValue,
  refusal,
  inputRef,
  onInput,
  posted = true,
}: ActionTextFieldProps) {
  const fromForm = useFieldProblem(name)
  const id = useId()
  const { error, aria } =
    refusal === undefined
      ? fromForm
      : {
          error: { id, text: refusal },
          aria: { 'aria-invalid': true, 'aria-describedby': id } as const,
        }
  return (
    <FieldLabel label={label} hint={hint} error={error}>
      <Input
        {...aria}
        ref={inputRef}
        onInput={onInput}
        type={type}
        min={min}
        max={max}
        name={posted ? name : undefined}
        required={required}
        placeholder={placeholder}
        pattern={pattern}
        defaultValue={defaultValue}
        autoComplete="off"
      />
    </FieldLabel>
  )
}

export function SelectField({
  name,
  label,
  hint,
  options,
  defaultValue,
  onChange,
}: {
  name: string
  label: string
  hint?: string
  options: readonly { value: string; label: string }[]
  defaultValue?: string
  /** A step was picked: the select itself (the elo's preview, #1300). */
  onChange?: (select: HTMLSelectElement) => void
}) {
  const { error, aria } = useFieldProblem(name)
  return (
    <FieldLabel label={label} hint={hint} error={error}>
      <NativeSelect
        {...aria}
        name={name}
        defaultValue={defaultValue}
        onChange={(event) => onChange?.(event.currentTarget)}
      >
        {options.map(({ value, label: text }) => (
          <NativeSelectOption key={value} value={value}>
            {text}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </FieldLabel>
  )
}

/** The submit of a form, with every Button prop (`disabled`...): an
 * option at the start of its line unless `variant` or `className` say
 * otherwise. In an `ActionForm` whose post runs, it is disabled and says
 * what the form is doing, in its name too. */
export function Submit({
  variant = 'option',
  className = 'self-start',
  disabled,
  children,
  'aria-label': label,
  ...props
}: Omit<ComponentProps<typeof Button>, 'type'>) {
  const posting = useContext(Posting)
  return (
    <Button
      type="submit"
      variant={variant}
      className={className}
      disabled={disabled === true || posting !== null}
      // While posting, its name is what it does, as its text says.
      aria-label={posting === null ? label : undefined}
      {...props}
    >
      {posting ?? children}
    </Button>
  )
}

/** The submit of a form that is one of a row of icons: it keeps its face while the form posts. */
export function IconSubmit(
  props: Omit<ComponentProps<typeof IconButton>, 'type' | 'disabled'>,
) {
  return (
    <IconButton
      type="submit"
      disabled={useContext(Posting) !== null}
      {...props}
    />
  )
}

// The tag beside the Dono's name, wherever the Pessoas are listed; inside a chosen Presente chip it takes the chip's
// ink (#1281).

export function OwnerTag() {
  return (
    <span
      className={`rounded-pill border border-rule px-2 py-0.5 font-display text-label text-ink-2 uppercase ${CHOSEN_PART_LINE} ${CHOSEN_PART_TEXT}`}
    >
      {PERSON.owner}
    </span>
  )
}
