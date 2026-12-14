import { useLayoutEffect,useImperativeHandle,useRef,type Ref,type ComponentProps,createContext, useContext, useState, type ReactNode } from 'react'
import { useMutationSubmit, type Answered } from './mutation-submit'
import { Alert, PostFailed } from './ds/status'

type OnAnswer = (to: string, form: HTMLFormElement) => Answered

const PostAnswer = createContext<OnAnswer | undefined>(undefined)

/** What the screen does with the answer of each `ValidatedForm` in `children`,
 * as `useMutationSubmit`'s `onAnswer` (`usePostedFeedback`); without it, the
 * page goes to the answer. */
export function PostAnswers({
  onAnswer,
  children,
}: {
  onAnswer: OnAnswer
  children: ReactNode
}) {
  return <PostAnswer.Provider value={onAnswer}>{children}</PostAnswer.Provider>
}

/** The field the browser would have stopped on, and what to say of it in
 * Portuguese (#1275). */
type InvalidField = { name: string; label: string; text: string }

type Checked = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

const checkable = (el: Element): el is Checked =>
  el instanceof HTMLInputElement ||
  el instanceof HTMLSelectElement ||
  el instanceof HTMLTextAreaElement

/** What a field's `validity` says, in Portuguese and how to fix it. */
function invalidText(el: Checked): string {
  const { validity } = el
  const input = el instanceof HTMLInputElement ? el : null
  // The page's own message, already in Portuguese (`setCustomValidity`).
  if (validity.customError) return el.validationMessage
  if (validity.valueMissing) {
    if (input?.type === 'file') return 'Escolha um arquivo.'
    if (input?.type === 'checkbox' || input?.type === 'radio')
      return 'Escolha uma das opções.'
    return 'Falta preencher este campo.'
  }
  if (validity.typeMismatch && input?.type === 'email')
    return 'Confira o e-mail: ele tem a forma nome@exemplo.com.'
  if (validity.rangeUnderflow || validity.rangeOverflow || validity.badInput)
    return input?.min && input.max
      ? `Use um número de ${input.min} a ${input.max}.`
      : 'Use um número.'
  if (validity.tooLong) return 'O texto passou do tamanho.'
  return 'Confira o que foi escrito neste campo.'
}

/** The name a field is read by: its label, else its `aria-label`. */
const labelOf = (el: Checked) =>
  (el.labels?.[0]?.textContent ?? el.getAttribute('aria-label') ?? '').trim()

/** The first field of `form` the browser would stop on, or null. */
function firstInvalid(form: HTMLFormElement): Checked | null {
  for (const el of Array.from(form.elements))
    if (checkable(el) && el.willValidate && !el.validity.valid) return el
  return null
}

/** A `<form method="post">` to `action` (multipart when it sends a file)
 * that posts by `fetch` once the JavaScript is in. `children` see whether
 * its post is running, to disable its buttons and say what it does; a
 * post that got no answer says so over them. The form never takes the
 * browser's bubble, which speaks English (`noValidate`, #1236, #1275): a
 * field the browser would stop on stops the post, takes the focus and is
 * said in Portuguese, under it when `children` read it (`said`, with
 * `fieldMessages`), over them otherwise. `check` says the form's own
 * problems first, without the post, when it returns false. */
export function ValidatedForm({
  action,
  values,
  label,
  className,
  upload = false,
  check,
  fieldMessages = false,
  children,
}: {
  action: string
  values?: Values
  label?: string
  className?: string
  upload?: boolean
  check?: (form: HTMLFormElement) => boolean
  /** `children` say the stopped field's text under it, by `said`. */
  fieldMessages?: boolean
  children: (
    busy: boolean,
    said: (name: string) => string | undefined,
  ) => ReactNode
}) {
  const { onSubmit, busy, failed } = useMutationSubmit(useContext(PostAnswer))
  const [invalid, setInvalid] = useState<InvalidField | null>(null)
  const said = (name: string) =>
    invalid?.name === name ? invalid.text : undefined
  return (
    <form
      ref={useFormValues(values)}
      method="post"
      action={action}
      encType={upload ? 'multipart/form-data' : undefined}
      aria-label={label}
      noValidate
      onSubmit={(event) => {
        const form = event.currentTarget
        if (check && !check(form)) {
          event.preventDefault()
          return
        }
        const stopped = firstInvalid(form)
        setInvalid(
          stopped && {
            name: stopped.name,
            label: labelOf(stopped),
            text: invalidText(stopped),
          },
        )
        if (stopped) {
          event.preventDefault()
          stopped.focus()
          return
        }
        onSubmit(event)
      }}
      onInput={() => setInvalid(null)}
      onChange={() => setInvalid(null)}
      className={className}
    >
      <PostFailed failed={failed} />
      {invalid && !fieldMessages && (
        <Alert>
          {invalid.label ? `${invalid.label}: ${invalid.text}` : invalid.text}
        </Alert>
      )}
      {children(busy !== null, said)}
    </form>
  )
}


/** Forms with custom controls can handle a submit locally. Anything left
 * unhandled uses the same navigation, cache invalidation and error UI. */
export function MutationForm({children,onSubmit,values,ref,...props}: ComponentProps<'form'> & {values?:Values}){
  const mutation=useMutationSubmit(useContext(PostAnswer))
  return <form {...props} ref={useFormValues(values,ref)} method="post" onSubmit={event=>{
    onSubmit?.(event)
    if(!event.defaultPrevented) mutation.onSubmit(event)
  }}>
    <PostFailed failed={mutation.failed}/>
    {children}
  </form>
}


type Values = Record<string, string | number | undefined | null | readonly string[]>

/** Append state at collection time, including when a live preview reads the
 * controls before submission. React cleans up the previous render's listener. */
function useFormValues(values?:Values,ref?:Ref<HTMLFormElement>){
  const element=useRef<HTMLFormElement>(null)
  useLayoutEffect(()=>{
    const form=element.current
    if(!form || !values)return
    const add=({formData}:FormDataEvent)=>{
      for(const [name,value] of Object.entries(values)){
        if(value==null)continue
        if(typeof value==='object')for(const entry of value)formData.append(name,entry)
        else formData.append(name,String(value))
      }
    }
    form.addEventListener('formdata',add)
    return ()=>form.removeEventListener('formdata',add)
  },[values])
  // The parent reads the initial values here. A change to the values must
  // not reattach its ref and restart that read.
  useImperativeHandle(ref,()=>element.current!,[])
  return element
}
