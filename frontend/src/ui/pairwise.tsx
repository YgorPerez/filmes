import { pairwiseAnswerSubmit } from '#/content/link-mutations'
import { AppLink } from '#/ui/app-link'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { OPENING } from './page-skeleton'
import type { PairFilm, PairwisePage } from '#/platform/pairwise'
import { GroupPickQuestion } from './group-pick'
import { buttonVariants } from './session-actions'
import { ValidatedForm } from './post-form'
import { Alert } from './ds/status'
import { Notice } from './ds/notice'
import { GROUP_PICK } from './group-pick.copy'
import { PAIRWISE } from './pairwise.copy'
import { FilmCover } from './session-marks'
import { BusyLabel } from './ds/busy-label'

/** The link's address, carried by the answer's form. */
export type PairwiseLink = { session: string; token: string; person: string }

/** One of the pair: its tape and, under it, the title and year; a tap on
 * either chooses it. The poster is decorative, so the button's name is the
 * title. */
function Choice({
  film,
  busy,
  chosen,
  onChoose,
}: {
  film: PairFilm
  busy: boolean
  /** This one was tapped and its answer is on the way (#1084): it stays
   * lit while the other fades. */
  chosen: boolean
  onChoose: () => void
}) {
  return (
    <button
      type="submit"
      name="escolha"
      value={film.id}
      disabled={busy}
      onClick={onChoose}
      data-chosen={busy && chosen ? '' : undefined}
      className="flex min-h-[64px] cursor-pointer flex-col items-stretch gap-sm rounded-md border border-line bg-raised p-sm text-left text-control-m text-fg hover:border-fg active:border-fg disabled:cursor-default disabled:opacity-60 data-[chosen]:border-2 data-[chosen]:border-fg data-[chosen]:opacity-100"
    >
      <FilmCover
        poster={film.poster}
        title={film.title}
        sizes="(min-width: 560px) 210px, 45vw"
        load="eager"
        className="w-full"
      />
      <span className="text-balance">
        {PAIRWISE.film(film.title, film.year)}
      </span>
    </button>
  )
}

/** `/participar/perguntas`: the groups to pick first, when she has them
 * (`GroupPickQuestion`, #415); then one pair at a time, as a plain form to
 * `/participar/perguntas/enviar` (it works before the JavaScript; with it,
 * the answer goes by `fetch` and the next pair comes without a reload,
 * #240). After each answer the focus goes to the question's count, which a
 * screen reader hears; once she is done, to the thanks. `page` is null when
 * the engine could not ask; `failed` says the last answer was not kept. */
export function PairwiseQuestion(props: PairwiseProps) {
  const groups = props.page?.groups
  return groups ? (
    <GroupPickQuestion
      groups={groups}
      link={props.link}
      failed={props.failed}
      back={props.back}
      owner={props.owner}
      dona={props.dona}
    />
  ) : (
    <PairQuestion {...props} />
  )
}

type PairwiseProps = {
  page: PairwisePage | null
  link: PairwiseLink
  failed?: boolean
  back: string
  /** Who opened the Session: she decides whether the answers become
   * taste. */
  owner?: string | null
  /** She is a Dona: she decides herself whether her answers become taste,
   * so the page names no one else (#1214). */
  dona?: boolean
  /** Her Escolha de grupo was just kept (#1099). */
  kept?: boolean
}

/** No question left: thanks after the answers, or none to answer. */
function PairsDone({
  done,
  owner,
  dona,
  back,
  heading,
  kept,
}: {
  done: boolean
  owner: string | null
  dona: boolean
  back: string
  heading: RefObject<HTMLHeadingElement | null>
  kept: boolean
}) {
  return (
    <section aria-labelledby="pergunta" className="flex flex-col gap-lg">
      <h1
        id="pergunta"
        ref={heading}
        tabIndex={-1}
        className="text-display font-stretch-condensed text-balance"
      >
        {done ? PAIRWISE.doneTitle : PAIRWISE.noneTitle}
      </h1>
      {kept && <Notice tone="ok">{GROUP_PICK.kept}</Notice>}
      <p role="status" className="max-w-[60ch] text-pretty text-fg-2">
        {done ? PAIRWISE.done(owner, dona) : PAIRWISE.none}
      </p>
      <AppLink
        href={back}
        className={buttonVariants({ className: 'self-start' })}
      >
        {PAIRWISE.back}
      </AppLink>
    </section>
  )
}

/** The pair on the screen: where she is, the two films and Não vi. */
function PairFields({
  page,
  pair,
  busy,
  progress,
}: {
  page: PairwisePage
  pair: readonly [PairFilm, PairFilm]
  busy: boolean
  progress: RefObject<HTMLParagraphElement | null>
}) {
  // Which film she tapped: one form per pair, so it starts empty.
  const [chosen, setChosen] = useState<string | null>(null)
  return (
    <>
      <div className="flex flex-wrap items-baseline gap-x-sm text-caption text-fg-2">
        <p
          ref={progress}
          tabIndex={-1}
          aria-live="polite"
          className="font-bold text-fg tabular-nums"
        >
          {PAIRWISE.progress(page.answered + 1, page.total)}
        </p>
        <p>
          <BusyLabel
            busy={busy}
            label={PAIRWISE.canStop}
            pending={PAIRWISE.saving}
          />
        </p>
      </div>

      <div className="grid grid-cols-2 gap-md min-[560px]:max-w-[440px]">
        {pair.map((film) => (
          <Choice
            key={film.id}
            film={film}
            busy={busy}
            chosen={chosen === film.id}
            onChoose={() => setChosen(film.id)}
          />
        ))}
      </div>
      <button
        type="submit"
        name="escolha"
        value=""
        disabled={busy}
        className={buttonVariants({
          variant: 'option',
          className: 'self-start',
        })}
      >
        {PAIRWISE.skip}
      </button>
    </>
  )
}

/** After an answer, not when the page opens, the focus goes to where she
 * is, or to the thanks once no pair is left. */
function useAnswerFocus(answered: number, pair: PairwisePage['pair']) {
  const progress = useRef<HTMLParagraphElement>(null)
  const thanks = useRef<HTMLHeadingElement>(null)
  const first = useRef(answered)
  useEffect(() => {
    if (answered === first.current) return
    if (pair) progress.current?.focus()
    else thanks.current?.focus()
  }, [answered, pair])
  return { progress, thanks }
}

function PairQuestion({
  page,
  link,
  failed = false,
  back,
  owner = null,
  dona = false,
  kept = false,
}: PairwiseProps) {
  const pair = page?.pair ?? null
  const { progress, thanks } = useAnswerFocus(page?.answered ?? 0, pair)
  if (page !== null && pair === null)
    return (
      <PairsDone
        done={page.answered > 0}
        owner={owner}
        dona={dona}
        back={back}
        heading={thanks}
        kept={kept}
      />
    )
  return (
    <section aria-labelledby="pergunta" className="flex flex-col gap-lg">
      <h1
        id="pergunta"
        className="text-display font-stretch-condensed text-balance"
      >
        {PAIRWISE.title}
      </h1>
      {page === null || pair === null ? (
        <Alert>{PAIRWISE.unavailable}</Alert>
      ) : (
        <>
          <p className="max-w-[60ch] text-pretty text-fg-2">
            {PAIRWISE.lead(owner, dona)}
          </p>
          {kept && <Notice tone="ok">{GROUP_PICK.kept}</Notice>}
          {failed && <Alert>{PAIRWISE.failed}</Alert>}
          {/* One form per pair (#1037): the next pair never inherits the
              last one's post. */}
          <ValidatedForm
            submit={pairwiseAnswerSubmit}
            values={{
              sessao: link.session,
              chave: link.token,
              presente: link.person,
              a: pair[0].id,
              b: pair[1].id,
            }}
            key={`${pair[0].id}-${pair[1].id}`}
            action="/participar/perguntas/enviar"
            label={PAIRWISE.title}
            className="flex flex-col gap-md"
          >
            {(busy) => (
              <PairFields
                page={page}
                pair={pair}
                busy={busy}
                progress={progress}
              />
            )}
          </ValidatedForm>
        </>
      )}
      <AppLink href={back} className={buttonVariants({ variant: 'link' })}>
        {PAIRWISE.back}
      </AppLink>
    </section>
  )
}

/** `/participar/perguntas` while its pair comes (#1413): the progress
 * line, the two posters and the two buttons where they will land, so the
 * first question after the Escolha de grupo never opens on a blank page.
 * The reader hears it once, in the hidden line. */
export function PairwiseSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-lg">
      <p role="status" className="sr-only">
        {OPENING}
      </p>
      <SkeletonText width="45%" className="text-display" />
      <SkeletonText width="30%" className="text-caption" />
      <div className="grid grid-cols-2 gap-md min-[560px]:max-w-[440px]">
        <Skeleton className="aspect-[2/3] rounded-md" />
        <Skeleton className="aspect-[2/3] rounded-md" />
      </div>
      <div className="flex flex-wrap gap-md">
        <Skeleton className="h-11 w-32 rounded-md" />
        <Skeleton className="h-11 w-32 rounded-md" />
      </div>
    </div>
  )
}
