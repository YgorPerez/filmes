import {
  createContext,
  Fragment,
  memo,
  startTransition,
  use,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { useWindowDimensions } from 'react-native'
import { pageFrame, showFrame, type PageFrame } from './page-frame'
import { PageSeen } from './page-seen'
import { inShellPath } from './routes'
import { sameView } from './tab-pages'

/** What the app gives its routes (#2755): the page she sees and its path,
 * how a page is drawn, and the shell around her pages. */
export type FinderRoutes = {
  path: string | undefined
  /** Who is there: a page kept for another one never shows (#3416). */
  owner: string | undefined
  /** The router still shows this page while the next one is queued (#4871). */
  leaving?: boolean
  screen: object
  /** What a page outside her shell shows while the stack takes it away: the
   * last page on its way, or the skeleton of the one she sees. */
  onItsWay?: object
  framed(screen: object, frame: PageFrame): ReactNode
  /** A page on its way or one that failed, over the page she is on. */
  transient: ReactNode
  /** Whoever was in has left, and nothing of theirs stays under it (#3671). */
  nobody: boolean
  /** Whether that one stands in the shell, under its tabs. */
  inShell: boolean
  chrome: { tabs: ReactNode; offline: string | undefined }
}

export const Routes = createContext<FinderRoutes | null>(null)

/** A page as it was last drawn while `held` (#3416): what changed for a page
 * waits until she is back on it, as Explorar's or Início's cards took longer to
 * draw again than the page she had asked for. */
const Held = memo(
  function Held({ children }: { held: boolean; children: ReactNode }) {
    return children
  },
  (_, next) => next.held,
)

/** On the phone the route draws the page she sees on its path and keeps it, its
 * scroll included, while she is on a page above or on another tab. It comes
 * back as she left it, and what changed meanwhile is drawn right after
 * (#3416). One outside her shell is not gone back to: while the stack takes it
 * away it shows the page on its way, so Perfis never flashes between the
 * skeleton and Início (#2709). A new font size draws the page again: React
 * Native measures again only the text that changed (#2918). */
export function PhonePage({ path }: { path: string }) {
  const routes = use(Routes)
  const { fontScale } = useWindowDimensions()
  const [frame] = useState(pageFrame)
  const current = routes?.path === path ? routes.screen : undefined
  const owner = routes?.owner
  const [kept, keep] = useState({ screen: current, owner })
  // The page of whoever was in goes, and does not come back.
  if (routes?.nobody && kept.screen) keep({ screen: undefined, owner })
  // Drawn since she came to it.
  const [drawn, draw] = useState(true)
  const here = !!current
  if (!here && drawn) draw(false)
  if (current && (current !== kept.screen || owner !== kept.owner)) {
    keep({ screen: current, owner })
    if (!drawn && !(kept.screen && sameView(kept.screen, current))) draw(true)
  }
  useEffect(() => (here ? showFrame(frame) : undefined), [here, frame])
  useEffect(() => {
    if (here) startTransition(() => draw(true))
  }, [here])
  const inShell = inShellPath(path)
  const left = inShell ? undefined : routes?.onItsWay
  const mine = !inShell || owner === undefined || owner === kept.owner
  const shown = current ?? left ?? (mine ? kept.screen : undefined)
  if (!shown) return null
  return (
    <Fragment key={inShell ? `${fontScale} ${kept.owner}` : fontScale}>
      <PageSeen value={here}>
        <Held held={here ? !drawn || !!routes?.leaving : !left}>
          {routes?.framed(shown, frame)}
        </Held>
      </PageSeen>
    </Fragment>
  )
}
