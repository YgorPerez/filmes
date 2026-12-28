import {
  REASONS,
  splitReasons,
  type ReasonLine,
  type ReasonSection,
} from '@filmes/finder/title-reasons'
import type { ReasonSide } from '@filmes/finder/session-view'
import { useId, type ReactNode } from 'react'
import { InlineIcon } from './ds/icons'
import { ReasonCard } from './reason-card'

// "Por que você vai gostar" and "Por que você pode não gostar" (#3825), on a
// title's page and on the title open in a Casa: each reason a card
// (`reason-card.tsx`), three in sight and the rest folded.

function Fold({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group/fold">
      <summary className="flex min-h-control cursor-pointer list-none items-center gap-2 text-control-s text-fg select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden">
        <InlineIcon
          name="chevron"
          className="size-4 shrink-0 text-fg-2 transition-[rotate] group-open/fold:rotate-180 motion-reduce:transition-none"
        />
        {label}
      </summary>
      {children}
    </details>
  )
}

const reasonKey = (line: ReasonLine) => line.text

/** As many cards to a row as its column holds, whatever that is wide. */
const GRID = {
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 19rem), 1fr))',
}

/** The three that count most, named by the element `titled` is the id of,
 * and the rest in their fold. */
function Lines({
  lines,
  against,
  titled,
}: {
  lines: readonly ReasonLine[]
  against?: boolean | undefined
  titled: string
}) {
  const { shown, rest } = splitReasons(lines)
  const more = REASONS.more(rest.length)
  return (
    <>
      <ul aria-labelledby={titled} className="grid gap-3" style={GRID}>
        {shown.map((line) => (
          <ReasonCard key={reasonKey(line)} line={line} against={against} />
        ))}
      </ul>
      {rest.length > 0 && (
        <Fold label={more}>
          <ul aria-label={more} className="mt-1.5 grid gap-3" style={GRID}>
            {rest.map((line) => (
              <ReasonCard key={reasonKey(line)} line={line} against={against} />
            ))}
          </ul>
        </Fold>
      )}
    </>
  )
}

function Side({
  section: { title, against, lines },
  heading: Heading,
}: {
  section: ReasonSection
  heading: 'h2' | 'h3'
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <Heading
        id={id}
        className={Heading === 'h2' ? 'text-title-m' : 'text-title-s'}
      >
        {title}
      </Heading>
      <Lines lines={lines} against={against} titled={id} />
    </section>
  )
}

/** One Presente's reasons under her name, or alone with none. */
function PersonReasons({
  name,
  lines,
  against,
  titled,
}: ReasonSide['people'][number] & {
  against?: boolean | undefined
  titled: string
}) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      {name && (
        <p id={id} className="text-control-s font-semibold">
          {name}
        </p>
      )}
      <Lines
        lines={lines}
        against={against}
        titled={name ? `${titled} ${id}` : titled}
      />
    </div>
  )
}

/** Each Presente's reasons in the open row of the Cartaz (#3826). The row
 * needs no heading over the ones for the film (#1644): a screen reader
 * hears it, and the ones against say what they are. */
export function GroupReasons({ sides }: { sides: readonly ReasonSide[] }) {
  const base = useId()
  return sides.map(({ title, against, people }) => {
    const id = `${base}-${against ? 'against' : 'for'}`
    return (
      <section key={title} aria-labelledby={id} className="flex flex-col gap-3">
        <p id={id} className={against ? 'text-title-s' : 'sr-only'}>
          {title}
        </p>
        {people.map((person) => (
          <PersonReasons
            key={person.name ?? title}
            {...person}
            against={against}
            titled={id}
          />
        ))}
      </section>
    )
  })
}

/** Her reasons for the title, then the ones against it. */
export const TitleReasons = ({
  sections,
  heading = 'h2',
}: {
  sections: readonly ReasonSection[]
  heading?: 'h2' | 'h3'
}) =>
  sections.map((section) => (
    <Side key={section.title} section={section} heading={heading} />
  ))
