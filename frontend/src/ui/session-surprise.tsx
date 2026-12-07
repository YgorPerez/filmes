import { useRouter } from '@tanstack/react-router'
import { useId, useRef, type MouseEvent, type ReactNode } from 'react'
import { buttonVariants } from './kit/button-variants'
import { useHydrated } from './kit/fetch-form'
import { FilmCover } from './kit/film-cover'
import { ConfirmForm, type Confirm } from './session-tonight'
import { SURPRISE } from './session-tonight.copy'

/** A draw as the page has it (`SurpriseState`): the films drawn before
 * and the drawn film, null once "Outro" drew them all. */
export type Surprise = {
  after: readonly string[]
  draw: { film: string; title: string; left: number } | null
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
  const go = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!router) return
    event.preventDefault()
    void router.navigate({ href, resetScroll: false })
  }
  return (
    <a href={href} onClick={go} className={className}>
      {children}
    </a>
  )
}

type DrawnProps = {
  page: string
  surprise: Surprise
  look: SurpriseLook | null
  confirm: Confirm
  heading: string
}

/** The draw itself: the poster, the title, its Motivo, how the draw
 * weighs, "Hoje é este" (Hoje é este's Confirmar), "Outro" and "Deixa pra
 * lá"; once "Outro" drew them all, "Sortear de novo". */
function Drawn({
  page,
  surprise: { draw, after },
  look,
  confirm,
  heading,
}: DrawnProps) {
  const ask = `${page}?surpresa=sim`
  return (
    <>
      <h2 id={heading} className="text-meta text-ink-2">
        {SURPRISE.heading}
      </h2>
      {draw === null ? (
        <p className="text-ink-2">{SURPRISE.done}</p>
      ) : (
        <div className="grid grid-cols-[96px_1fr] items-start gap-md">
          <FilmCover
            poster={look?.poster ?? null}
            title={draw.title}
            sizes="96px"
            load="priority"
            className="w-full"
          />
          <div className="flex min-w-0 flex-col gap-xs">
            <p className="font-display text-step-title text-balance">
              {draw.title}
            </p>
            {look?.reason && <p className="text-ink">{look.reason}</p>}
            <p className="text-meta text-ink-2">{SURPRISE.how}</p>
          </div>
        </div>
      )}
      {draw !== null && (
        <ConfirmForm
          confirm={confirm}
          film={draw.film}
          label={SURPRISE.heading}
          button={SURPRISE.accept}
        />
      )}
      <p className="flex flex-wrap items-center gap-sm">
        {draw === null ? (
          <InPlace href={ask} className={buttonVariants({ variant: 'option' })}>
            {SURPRISE.again}
          </InPlace>
        ) : (
          draw.left > 0 && (
            <InPlace
              href={`${page}?surpresa=${[...after, draw.film].join(',')}`}
              className={buttonVariants({ variant: 'option' })}
            >
              {SURPRISE.other}
            </InPlace>
          )
        )}
        <InPlace href={page} className="underline">
          {SURPRISE.drop}
        </InPlace>
      </p>
    </>
  )
}

/** The drawn film in a sheet over the Cartaz once the JavaScript is in
 * (#935): Esc is "Deixa pra lá". */
function SurpriseSheet({
  page,
  children,
  heading,
}: {
  page: string
  children: ReactNode
  heading: string
}) {
  const router = useRouter({ warn: false })
  const dropped = useRef(false)
  return (
    <dialog
      ref={(element) => {
        if (!element || element.open) return
        if (typeof element.showModal === 'function') element.showModal()
        else element.open = true
      }}
      aria-labelledby={heading}
      onClose={() => {
        if (dropped.current || !router) return
        dropped.current = true
        void router.navigate({ href: page, resetScroll: false })
      }}
      className="m-auto w-[min(520px,calc(100vw-32px))] rounded-card border border-rule bg-surface p-0 text-ink backdrop:bg-case/80"
    >
      <section className="flex flex-col gap-md p-xl max-[480px]:p-lg">
        {children}
      </section>
    </dialog>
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
    />
  )
  if (hydrated)
    return (
      <SurpriseSheet page={page} heading={heading}>
        {drawn}
      </SurpriseSheet>
    )
  return (
    <section
      aria-labelledby={heading}
      className="flex flex-col gap-sm rounded-card border border-rule bg-surface p-xl"
    >
      {drawn}
    </section>
  )
}
