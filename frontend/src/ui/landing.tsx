import type { ReactNode } from 'react'

/** A tab's landing, Amigos or Você: the title, a line under it and the
 * design system's canvas under them. From 900px the wide column, with the
 * lists two by two (#1427); `single` keeps one column, for Amigos' Feed. */
export function Landing({
  title,
  lead,
  search,
  single = false,
  children,
}: {
  title: string
  /** Under the title: the e-mail she entered with, on Você. */
  lead?: ReactNode
  search?: ReactNode
  /** One column at every width: Amigos' Feed, which reads down (#1456). */
  single?: boolean
  children: ReactNode
}) {
  // The page's `main`, so a screen reader jumps to it (#1060).
  return (
    <main className="bg-canvas font-ui text-fg">
      <div className="mx-auto flex max-w-page flex-col gap-6 px-4 pt-6 pb-10 min-[900px]:max-w-wide min-[900px]:pt-10">
        <header className={search ? 'relative max-w-page' : undefined}>
          <h1 className="pr-12 text-display font-stretch-condensed min-[900px]:text-display-wide">
            {title}
          </h1>
          {search}
          {lead && <p className="mt-1 text-body-m text-fg-2">{lead}</p>}
        </header>
        <div
          className={
            single
              ? 'flex max-w-page flex-col gap-6'
              : 'flex flex-col gap-6 min-[900px]:grid min-[900px]:grid-cols-2 min-[900px]:items-start min-[900px]:gap-x-8'
          }
        >
          {children}
        </div>
      </div>
    </main>
  )
}
