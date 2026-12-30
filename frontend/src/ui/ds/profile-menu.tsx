import { faceLabel, menuTitle } from '@filmes/finder/profile-menu'
import { QueryClientContext, type QueryClient } from '@tanstack/react-query'
import { useContext, useState } from 'react'
import { HERO_FOCUS } from './button-class'
import { cx } from './cx'
import { Icon } from './icons'
import { onDemand } from './on-demand'
import { Popover } from './popover'
import { facesKey, type ProfileMenuProps } from './profile-menu-props'
import { WatcherFaces } from './watcher-face'

// Her face in the bar, and the menu it opens (#3674, spec #3671): the faces of the Casa, a PIN typed right there, a
// group, and the rows of the page around it. It is the wide screen's: on a phone the faces are Você's (#3685), and only
// the Casa's "Quem vai assistir?" has it. This half is what every page carries: the faces and the PIN
// (`profile-menu-panel.tsx`) and the popover load once the browser rests, or sooner as she reaches for it
// (#4693, #4841).

const panel = onDemand(
  async () => (await import('./profile-menu-panel')).ProfileMenuPanel,
)

export function ProfileMenu(props: ProfileMenuProps) {
  const { viewers, load, readAs } = props
  const client = useContext(QueryClientContext)
  const [started, setStarted] = useState<{
    client: QueryClient
    readAs: string | undefined
  }>()
  const start = () => {
    // A failed module can leave the previous read in cache without mounting.
    if (!client || !load) return setStarted(undefined)
    const queryKey = facesKey(readAs)
    // With faces already on the page (You), the panel can draw at once.
    if (client.getQueryData(queryKey)) return setStarted(undefined)
    setStarted({ client, readAs })
    void client.prefetchQuery({ queryKey, queryFn: load })
  }
  return (
    <Popover
      label={faceLabel(viewers)}
      title={menuTitle(viewers)}
      align="end"
      triggerClassName={cx(
        'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 rounded-full px-1.5 text-fg hover:bg-sunken',
        HERO_FOCUS,
      )}
      trigger={
        <>
          {/* A person's outline before anyone is chosen. */}
          {viewers.length > 0 ? (
            <WatcherFaces bar viewers={viewers} />
          ) : (
            <Icon name="you" />
          )}
          <Icon name="chevronDown" size={16} className="text-fg-2" />
        </>
      }
      popupClassName="w-72 p-3"
      preload={panel.preload}
      atRest
      onFirstOpen={start}
    >
      {(close) =>
        panel.draw(
          panel.isLoaded(),
          {
            ...props,
            close,
            focus: true,
            ...(started && {
              alreadyRead:
                started.client === client && started.readAs === readAs,
              onRead: () => setStarted(undefined),
            }),
          },
          null,
        )
      }
    </Popover>
  )
}
