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
      <main className="mx-auto flex w-full max-w-[720px] flex-col gap-2xl px-2xl py-3xl text-pretty [&_strong]:font-semibold">
        <PageHead title={title} lead={lead} />
        <p className="text-meta text-ink-2">
          Versão {version.version}, em vigor desde {longDate(version.effective)}
          .
        </p>
        {children}
      </main>
    </OutsideShell>
  )
}
