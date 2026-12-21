import type { ReactNode } from 'react'
import { PRIVACY_EMAIL } from '#/content/terms'
import { PageHead } from './ds/page-head'
import { OutsideShell } from './outside-shell'
import { longDate } from './dates'

// The layout the Termos de uso (#2533) and the privacy policy (#2532) share, inside the light `OutsideShell`: the
// title, the version in force and the day it took effect, then one numbered section after another.

export const LEGAL_LINK =
  'text-ink underline underline-offset-3 hover:text-ink-2 tap-target'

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
    <section className="flex flex-col gap-md border-t border-rule pt-lg">
      <h2 className="font-display text-row-title text-balance">{title}</h2>
      {children}
    </section>
  )
}

export function LegalList({ children }: { children: ReactNode }) {
  return <ul className="flex list-disc flex-col gap-xs pl-xl">{children}</ul>
}

/** The 720px column of a page of text under the bar, opened by its title and lead: the legal pages and the
 * third-party notices (#2591) share it. */
export function TextColumn({
  title,
  lead,
  className,
  children,
}: {
  title: string
  lead: string
  className: string
  children: ReactNode
}) {
  return (
    <main
      className={`mx-auto flex w-full max-w-[720px] flex-col px-2xl py-3xl ${className}`}
    >
      <PageHead title={title} lead={lead} />
      {children}
    </main>
  )
}

export function LegalPage({
  title,
  lead,
  version,
  children,
}: {
  title: string
  lead: string
  /** The number that only goes up and the day it took effect (`YYYY-MM-DD`). */
  version: { version: number; effective: string }
  children: ReactNode
}) {
  return (
    <OutsideShell>
      <TextColumn
        title={title}
        lead={lead}
        className="gap-2xl text-pretty [&_strong]:font-semibold"
      >
        <p className="text-meta text-ink-2">
          Versão {version.version}, em vigor desde {longDate(version.effective)}
          .
        </p>
        {children}
      </TextColumn>
    </OutsideShell>
  )
}
