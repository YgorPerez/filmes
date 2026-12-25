// Whether Início opens on Sessão de hoje, for its skeleton: from the Sessões
// kept on the device, since the page's own come only with the shelves.
import type { launchMemory, SessionsViewer } from './launch-shell.ts'
import type { keptSessions } from './kept-sessions.ts'

/** Without a `viewer` it goes by the last launch's: whose Início this one
 * opens is known only some hundred milliseconds in. */
export function sessionExpected(
  sessions: ReturnType<ReturnType<typeof keptSessions>['reading']>,
  launch: Pick<ReturnType<typeof launchMemory>, 'known' | 'ready'>,
) {
  const of = (viewer?: SessionsViewer) =>
    !!viewer &&
    !!sessions(viewer.person, viewer.asOwn).last()?.tonight?.people.length
  return {
    /** What is known without the disk. */
    now: (viewer?: SessionsViewer) => of(viewer ?? launch.known()?.viewer),
    async recalled(viewer?: SessionsViewer) {
      const whose = viewer ?? (await launch.ready)?.viewer
      if (whose) await sessions(whose.person, whose.asOwn).recall()
      return of(whose)
    },
  }
}
