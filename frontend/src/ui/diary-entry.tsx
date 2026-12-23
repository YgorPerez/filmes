import { useState, type ReactNode } from 'react'
import { DIARY, entryOrigin } from '@filmes/finder/diary'
import { brDay } from '#/content/form-fields'
import { historySubmit } from '#/content/lists'
import { titlePath } from '#/content/paths'
import {
  HISTORY_SEND_PATH,
  WATCH_TEXT_MAX,
  isHistoryRefusal,
  isHistoryWarning,
  type HistoryOrigin,
  type HistoryRefusal,
  type HistoryWarning,
} from '#/content/person-action'
import type { HistoryCard } from '#/platform/lists'
import { shortDate } from './dates'
import { AppLink, Button, BusyLabel } from './ds/button'
import { buttonClass } from './ds/button-class'
import { TextArea, TextField } from './ds/field'
import { Alert } from './ds/notice'
import { Option } from './ds/option'
import { Poster } from './ds/poster'
import { Sheet } from './ds/sheet'
import { StarScale } from './ds/star-scale'
import { Stars } from './ds/stars'
import { SpoilerFold } from './feed'
import { PostAnswers, ValidatedForm } from './post-form'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from './shadcn/collapsible'

// An entry of her Diário (#2983), in the sheet its poster opens: the day, where it came from, her Nota, what she wrote,
// and what she may do with it. A watch of the app has Editar (its day, Nota, "já tinha visto", "o que achou", spoiler
// and "só eu") and Apagar, which asks first; a watch her connected Trakt gave (#1745) has the same two, with only its
// day and Nota, and says the change goes to Trakt too; a Sessão's has Editar with only "só eu" (map #1740), never
// Apagar; another import's says where to change it. A refusal stays in the sheet, over the form as she left it.

type Said = { refusal?: HistoryRefusal; warning?: HistoryWarning }

/** What the answer's address says: why not, or what did not reach Trakt. */
function saidOf(to: string): Said {
  const { searchParams } = new URL(to, window.location.origin)
  const refusal = searchParams.get('erro')
  const warning = searchParams.get('aviso')
  return {
    ...(isHistoryRefusal(refusal) && { refusal }),
    ...(isHistoryWarning(warning) && { warning }),
  }
}

export function DiaryEntry({
  item,
  open,
  onClose,
  onPosted,
}: {
  item: HistoryCard
  open: boolean
  onClose: () => void
  /** A post went through: the pages are read again. */
  onPosted: () => void
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={item.year === null ? item.title : `${item.title} (${item.year})`}
    >
      <Entry key={item.id} item={item} onClose={onClose} onPosted={onPosted} />
    </Sheet>
  )
}

function Entry({
  item,
  onClose,
  onPosted,
}: {
  item: HistoryCard
  onClose: () => void
  onPosted: () => void
}) {
  const [said, setSaid] = useState<Said>({})
  const onAnswer = (to: string) => {
    const answer = saidOf(to)
    if (answer.refusal) {
      setSaid(answer)
      return true
    }
    onPosted()
    return () => (answer.warning ? setSaid(answer) : onClose())
  }
  // The change is made, and only Trakt is left to tell of: the entry as it was says nothing more.
  if (said.warning) return <Alert>{DIARY.warnings[said.warning]}</Alert>
  return (
    <div className="flex flex-col gap-4 pb-4 font-ui text-fg">
      {said.refusal && <Alert>{DIARY.refusals[said.refusal]}</Alert>}
      <div className="flex gap-4">
        <div className="w-24 shrink-0 self-start">
          <Poster src={item.poster} title={item.title} sizes="96px" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          {item.originalTitle !== null && (
            <p className="text-caption text-fg-2 italic">
              {item.originalTitle}
            </p>
          )}
          <Facts item={item} />
          <AppLink
            href={titlePath(item.film, item.kind)}
            className={buttonClass({ variant: 'quiet', className: '-ml-2' })}
          >
            {DIARY.openTitle}
          </AppLink>
        </div>
      </div>
      <Said item={item} />
      <PostAnswers onAnswer={onAnswer}>
        <OwnActions item={item} />
      </PostAnswers>
    </div>
  )
}

/** Her own watch's Editar and Apagar, or why she cannot change it. */
function OwnActions({ item }: { item: HistoryCard }) {
  const origin = entryOrigin(item.source.kind)
  if (!item.editable || origin === null)
    return (
      <p className="text-caption text-fg-2">
        {DIARY.readOnly(item.source.kind)}
      </p>
    )
  return (
    <div className="flex flex-wrap items-start gap-2">
      {origin === 'sessao' ? (
        <SessionFold item={item} />
      ) : (
        <>
          <EditFold item={item} origin={origin} />
          <RemoveFold item={item} origin={origin} />
        </>
      )}
    </div>
  )
}

/** The day, where it came from, her Nota, "revisto" and "só você". */
function Facts({ item }: { item: HistoryCard }) {
  return (
    <p className="flex flex-wrap gap-x-3 font-ui text-caption text-fg-2 tabular-nums">
      <span>{item.day === null ? 'sem data' : shortDate(item.day)}</span>
      <span>{DIARY.source(item.source.kind)}</span>
      {item.rating !== null && (
        <Stars rating={item.rating} className="font-semibold text-fg" />
      )}
      {item.rewatch && <span>{DIARY.rewatch}</span>}
      {item.visibility === 'private' && (
        <span className="rounded-xs bg-sunken px-1.5 font-semibold text-fg">
          {DIARY.onlyYou}
        </span>
      )}
      {item.hidden && (
        <span className="rounded-xs bg-sunken px-1.5 font-semibold text-fg">
          {DIARY.hidden}
        </span>
      )}
    </p>
  )
}

/** Her text's paragraphs, a blank line apart, each keyed by where it starts in the text. */
const paragraphsOf = (text: string) => {
  const out: { part: string; at: number }[] = []
  const gap = /\n\s*\n/g
  let at = 0
  for (const match of text.matchAll(gap)) {
    out.push({ part: text.slice(at, match.index), at })
    at = match.index + match[0].length
  }
  out.push({ part: text.slice(at), at })
  return out
}

/** What she wrote, a paragraph per blank line; folded with a Spoiler. */
function Said({ item }: { item: HistoryCard }) {
  if (item.text === null) return null
  const text = (
    <div className="flex flex-col gap-2 font-ui text-body-m text-pretty break-words whitespace-pre-line text-fg">
      {paragraphsOf(item.text).map(({ part, at }) => (
        <p key={at}>{part}</p>
      ))}
    </div>
  )
  if (!item.spoiler) return text
  return (
    <SpoilerFold
      className="font-ui text-body-m"
      summaryClassName="flex min-h-11 items-center text-fg-2 underline underline-offset-3"
    >
      {text}
    </SpoilerFold>
  )
}

/** The hidden fields every form of a watch sends. */
function Names({
  item,
  origin,
  action,
}: {
  item: HistoryCard
  origin: HistoryOrigin
  action: 'editar' | 'apagar'
}) {
  return (
    <>
      <input type="hidden" name="acao" value={action} />
      <input type="hidden" name="origem" value={origin} />
      <input type="hidden" name="id" value={item.id} />
    </>
  )
}

/** Editar or Apagar: the triggers stay side by side, and the open form
 * takes the whole width under them. */
function Fold({
  label,
  danger = false,
  children,
}: {
  label: string
  danger?: boolean
  children: ReactNode
}) {
  return (
    <Collapsible className="contents">
      <CollapsibleTrigger
        render={
          danger ? (
            <Button variant="remove" />
          ) : (
            <Button variant="quiet" className="-ml-2" />
          )
        }
      >
        {label}
      </CollapsibleTrigger>
      <CollapsibleContent className="order-last basis-full">
        {children}
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Editar: the watch's form, prefilled. */
function EditFold({
  item,
  origin,
}: {
  item: HistoryCard
  origin: HistoryOrigin
}) {
  const { edit } = DIARY
  const trakt = origin === 'trakt'
  return (
    <Fold label={edit.open}>
      <ValidatedForm
        submit={historySubmit}
        action={HISTORY_SEND_PATH}
        label={edit.title(item.title)}
        className="flex flex-col gap-3"
      >
        {(busy) => (
          <>
            <Names item={item} origin={origin} action="editar" />
            <DayFields day={item.day} forgot={!trakt} />
            <StarScale
              name="nota"
              label={edit.rating}
              defaultValue={
                item.rating === null ? null : Math.round(item.rating)
              }
              none={edit.noRating}
            />
            {trakt ? (
              <p className="text-caption text-fg-2">{edit.traktHint}</p>
            ) : (
              <AppFields item={item} />
            )}
            <div>
              <Button type="submit" disabled={busy} variant="secondary">
                <BusyLabel
                  busy={busy}
                  label={edit.save}
                  pending={edit.saving}
                />
              </Button>
            </div>
          </>
        )}
      </ValidatedForm>
    </Fold>
  )
}

/** The watch's day and, but on a Trakt watch, "não lembro". */
function DayFields({ day, forgot }: { day: string | null; forgot: boolean }) {
  const { edit } = DIARY
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="min-w-0 flex-1 basis-[200px]">
        <TextField
          name="dia"
          label={edit.day}
          hint={edit.dayHint}
          inputMode="numeric"
          autoComplete="off"
          placeholder={edit.dayFormat}
          pattern="\d{1,2}/\d{1,2}/\d{4}"
          defaultValue={day === null ? '' : brDay(day)}
        />
      </div>
      {forgot && (
        <Option name="nao-lembro" defaultChecked={day === null}>
          {edit.forgot}
        </Option>
      )}
    </div>
  )
}

/** What only a watch of the app holds: "já tinha visto", "o que achou", its spoiler and "só eu". */
function AppFields({ item }: { item: HistoryCard }) {
  const { edit } = DIARY
  return (
    <>
      <div className="self-start">
        <Option name="revisto" defaultChecked={item.rewatch}>
          {edit.rewatch}
        </Option>
      </div>
      <TextArea
        name="achou"
        rows={3}
        maxLength={WATCH_TEXT_MAX}
        label={edit.text}
        hint={edit.textHint}
        defaultValue={item.text ?? ''}
      />
      <div className="flex flex-wrap gap-2">
        <Option name="spoiler" defaultChecked={item.spoiler}>
          {edit.spoiler}
        </Option>
        <Option name="so-eu" defaultChecked={item.visibility === 'private'}>
          {edit.onlyMe}
        </Option>
      </div>
      <p className="text-caption text-fg-2">{edit.onlyMeHint}</p>
    </>
  )
}

/** A Sessão's watch: only "só eu" (map #1740), kept in her file, never in the Sessão's. */
function SessionFold({ item }: { item: HistoryCard }) {
  const { edit } = DIARY
  return (
    <Fold label={edit.open}>
      <ValidatedForm
        submit={historySubmit}
        action={HISTORY_SEND_PATH}
        label={edit.title(item.title)}
        className="flex flex-col gap-3"
      >
        {(busy) => (
          <>
            <Names item={item} origin="sessao" action="editar" />
            <div className="self-start">
              <Option
                name="so-eu"
                defaultChecked={item.visibility === 'private'}
              >
                {edit.onlyMe}
              </Option>
            </div>
            <p className="text-caption text-fg-2">{edit.sessionHint}</p>
            <div>
              <Button type="submit" disabled={busy} variant="secondary">
                <BusyLabel
                  busy={busy}
                  label={edit.save}
                  pending={edit.saving}
                />
              </Button>
            </div>
          </>
        )}
      </ValidatedForm>
    </Fold>
  )
}

/** Apagar: opening the fold is the question, its button the yes. */
function RemoveFold({
  item,
  origin,
}: {
  item: HistoryCard
  origin: HistoryOrigin
}) {
  const { remove } = DIARY
  return (
    <Fold label={remove.open} danger>
      <ValidatedForm
        submit={historySubmit}
        action={HISTORY_SEND_PATH}
        label={remove.open}
        className="flex flex-col gap-2"
      >
        {(busy) => (
          <>
            <Names item={item} origin={origin} action="apagar" />
            <p className="text-body-m text-fg">
              {origin === 'trakt' ? remove.confirmTrakt : remove.confirm}
            </p>
            <div>
              <Button type="submit" disabled={busy} variant="danger">
                <BusyLabel
                  busy={busy}
                  label={remove.button}
                  pending={remove.pending}
                />
              </Button>
            </div>
          </>
        )}
      </ValidatedForm>
    </Fold>
  )
}
