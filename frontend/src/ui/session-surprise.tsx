import { AppLink } from '#/ui/app-link'
import { useRouter } from '@tanstack/react-router'
import { useId, useRef, type MouseEvent, type ReactNode } from 'react'
import { Sheet } from './ds/sheet'
import { Skeleton, SkeletonText } from './ds/skeleton'
import { buttonVariants } from './session-actions'
import { useHydrated } from './kit/mutation-submit'
import { FilmCover } from './session-marks'
import { ConfirmForm, type Confirm } from './session-tonight'
import { SURPRISE } from './session-tonight.copy'

/** A draw as the page has it (`SurpriseState`): the films drawn before
 * and the drawn film, null once "Outro" drew them all. `drawing`: the
 * next draw is on its way (#1041): the sheet keeps the last one, or its
 * skeleton on the first. */
export type Surprise = {
  after: readonly string[]
  draw: { film: string; title: string; left: number } | null
  drawing?: boolean
}

/** The first draw while it comes: the poster and the lines where they
 * will land. */
function DrawingSkeleton() {
  return (
    <div className="grid grid-cols-[96px_1fr] items-start gap-md">
      <Skeleton className="aspect-[2/3] w-full rounded-sm" />
      <div className="flex min-w-0 flex-col gap-xs">
        <SkeletonText width="70%" className="text-title-m" />
        <SkeletonText width="90%" />
        <SkeletonText width="60%" className="text-caption" />
      </div>
      <span className="sr-only">{SURPRISE.drawing}</span>
    </div>
  )
}

/** The drawn film as the Cartaz shows it: its poster and the title of
 * its section (its Motivo), null in "Outras escolhas". */
export type SurpriseLook = { poster: string | null; reason: string | null }

/** A link of the draw that, with the JavaScript, changes only the
 * address: the page draws in place, without reloading (#935). */
function InPlace({
  href,
  className,
  children,
}: {
  href: string
  className: string
  children: ReactNode
}) {
  const router = useRouter({ warn: false })
  // A tap while the page still hydrates is the browser's: the router
  // listens to the address only once its effects ran, and a navigate
  // before that changes the address and nothing else (the draw that never
  // opened, #1041).
  const hydrated = useHydrated()
  const go = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!router || !hydrated) return
    event.preventDefault()
    void router.navigate({ href, resetScroll: false })
  }
  return (
    <AppLink href={href} onClick={go} className={className}>
      {children}
    </AppLink>
  )
}

type DrawnProps = {
  page: string
  surprise: Surprise
  look: SurpriseLook | null
  confirm: Confirm
  heading: string
  /** In the sheet, whose header row says "Surpresa" next to the X
   * (#1423): no heading of its own. */
  inSheet: boolean
}

/** "Surpresa" over the draw on the page, before the JavaScript; in the
 * sheet, its header says it. */
function DrawnHeading({ id, hidden }: { id: string; hidden: boolean }) {
  if (hidden) return null
  return (
    <h2 id={id} className="text-caption text-fg-2">
      {SURPRISE.heading}
    </h2>
  )
}

/** The draw itself: the poster, the title, its Motivo, how the draw
 * weighs, "Hoje é este" (Hoje é este's Confirmar) with "Outro" beside it
 * (#1457); once "Outro" drew them all, "Sortear de novo". On the page,
 * "Deixa pra lá" too; in the sheet, its X is that way out, with Esc, so
 * the two never stand side by side (#1457). */
function Drawn({
  page,
  surprise: { draw, after, drawing = false },
  look,
  confirm,
  heading,
  inSheet,
}: DrawnProps) {
  const drop = inSheet ? null : (
    <InPlace href={page} className="underline">
      {SURPRISE.drop}
    </InPlace>
  )
  if (drawing && draw === null)
    return (
      <>
        <DrawnHeading id={heading} hidden={inSheet} />
        <DrawingSkeleton />
        {drop && <p>{drop}</p>}
      </>
    )
  if (draw === null)
    return (
      <>
        <DrawnHeading id={heading} hidden={inSheet} />
        <p className="text-fg-2">{SURPRISE.done}</p>
        <p className="flex flex-wrap items-center gap-sm">
          <InPlace
            href={`${page}?surpresa=sim`}
            className={buttonVariants({ variant: 'option' })}
          >
            {SURPRISE.again}
          </InPlace>
          {drop}
        </p>
      </>
    )
  return (
    <>
      <DrawnHeading id={heading} hidden={inSheet} />
      <DrawnFilm draw={draw} look={look} drawing={drawing} />
      <ConfirmForm
        confirm={confirm}
        film={draw.film}
        label={SURPRISE.heading}
        button={SURPRISE.accept}
        beside={
          draw.left > 0 && (
            <InPlace
              href={`${page}?surpresa=${[...after, draw.film].join(',')}`}
              className={buttonVariants({ variant: 'option' })}
            >
              {SURPRISE.other}
            </InPlace>
          )
        }
      />
      {drop && <p>{drop}</p>}
    </>
  )
}

/** The drawn film: its poster, its title, its Motivo and how the draw
 * weighs; faded while "Outro" brings the next. */
function DrawnFilm({
  draw,
  look,
  drawing,
}: {
  draw: NonNullable<Surprise['draw']>
  look: SurpriseLook | null
  drawing: boolean
}) {
  return (
    <div
      aria-busy={drawing || undefined}
      className={`grid grid-cols-[96px_1fr] items-start gap-md transition-opacity duration-(--duration-state) ${drawing ? 'opacity-50' : ''}`}
    >
      <FilmCover
        poster={look?.poster ?? null}
        title={draw.title}
        sizes="96px"
        load="priority"
        className="w-full"
      />
      <div className="flex min-w-0 flex-col gap-xs">
        <p className="text-title-m text-balance">{draw.title}</p>
        {look?.reason && <p className="text-fg">{look.reason}</p>}
        <p className="text-caption text-fg-2">{SURPRISE.how}</p>
      </div>
    </div>
  )
}

/** The drawn film in a sheet over the Cartaz once the JavaScript is in
 * (#935), the design system's (#1342), "Surpresa" in its header row next
 * to the X (#1423): Esc, Fechar, a tap outside and a drag down are "Deixa
 * pra lá", which the sheet no longer repeats as a link (#1457). */
function SurpriseSheet({
  page,
  children,
}: {
  page: string
  children: ReactNode
}) {
  const router = useRouter({ warn: false })
  const dropped = useRef(false)
  const drop = () => {
    if (dropped.current || !router) return
    dropped.current = true
    void router.navigate({ href: page, resetScroll: false })
  }
  return (
    <Sheet open onClose={drop} title={SURPRISE.heading}>
      <section className="flex flex-col gap-md">{children}</section>
    </Sheet>
  )
}

/** Surpreenda-me (#652), for a Dono among the Presentes: the link that
 * draws a film from the Session's list; drawn, the film with its poster
 * and Motivo, "Hoje é este" (Hoje é este's Confirmar, posted with
 * `filme`), "Outro" (the address carries every film drawn so far, so none
 * repeats) and "Deixa pra lá", which records nothing. With the JavaScript
 * the draw opens in a sheet without reloading the page (#935); before
 * it, in place on the page. `page` is the Session's page. */
export function SessionSurprise({
  page,
  surprise,
  look = null,
  confirm,
}: {
  page: string
  /** Null before the Dono asks. */
  surprise: Surprise | null
  look?: SurpriseLook | null
  confirm: Confirm
}) {
  const heading = useId()
  const hydrated = useHydrated()
  if (surprise === null)
    return (
      // A link, below Votar and Sugerir in weight (#934).
      <p>
        <InPlace
          href={`${page}?surpresa=sim`}
          className={buttonVariants({ variant: 'link' })}
        >
          {SURPRISE.ask}
        </InPlace>
      </p>
    )
  const drawn = (
    <Drawn
      page={page}
      surprise={surprise}
      look={look}
      confirm={confirm}
      heading={heading}
      inSheet={hydrated}
    />
  )
  if (hydrated) return <SurpriseSheet page={page}>{drawn}</SurpriseSheet>
  return (
    <section
      aria-labelledby={heading}
      className="flex flex-col gap-sm rounded-md border border-line bg-raised p-xl"
    >
      {drawn}
    </section>
  )
}
