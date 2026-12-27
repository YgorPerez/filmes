import type { ComponentType, ReactNode } from 'react'
import { PRIVACY_EMAIL } from '#/content/terms'
import { cx } from './ds/cx'
import { PageHeader } from './ds/page-header'
import { BESIDE, COLUMN, FRAME, LEVEL, STAYS } from './ds/page-title'
import type { ScreenBack } from './ds/screen-back'
import { OutsideShell } from './outside-shell'
import { longDate } from './dates'

// The layout the Termos de uso (#2533) and the privacy policy (#2532) share, inside the light `OutsideShell`: for
// a Dono the way back to Você (#2837), the title, the version in force and the day it took effect, then one numbered section after another, with
// the list of them beside the text on a desktop (#2962).

export const LEGAL_LINK =
  'text-fg underline underline-offset-3 hover:text-fg-2 tap-target'

export function PrivacyMail() {
  return (
    <a href={`mailto:${PRIVACY_EMAIL}`} className={LEGAL_LINK}>
      {PRIVACY_EMAIL}
    </a>
  )
}

/** The page's sections in order, each its title and its text. The page
 * numbers them. */
export type LegalSections = readonly (readonly [
  title: string,
  Text: ComponentType,
])[]

const sectionId = (index: number) => `secao-${index + 1}`

/** From 900px, the way to each section, beside the text (#2962). */
function Contents({ sections }: { sections: LegalSections }) {
  return (
    <nav aria-label="Seções" className="mt-6 hidden min-[900px]:block">
      <ol className="flex flex-col">
        {sections.map(([title], index) => (
          <li key={title}>
            <a
              href={`#${sectionId(index)}`}
              className="flex min-h-9 items-center text-body-m text-fg-2 underline-offset-3 hover:text-fg hover:underline focus-visible:outline-2 focus-visible:outline-brand-ink"
            >
              {index + 1}. {title}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  )
}

export function LegalList({ children }: { children: ReactNode }) {
  return <ul className="flex list-disc flex-col gap-1.5 pl-4">{children}</ul>
}

/** The column of a page of text under the bar, opened by its title and lead: the legal pages and the third-party
 * notices (#2591) share it. */
export function TextColumn({
  title,
  lead,
  back,
  aside,
  className,
  children,
}: {
  title: string
  lead: string
  /** Beside the title. */
  aside?: ReactNode
  /** The page it was opened from: Você for a Dono, Créditos for its notices. */
  back?: ScreenBack | undefined
  className?: string
  children: ReactNode
}) {
  return (
    <main
      className={cx(
        'mx-auto flex w-full max-w-page flex-col gap-6 px-gutter min-[900px]:max-w-wide min-[900px]:pt-6',
        back ? 'pt-2' : 'pt-6',
        className,
      )}
    >
      <PageHeader title={title} lead={lead} back={back} aside={aside} />
      {children}
    </main>
  )
}

/** The entries of a page of text: one under the other, in two columns from
 * 900px (#2962). */
export const ENTRIES =
  'flex flex-col gap-4 min-[900px]:grid min-[900px]:grid-cols-2 min-[900px]:gap-x-12'

export function LegalPage({
  title,
  lead,
  version,
  back,
  sections,
}: {
  title: string
  lead: string
  back?: ScreenBack | undefined
  /** The number that only goes up and the day it took effect (`YYYY-MM-DD`). */
  version: { version: number; effective: string }
  sections: LegalSections
}) {
  return (
    <OutsideShell column={FRAME}>
      <main
        className={cx(
          'mx-auto w-full max-w-page px-gutter text-pretty min-[900px]:max-w-wide min-[900px]:pt-6 [&_strong]:font-semibold',
          back ? 'pt-2' : 'pt-6',
          BESIDE,
          'gap-6',
        )}
      >
        <div className={STAYS}>
          <PageHeader title={title} lead={lead} back={back} />
          <p className="mt-6 text-caption text-fg-2">
            Versão {version.version}, em vigor desde{' '}
            {longDate(version.effective)}.
          </p>
          <Contents sections={sections} />
        </div>
        <div className={cx(COLUMN, 'max-w-page gap-6', back && LEVEL)}>
          {sections.map(([title, Text], index) => (
            <section
              key={title}
              id={sectionId(index)}
              className="flex scroll-mt-22 flex-col gap-2.5 border-t border-line pt-4"
            >
              <h2 className="text-title-m text-balance">
                {index + 1}. {title}
              </h2>
              <Text />
            </section>
          ))}
        </div>
      </main>
    </OutsideShell>
  )
}
