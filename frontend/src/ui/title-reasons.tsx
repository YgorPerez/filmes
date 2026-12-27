import {
  REASONS,
  splitReasons,
  type ReasonLine,
  type ReasonSection,
} from '@filmes/finder/title-page'
import { useId, type ReactNode } from 'react'
import { TitlesInItalics } from './ds/film-header'
import { InlineIcon } from './ds/icons'

// "Por que você vai gostar" and "Por que você pode não gostar" (#3825), on a
// title's page and on the title open in a Casa: each reason a sentence with
// her own numbers, three in sight and the rest folded.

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

const Source = ({ children }: { children: string }) => (
  <span className="block text-caption text-fg-2">
    {REASONS.source(children)}
  </span>
)

const Reason = ({ line: { text, source, details } }: { line: ReasonLine }) => (
  <li className="font-ui text-body-m text-pretty text-fg">
    <TitlesInItalics text={text} />
    {source && <Source>{source}</Source>}
    {details && (
      <details className="text-caption text-fg-2">
        <summary className="flex min-h-control w-fit cursor-pointer list-none items-center underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink [&::-webkit-details-marker]:hidden">
          {REASONS.details}
        </summary>
        <ul className="flex flex-col gap-1 border-l-2 border-line pl-2.5">
          {details.map((detail) => (
            <li key={`${detail.text}:${detail.source ?? ''}`}>
              <TitlesInItalics text={detail.text} />
              {detail.source && <Source>{detail.source}</Source>}
            </li>
          ))}
        </ul>
      </details>
    )}
  </li>
)

const reasonKey = (line: ReasonLine) => line.text

function Side({ section: { title, lines } }: { section: ReasonSection }) {
  const id = useId()
  const { shown, rest } = splitReasons(lines)
  const more = REASONS.more(rest.length)
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-title-m">
        {title}
      </h2>
      <ul aria-labelledby={id} className="flex flex-col gap-3">
        {shown.map((line) => (
          <Reason key={reasonKey(line)} line={line} />
        ))}
      </ul>
      {rest.length > 0 && (
        <Fold label={more}>
          <ul aria-label={more} className="mt-1.5 flex flex-col gap-3">
            {rest.map((line) => (
              <Reason key={reasonKey(line)} line={line} />
            ))}
          </ul>
        </Fold>
      )}
    </section>
  )
}

/** Her reasons for the title, then the ones against it. */
export const TitleReasons = ({
  sections,
}: {
  sections: readonly ReasonSection[]
}) => sections.map((section) => <Side key={section.title} section={section} />)
