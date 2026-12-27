import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { confirmEpisodes } from '@filmes/finder/episode-marks'
import {
  PART_MARK,
  partPlace,
  partSeen,
  PART_WORDS,
  type Part,
} from '@filmes/finder/show-parts'
import { showActionSubmit } from '#/content/gallery'
import {
  PART_ACTIONS,
  SHOW_MARK_PATH,
  type ShowDone,
} from '#/content/person-action'
import { shortDate } from './dates'
import { Button } from './ds/button'
import { OptionsSheet } from './ds/card-menu'
import { FoldRow } from './ds/fold-row'
import { StarScale } from './ds/star-scale'
import { Stars } from './ds/stars'
import { MarkAction } from './episode-menu'
import { useEpisodeSubmit } from './episode-submit'
import { FILM_ACTIONS } from './film-declared'
import { usePageClient } from './page-client'
import { ValidatedForm } from './post-form'
import { personTarget } from './show-form'
import { showPartsQuery } from './show-parts-query'
import { UndoMarked } from './stale-sessions'

// The Partes of an anime (#4189), under a button beside its Temporadas: what the anime sites call each stretch of its
// Episódios. A part opens on what she does with it: go to its Episódios, mark them all, give it a Nota. They come after
// the page, since the map may ask TMDB, and a show with none, or whose parts did not come, has no button. While an anime
// of several Temporadas waits, which most often has parts, the button's place is kept so the cards under it stay.

type Marked = Extract<ShowDone, { kind: 'marked' }>

type PartsProps = {
  show: string
  /** How many Temporadas it has. */
  seasons: number
  person: string
  viewerName?: string
  watched: ReadonlySet<string>
  /** Her last marking, which the part it was of takes back. */
  done?: Marked
  /** Takes her to an Episódio's card. */
  go: (episode: string) => void
}

export function ShowParts({ go, ...props }: PartsProps) {
  const { show, person } = props
  const { data, isPending } = useQuery(
    showPartsQuery(show, person),
    usePageClient(),
  )
  const [open, setOpen] = useState(false)
  if (isPending && props.seasons > 1)
    return (
      <Button
        type="button"
        variant="secondary"
        className="invisible min-h-12 self-start"
        disabled
      >
        {PART_WORDS.title}
      </Button>
    )
  if (!data || data.parts.length === 0) return null
  const close = () => setOpen(false)
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        className="min-h-12 self-start"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        {PART_WORDS.title}
      </Button>
      <OptionsSheet open={open} onClose={close} title={PART_WORDS.title}>
        <ul className="flex flex-col">
          {data.parts.map((part, at) => (
            <li key={part.episodes[0]}>
              <PartRow
                {...props}
                part={part}
                rule={at > 0}
                go={() => {
                  close()
                  go(part.episodes[0]!)
                }}
              />
            </li>
          ))}
        </ul>
      </OptionsSheet>
    </>
  )
}

type PartProps = Omit<PartsProps, 'go'> & { part: Part }

function PartRow({
  part,
  rule,
  go,
  ...props
}: PartProps & { rule: boolean; go: () => void }) {
  return (
    <FoldRow
      name={`partes-${props.show}`}
      rule={rule}
      summary={
        <span className="flex min-w-0 flex-col gap-0.5 py-2.5">
          <span>{part.label}</span>
          <span className="text-caption text-fg-2">
            {partPlace(part, props.seasons)}
          </span>
          <span className="flex flex-wrap items-center gap-x-2 text-caption text-fg-2">
            {partSeen(part, props.watched)}
            {part.rating && <Stars rating={part.rating.value} />}
          </span>
        </span>
      }
    >
      <Button
        type="button"
        variant="secondary"
        className="min-h-12 w-full"
        aria-label={PART_WORDS.goLabel(part.label)}
        onClick={go}
      >
        {PART_WORDS.go}
      </Button>
      <PartMark part={part} {...props} />
      <PartRating part={part} {...props} />
    </FoldRow>
  )
}

/** Marks its Episódios, or takes back the mark that did. */
function PartMark({
  part,
  show,
  person,
  viewerName,
  watched,
  done,
}: PartProps) {
  const own = new Set(part.episodes)
  if (done?.episodes.length && done.episodes.every((e) => own.has(e)))
    return (
      <UndoMarked done={done} target={personTarget(person, 'titulo')}>
        {(busy) => (
          <MarkAction
            at={ALONE}
            words={PART_MARK}
            state={busy ? 'saving' : 'undo'}
            label={`${PART_MARK.undo}, ${part.label}`}
          />
        )}
      </UndoMarked>
    )
  const count = part.episodes.filter((e) => !watched.has(e)).length
  if (count === 0) return null
  return (
    <MarkPart
      part={part}
      show={show}
      person={person}
      question={
        count > 1 ? confirmEpisodes(viewerName ?? person, count) : undefined
      }
    />
  )
}

/** The undo asks nothing. */
const ALONE = { compact: false, asking: false, ask: () => undefined }

function MarkPart({
  part,
  show,
  person,
  question,
}: Pick<PartProps, 'part' | 'show' | 'person'> & { question?: string }) {
  const [asking, ask] = useState(false)
  const { saved, submit } = useEpisodeSubmit(() => ask(false))
  if (saved) return <a href={saved}>Marcação salva. Atualizar progresso</a>
  return (
    <ValidatedForm
      submit={submit}
      check={() => {
        if (!question || asking) return true
        ask(true)
        return false
      }}
      values={{
        ...personTarget(person, 'titulo').fields,
        serie: show,
        acao: PART_ACTIONS.mark,
        episodio: [...part.episodes],
      }}
      action={SHOW_MARK_PATH}
    >
      {(busy) => (
        <MarkAction
          at={{ compact: false, asking, ask }}
          words={PART_MARK}
          state={busy ? 'saving' : 'mark'}
          question={question}
          label={PART_WORDS.markLabel(part.label)}
        />
      )}
    </ValidatedForm>
  )
}

/** Her Nota of the part, in one tap, and what takes it out. */
function PartRating({ part, show, person }: PartProps) {
  const client = usePageClient()
  const { rating } = part
  const form = {
    action: SHOW_MARK_PATH,
    values: {
      ...personTarget(person, 'titulo').fields,
      serie: show,
      acao: PART_ACTIONS.rate,
      episodio: [...part.episodes],
    },
    submit: async (address: string, sent: FormData) => {
      const result = await showActionSubmit(address, sent)
      await client.invalidateQueries({
        queryKey: showPartsQuery(show, person).queryKey,
      })
      return result
    },
  }
  return (
    <div className="flex flex-col gap-1">
      <ValidatedForm {...form}>
        {(busy) => (
          <StarScale
            label={
              rating
                ? FILM_ACTIONS.ratingNow(rating.value, shortDate(rating.date))
                : PART_WORDS.yourRating
            }
            submit="nota"
            value={rating?.value ?? null}
            disabled={busy}
          />
        )}
      </ValidatedForm>
      {rating && (
        <ValidatedForm {...form}>
          {(busy) => (
            <Button
              type="submit"
              variant="quiet"
              disabled={busy}
              className="-ms-2"
            >
              {PART_WORDS.unrate}
            </Button>
          )}
        </ValidatedForm>
      )}
    </div>
  )
}
