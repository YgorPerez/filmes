import type { ReactNode } from 'react'
import { PRIVACY_EMAIL } from '#/content/terms'
import { PageHeader } from './ds/page-head'
import type { ScreenBack } from './ds/screen-back-link'
import { OutsideShell } from './outside-shell'
import { longDate } from './dates'

// The layout the Termos de uso (#2533) and the privacy policy (#2532) share, inside the light `OutsideShell`: for
// a Dono the way back to Você (#2837), the title, the version in force and the day it took effect, then one numbered section after another.

export const LEGAL_LINK =
  'text-fg underline underline-offset-3 hover:text-fg-2 tap-target'

export function PrivacyMail() {
  return (
    <a href={`mailto:${PRIVACY_EMAIL}`} className={LEGAL_LINK}>
      {PRIVACY_EMAIL}
    </a>
  )
}

export function LegalSection({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-2.5 border-t border-line pt-4">
      <h2 className="text-title-m text-balance">{title}</h2>
      {children}
    </section>
  )
}

export function LegalList({ children }: { children: ReactNode }) {
  return <ul className="flex list-disc flex-col gap-1.5 pl-4">{children}</ul>
}

/** The 720px column of a page of text under the bar, opened by its title and lead: the legal pages and the
 * third-party notices (#2591) share it. */
export function TextColumn({
  title,
  lead,
  back,
  className,
  children,
}: {
  title: string
  lead: string
  /** The page it was opened from: Você for a Dono, Créditos for its notices. */
  back?: ScreenBack | undefined
  className: string
  children: ReactNode
}) {
  return (
    <main
      className={`mx-auto flex w-full max-w-page flex-col px-4 pb-10 min-[900px]:pt-6 ${back ? 'pt-2' : 'pt-6'} ${className}`}
    >
      <PageHeader title={title} lead={lead} back={back} />
      {children}
    </main>
  )
}

export function LegalPage({
  title,
  lead,
  version,
  back,
  children,
}: {
  title: string
  lead: string
  back?: ScreenBack | undefined
  /** The number that only goes up and the day it took effect (`YYYY-MM-DD`). */
  version: { version: number; effective: string }
  children: ReactNode
}) {
  return (
    <OutsideShell>
      <TextColumn
        title={title}
        lead={lead}
        back={back}
        className="gap-6 text-pretty [&_strong]:font-semibold"
      >
        <p className="text-caption text-fg-2">
          Versão {version.version}, em vigor desde {longDate(version.effective)}
          .
        </p>
        {children}
      </TextColumn>
    </OutsideShell>
  )
}
