import { householdListSubmit } from '#/content/household-mutations'
import { linkListSubmit } from '#/content/household-mutations'
import { controlValues } from '#/content/form-fields'
import { useContext, useState, type MouseEvent, type ReactNode } from 'react'
import {
  householdListPath,
  LINK_LIST_PATH,
} from '#/content/household-list-form'
import type { WantedList } from '#/platform/household-list-wanted'
import { WANTED_COPY } from './household-list.copy'
import {
  CardWanted,
  InReplyForm,
  SheetWanted,
  type ListLink,
} from './household-list-wanted'
import { formButtonClass } from './ds/button-class'
import { InlineIcon as Icon } from './ds/icons'
import { MarkText, PRESSED_PILL } from './ds/option'
import { useMutationSubmit } from './mutation-submit'
import { PostAnswers, ValidatedForm } from './post-form'
import { PostFailed } from './ds/status'

// "Queremos ver" (#502): a pill per Casa that puts the film on its Lista da
// Casa or takes it off, pressed while the film is on it. On a Cartaz card
// for the Dono (the Session's Casa, else each of hers), and on the Link da
// Sessão's film sheet for a Presente of the Session's Casa. A plain POST
// that comes back to `back` before the JavaScript; with it, the page stays
// where it is and the pill flips once the server took it. A failure goes
// to the Casa's page, which says so.

/** The id of the form a Cartaz card's pill posts by, for `film` and the
 * Casa `household`: inside the Cartaz's reply form, the pill's own form
 * cannot nest (the browser drops it, and the pill would post the reply),
 * so the Cartaz puts it after the reply form (`CardWantedForms`) and the
 * pill's fields name it (`form`). */
const wantedFormId = (household: string, film: string) =>
  `lista-${household}-${film}`

type PillProps = {
  list: WantedList
  film: string
  back: string
  link?: ListLink
  one: boolean
}

type PillState = {
  on: boolean
  busy: boolean
  /** The form the fields post by, when it is not the one around them. */
  form?: string
  onPress?: (event: MouseEvent<HTMLButtonElement>) => void
}

/** The post's fields, hidden: what to do with which film, where to come
 * back, and the link's own when a Presente posts. */
const pillValues = ({ film, back, link }: PillProps, on: boolean) => ({
  acao: on ? 'tirar' : 'por',
  filme: film,
  volta: back,
  ...(link && {
    sessao: link.session,
    chave: link.token,
    presente: link.person,
  }),
})

function PillFields({
  on,
  busy,
  form,
  onPress,
  ...pill
}: PillProps & PillState) {
  return (
    <>
      <button
        ref={
          form
            ? (button) =>
                controlValues(pillValues(pill, on))(button?.form ?? null)
            : undefined
        }
        type="submit"
        form={form}
        disabled={busy}
        aria-pressed={on}
        aria-label={WANTED_COPY.toggleLabel(pill.list.name, on)}
        onClick={onPress}
        className={formButtonClass({
          variant: 'option',
          className: `gap-sm ${PRESSED_PILL}`,
        })}
      >
        {on && <Icon name="check" className="size-4 shrink-0" />}
        <MarkText>{WANTED_COPY.toggle(pill.list.name, pill.one)}</MarkText>
      </button>
    </>
  )
}

/** Whether the answer `to` took: the pill flips; a failure goes to the
 * Casa's page. */
const flipOn = (on: boolean, setOn: (on: boolean) => void) => (to: string) => {
  if (to.includes('lista=falha')) return false
  setOn(!on)
  return true
}

function Pill(props: PillProps) {
  const { list, film, link } = props
  const [on, setOn] = useState(() => list.films.includes(film))
  return (
    <PostAnswers onAnswer={flipOn(on, setOn)}>
      <ValidatedForm
        submit={link ? linkListSubmit : householdListSubmit}
        values={pillValues(props, on)}
        action={link ? LINK_LIST_PATH : householdListPath(list.household)}
        label={WANTED_COPY.toggleLabel(list.name, on)}
      >
        {(busy) => <PillFields {...props} on={on} busy={busy} />}
      </ValidatedForm>
    </PostAnswers>
  )
}

/** A Cartaz card's pill inside the reply form: its fields name the form
 * after it, and with the JavaScript the press posts that form by `fetch`. */
function ReplyPill(props: PillProps) {
  const { list, film } = props
  const [on, setOn] = useState(() => list.films.includes(film))
  const { send, busy, failed } = useMutationSubmit(flipOn(on, setOn))
  return (
    <span className="contents">
      <PostFailed failed={failed} />
      <PillFields
        {...props}
        on={on}
        busy={busy !== null}
        form={wantedFormId(list.household, film)}
        onPress={(event) => {
          const form = event.currentTarget.form
          if (!form) return
          event.preventDefault()
          send(form, event.currentTarget, householdListSubmit)
        }}
      />
    </span>
  )
}

/** The pills of `lists` for `film`; nothing without a list. */
export function WantedToggle({
  lists,
  film,
  back,
  link,
  className,
}: {
  lists: readonly WantedList[]
  film: string
  /** The page to come back to before the JavaScript. */
  back: string
  link?: ListLink
  className?: string
}): ReactNode {
  const inReply = useContext(InReplyForm)
  if (lists.length === 0) return null
  return (
    <div className={`flex flex-wrap gap-sm ${className ?? ''}`}>
      {lists.map((list) => {
        const pill = { list, film, back, link, one: lists.length === 1 }
        return inReply ? (
          <ReplyPill key={list.household} {...pill} />
        ) : (
          <Pill key={list.household} {...pill} />
        )
      })}
    </div>
  )
}

/** A Cartaz card's "Queremos ver", when its page gave lists. */
export function CardWantedToggle({
  film,
  className = 'col-span-2 min-[560px]:col-span-1 min-[560px]:col-start-2',
}: {
  film: string
  /** The grid cell; the film sheet's actions give none. */
  className?: string
}): ReactNode {
  const wanted = useContext(CardWanted)
  if (wanted === null) return null
  return (
    <WantedToggle
      lists={wanted.lists}
      film={film}
      back={wanted.back}
      className={className}
    />
  )
}

/** The film sheet's "Queremos ver", when its page gave a list. */
export function SheetWantedToggle({ film }: { film: string }): ReactNode {
  const wanted = useContext(SheetWanted)
  if (wanted === null) return null
  return (
    <WantedToggle
      lists={[wanted.list]}
      film={film}
      back={wanted.back}
      link={wanted.link}
      className="justify-center"
    />
  )
}

/** The forms the pills of a Cartaz in reply post by (`InReplyForm`), one
 * per film and list, after the reply form; empty, the fields are the
 * pills'. */
export function CardWantedForms({
  films,
}: {
  films: readonly string[]
}): ReactNode {
  const wanted = useContext(CardWanted)
  if (wanted === null) return null
  // One hidden box: each empty form, a flex item of the page, added one
  // of its gaps, a blank band under the Cartaz (#1298). The buttons find
  // their form by its id all the same.
  return (
    <div hidden>
      {wanted.lists.flatMap((list) =>
        films.map((film) => (
          <form
            key={wantedFormId(list.household, film)}
            id={wantedFormId(list.household, film)}
            method="post"
            action={householdListPath(list.household)}
          />
        )),
      )}
    </div>
  )
}
