import {
  departments,
  FULL_CREW,
  type CrewPerson,
  type CrewSection,
} from '@filmes/finder/full-crew'
import { useQuery } from '@tanstack/react-query'
import { Fragment, useEffect, useRef, useState, type RefObject } from 'react'
import { Button } from './ds/button'
import { fadeOf, useHiddenEdges } from './ds/hidden-edges'
import { PersonPortrait, PersonWords } from './ds/person-portrait'
import { Sheet } from './ds/sheet'
import { scrollSheetTo } from './ds/sheet-behaviour'
import { personHref } from './ficha-words'
import { ReadBody } from './film-fold-read'
import { fullCrewQuery } from './full-crew-query'
import { usePageClient } from './page-client'

// "Ver toda a equipe" (#3814, #4525), under the Ficha técnica: everyone who worked on the title, in a sheet, by
// department, each once with all her roles: the portraits, then the names of whoever has no photo. The list loads when
// it opens, and a photo when it comes near the screen. Someone with a page links to it.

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

/** The departments, as chips over the list: one leads to its department, and
 * the one she is at is marked. */
function Departments({ sections }: { sections: readonly CrewSection[] }) {
  const list = useRef<HTMLDivElement>(null)
  const { current, lead } = useCurrentSection(list)
  if (sections.length === 0)
    return <p className="text-body-m text-fg-2">{FULL_CREW.none}</p>
  return (
    <>
      {sections.length > 1 && (
        <Chips
          titles={sections.map(({ title }) => title)}
          current={current}
          lead={lead}
        />
      )}
      <div ref={list} className="flex flex-col gap-section">
        {departments(sections).map(({ title, faces, names }) => (
          <section key={title} aria-label={title} style={UNDER_CHIPS}>
            <h3 tabIndex={-1} className="pb-2 text-title-s outline-none">
              {title}
            </h3>
            {faces.length > 0 && (
              <ul className="-mx-1 grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-1 gap-y-2">
                {faces.map((person) => (
                  <li key={person.key} className={FAR} style={FACE}>
                    <PersonPortrait
                      {...shown(person)}
                      photo={person.photo}
                      sizes="128px"
                    />
                  </li>
                ))}
              </ul>
            )}
            {names.length > 0 && (
              <ul className="-mx-1 grid gap-x-3 pt-2" style={NAMES}>
                {names.map((person) => (
                  <li key={person.key} className={FAR} style={NAME}>
                    <PersonWords {...shown(person)} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </>
  )
}

/** A department stops under the chips. In the style: the title page's tabs give
 * every piece in them a room of their own. */
const UNDER_CHIPS = { scrollMarginTop: '4.75rem' } as const

/** Someone is not drawn while she is far from the screen: a big film has
 * hundreds. The padding is the focus ring's room, which would be cut. */
const FAR = 'min-w-0 p-1 [content-visibility:auto]'
/** The height each counts for until it is drawn once. */
const FACE = { containIntrinsicHeight: 'auto 13rem' } as const
const NAMES = {
  gridTemplateColumns: 'repeat(auto-fill, minmax(10rem, 1fr))',
}
const NAME = { containIntrinsicHeight: 'auto 3rem' } as const

const shown = ({ id, name, jobs, jobParts }: CrewPerson) => ({
  name,
  href: id && personHref(id),
  detail:
    jobParts?.map(({ text, language }, n) => (
      <Fragment key={text}>
        {n > 0 && ', '}
        {language ? <span lang={language}>{text}</span> : text}
      </Fragment>
    )) ?? jobs,
})

/** Scrolls the sheet to `section`, and says where that left it. */
function goTo(section: HTMLElement) {
  scrollSheetTo(section)
  const top = section.closest('[data-sheet-body]')?.scrollTop ?? 0
  return { section, top }
}

/** Which of the sections in `list` she is at, as the sheet scrolls. */
function useCurrentSection(list: RefObject<HTMLElement | null>) {
  const [current, setCurrent] = useState(0)
  /** Where the last chip left the sheet: its section is the current one there,
   * though the last ones are too short to reach the top. */
  const led = useRef<{ section: HTMLElement; top: number }>(undefined)
  useEffect(() => {
    const body = list.current?.closest<HTMLElement>('[data-sheet-body]')
    if (!list.current || !body) return
    const read = () => {
      const { scrollTop, scrollHeight, clientHeight } = body
      if (
        led.current !== undefined &&
        Math.abs(scrollTop - led.current.top) <= 1
      )
        return
      led.current = undefined
      const sections = [...(list.current?.children ?? [])]
      const top = body.getBoundingClientRect().top
      const at = sections.findLastIndex(
        (section) =>
          section.getBoundingClientRect().top - top <=
          Number.parseFloat(getComputedStyle(section).scrollMarginTop) + 1,
      )
      const ends = scrollTop > 0 && scrollTop + clientHeight >= scrollHeight - 1
      setCurrent(ends ? sections.length - 1 : Math.max(0, at))
    }
    // People drawn for the first time take their own height, and move the
    // section she was led to.
    const resize = new ResizeObserver(() => {
      if (led.current) led.current = goTo(led.current.section)
    })
    resize.observe(list.current)
    body.addEventListener('scroll', read, { passive: true })
    return () => {
      resize.disconnect()
      body.removeEventListener('scroll', read)
    }
  }, [list])
  const lead = (at: number) => {
    const section = list.current?.children[at] as HTMLElement | undefined
    if (!section) return
    led.current = goTo(section)
    setCurrent(at)
    // Tab goes on from the department.
    section.querySelector('h3')?.focus({ preventScroll: true })
  }
  return { current, lead }
}

function Chips({
  titles,
  current,
  lead,
}: {
  titles: readonly string[]
  current: number
  lead: (at: number) => void
}) {
  const { ref, edges } = useHiddenEdges<HTMLDivElement>(true)
  // The current one in the middle, so that the next ones are in reach.
  useEffect(() => {
    const row = ref.current
    const chip = row?.children[current]
    if (!row || !chip) return
    const [room, box] = [row, chip].map((each) => each.getBoundingClientRect())
    row.scrollLeft +=
      box!.left + box!.width / 2 - (room!.left + room!.width / 2)
  }, [ref, current])
  return (
    <nav
      aria-label={FULL_CREW.departments}
      className="sticky -top-4.5 z-5 -mx-4 -mt-4.5 mb-4 border-b border-line bg-raised"
    >
      <div
        ref={ref}
        style={fadeOf(edges, '1.5rem')}
        className="flex gap-2 overflow-x-auto px-4 pt-2.5 pb-2 [scrollbar-width:none]"
      >
        {titles.map((title, at) => (
          <Button
            key={title}
            variant="choice"
            size="compact"
            aria-pressed={at === current}
            className="shrink-0"
            onClick={() => lead(at)}
          >
            {title}
          </Button>
        ))}
      </div>
    </nav>
  )
}
