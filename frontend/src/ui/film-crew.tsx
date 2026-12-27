import {
  FULL_CREW,
  type CrewPerson,
  type CrewSection,
} from '@filmes/finder/full-crew'
import { useQuery } from '@tanstack/react-query'
import { Fragment, useState } from 'react'
import { AppLink, Button } from './ds/button'
import { Sheet } from './ds/sheet'
import { personHref } from './ficha-words'
import { Face } from './film-details'
import { ReadBody } from './film-fold-read'
import { fullCrewQuery } from './full-crew-query'
import { usePageClient } from './page-client'

// "Ver toda a equipe" (#3814), under the Ficha técnica: everyone who worked on the title, in a sheet, by department, each
// once with all her roles. The names and the photos load when it opens. Someone with a page links to it.

export function FullCrew({ film }: { film: string }) {
  const [open, setOpen] = useState(false)
  const read = useQuery(
    { ...fullCrewQuery(film), enabled: open },
    usePageClient(),
  )
  return (
    <>
      <Button
        variant="secondary"
        className="self-start"
        onClick={() => setOpen(true)}
      >
        {FULL_CREW.open}
      </Button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={FULL_CREW.title}
        size="tall"
      >
        <ReadBody failed={FULL_CREW.failed} read={read}>
          {(sections) => <Departments sections={sections} />}
        </ReadBody>
      </Sheet>
    </>
  )
}

function Departments({ sections }: { sections: readonly CrewSection[] }) {
  if (sections.length === 0)
    return <p className="text-body-m text-fg-2">{FULL_CREW.none}</p>
  return (
    <div className="flex flex-col gap-section">
      {sections.map(({ title, people }) => (
        <section key={title} aria-label={title}>
          <h3 className="pb-2 text-title-s">{title}</h3>
          <ul>
            {people.map((person) => (
              <Person key={person.key} person={person} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

/** The height a row counts for until it is drawn once. */
const FAR = { containIntrinsicHeight: 'auto 4.5rem' } as const

/** A row, not drawn while it is far from the screen: a big film has
 * hundreds. */
function Person({ person }: { person: CrewPerson }) {
  const { id, name, photo, jobs, jobParts } = person
  return (
    <li
      className="flex items-center gap-4 border-b border-line py-2 [content-visibility:auto]"
      style={FAR}
    >
      <Face member={{ name, photo: photo ?? null }} />
      <span className="flex min-w-0 flex-col">
        {id ? (
          <AppLink
            href={personHref(id)}
            className="tap-target text-body-m break-words text-fg underline decoration-line-strong underline-offset-4 hover:decoration-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          >
            {name}
          </AppLink>
        ) : (
          <span className="text-body-m break-words">{name}</span>
        )}
        <span className="text-caption break-words text-fg-2">
          {jobParts?.map(({ text, language }, n) => (
            <Fragment key={text}>
              {n > 0 && ', '}
              {language ? <span lang={language}>{text}</span> : text}
            </Fragment>
          )) ?? jobs}
        </span>
      </span>
    </li>
  )
}
