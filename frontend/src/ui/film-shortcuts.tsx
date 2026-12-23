import { type FilmSection, SECTION_IDS, sectionsOf } from './film-sections'
import { FILM_PAGE } from './film-declared'
import { scrollSheetTo } from './ds/sheet-behaviour'
import type { FilmPage } from '@filmes/engine'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'

// The shortcuts to the page's sections, after her actions: links on the film's page (#1175), buttons in the sheet.

const LINK = buttonClass({ variant: 'secondary', size: 'compact' })

function focusSection(button: HTMLButtonElement, section: FilmSection) {
  const target = button
    .closest('article')
    ?.querySelector<HTMLElement>('#' + SECTION_IDS[section])
  if (!target) return
  target.tabIndex = -1
  target.focus({ preventScroll: true })
  if (target.closest('[data-sheet-body]')) scrollSheetTo(target)
  else target.scrollIntoView()
}

/** After her actions (#2829): a shortcut to each section the page has, with the look of the app's tabs. They lead down the
 * page and hide none of it. */
export function FilmShortcuts({
  page,
  address,
}: {
  page: FilmPage
  address?: string
}) {
  // On the title's own page, each is a link to the section's address.
  const linked = address !== undefined
  const sections = sectionsOf(page)
  if (sections.length === 0) return null
  if (page.kind === 'film' && linked && !page.viewer) return null
  return (
    <nav aria-label={FILM_PAGE.shortcuts}>
      <ul className="flex flex-wrap gap-2">
        {sections.map((section) => (
          <li key={section}>
            {linked ? (
              <AppLink href={`#${SECTION_IDS[section]}`} className={LINK}>
                {FILM_PAGE.sections[section]}
              </AppLink>
            ) : (
              <Button
                type="button"
                variant="secondary"
                size="compact"
                onClick={(event) => focusSection(event.currentTarget, section)}
              >
                {FILM_PAGE.sections[section]}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </nav>
  )
}
