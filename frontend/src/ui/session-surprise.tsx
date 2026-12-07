import { buttonVariants } from './kit/button-variants'
import { ConfirmForm, type Confirm } from './session-tonight'
import { SURPRISE } from './session-tonight.copy'

/** A draw as the page has it (`SurpriseState`): the films drawn before
 * and the drawn film, null once "Outro" drew them all. */
export type Surprise = {
  after: readonly string[]
  draw: { film: string; title: string; left: number } | null
}

/** Surpreenda-me (#652), next to Hoje é este, for a Dono among the
 * Presentes: the link that draws a film from the Session's list; drawn,
 * the film with Confirmar (Hoje é este's, posted with `filme`), "Outro"
 * (the address carries every film drawn so far, so none repeats) and
 * "Deixa pra lá", which records nothing. `page` is the Session's page. */
export function SessionSurprise({
  page,
  surprise,
  confirm,
}: {
  page: string
  /** Null before the Dono asks. */
  surprise: Surprise | null
  confirm: Confirm
}) {
  const ask = `${page}?surpresa=sim`
  if (surprise === null)
    return (
      // A link, below Votar and Sugerir in weight (#934).
      <p>
        <a href={ask} className={buttonVariants({ variant: 'link' })}>
          {SURPRISE.ask}
        </a>
      </p>
    )
  const { draw, after } = surprise
  return (
    <section
      aria-labelledby="surpresa"
      className="flex flex-col gap-sm rounded-card border border-rule bg-surface p-xl"
    >
      <h2 id="surpresa" className="text-meta text-ink-2">
        {SURPRISE.heading}
      </h2>
      {draw === null ? (
        <p className="text-ink-2">{SURPRISE.done}</p>
      ) : (
        <>
          <p className="font-display text-step-title text-balance">
            {draw.title}
          </p>
          <p className="text-ink-2">{SURPRISE.how}</p>
          <ConfirmForm
            confirm={confirm}
            film={draw.film}
            label={SURPRISE.heading}
          />
        </>
      )}
      <p className="flex flex-wrap items-center gap-sm">
        {draw === null ? (
          <a href={ask} className={buttonVariants({ variant: 'option' })}>
            {SURPRISE.again}
          </a>
        ) : (
          draw.left > 0 && (
            <a
              href={`${page}?surpresa=${[...after, draw.film].join(',')}`}
              className={buttonVariants({ variant: 'option' })}
            >
              {SURPRISE.other}
            </a>
          )
        )}
        <a href={page} className="underline">
          {SURPRISE.drop}
        </a>
      </p>
    </section>
  )
}
