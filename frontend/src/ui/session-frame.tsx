import { AppLink } from '#/ui/app-link'
import type { ReactNode } from 'react'
import { Icon } from './ds/icons'

// The page of a Hoje screen in the Sala de cinema (#991): the room's tone
// edge to edge, the page's column with a 16px gutter on the phone, and the
// way back first, a link with the back arrow, 44px tall. Nova Sessão,
// Contar como foi, Editar o pedido and Editar Presentes have it; a screen
// with its own action bar keeps this way back on the phone, and ends on
// that bar: no room of the page's under it, which read as an empty band
// between the bar and the footer (#1427). The frame and its column take
// the window's height left (`data-fill`), so a form that fills the column
// (`STEP_FORM`) keeps its bar at the window's foot on a short step of
// Pedir filme too, where `sticky` alone left it mid-screen (#1532).

export function SessionFrame({
  back,
  backTo,
  wide = false,
  backAction,
  children,
}: {
  /** In place of the link: the way back of a step of Pedir filme
   * (#1480), which goes back one step. */
  backAction?: ReactNode
  /** From 900px the wide column: the Cartaz, so a card's Evidência reads
   * beside the poster in long lines (#1093), and the Sessões list, in two
   * columns of cards (#1427). */
  wide?: boolean
  /** Where the way back leads, in words ("Sessões"). */
  back: string
  backTo: string
  children: ReactNode
}) {
  return (
    <div
      data-fill=""
      className="flex flex-1 flex-col bg-canvas font-ui text-fg"
    >
      <main
        className={`mx-auto flex w-full max-w-page flex-1 flex-col gap-6 px-4 pt-2 pb-10 has-[[data-action-bar]]:pb-0 min-[900px]:pt-6 ${wide ? 'min-[900px]:max-w-wide' : ''}`}
      >
        {backAction ?? (
          <AppLink
            href={backTo}
            className="-ml-2 inline-flex min-h-11 items-center gap-1 self-start rounded-sm px-2 text-control-m text-brand-ink no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
          >
            <Icon name="back" size={20} />
            {back}
          </AppLink>
        )}
        {children}
      </main>
    </div>
  )
}
