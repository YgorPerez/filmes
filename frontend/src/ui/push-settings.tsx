import { useEffect, useState } from 'react'
import type { PushDeviceView, PushSettingsView } from '#/platform/push'
import { shortDate } from './dates'
import { buttonClass } from './ds/button-class'
import { Alert } from './kit/status'
import { Panel } from './ds/panel'
import {
  currentEndpoint,
  pushPermission,
  PushError,
  pushSupport,
  removeDevice,
  setKinds,
  turnOff,
  turnOn,
  type PushFailure,
  nextKinds,
} from './push-client'
import { PUSH_SETTINGS as COPY } from './push-settings.copy'
import { BusyLabel } from './kit/busy-label'

// Meu gosto's "Avisos neste aparelho" (#582, map #457): a switch for this
// browser, which asks the permission and subscribes it, and her list of
// browsers, each with "Tirar" and the Aviso kinds it takes. An iPhone in
// Safari is told to install the app first; a blocked permission, how to
// undo it. The browser calls are in `push-client.ts`.

/** This browser: still looking (before the JavaScript), push only once
 * installed, no push, blocked, or subscribed or not. */
type PushHere = 'checking' | 'install' | 'unsupported' | 'denied' | 'on' | 'off'

type Change = {
  onRemove: (endpoint: string) => void
  onKinds: (endpoint: string, kinds: string[] | null) => void
}

type PanelProps = Change & {
  view: PushSettingsView
  here: PushHere
  /** This browser's endpoint, when it is subscribed. */
  endpoint: string | null
  busy: boolean
  failure: PushFailure | null
  onSwitch: (on: boolean) => void
}

/** The section as it shows a state; `PushSettings` runs it. */
export function PushSettingsPanel(props: PanelProps) {
  const { view, endpoint, busy, failure, onRemove, onKinds } = props
  return (
    <Panel id="avisos" title={COPY.title} lead={COPY.lead}>
      <HereSwitch
        here={view.ready ? props.here : 'unready'}
        busy={busy}
        onSwitch={props.onSwitch}
      />
      {failure && failure !== 'denied' && (
        <Alert>{COPY.failure[failure]}</Alert>
      )}
      <Devices
        view={view}
        endpoint={endpoint}
        busy={busy}
        onRemove={onRemove}
        onKinds={onKinds}
      />
    </Panel>
  )
}

const HERE_LINE = {
  install: COPY.install,
  unsupported: COPY.unsupported,
  denied: COPY.denied,
} as const

/** The switch, off and disabled while the server has no VAPID key
 * (`unready`, #922): it says so before any tap. */
function HereSwitch({
  here,
  busy,
  onSwitch,
}: Pick<PanelProps, 'busy' | 'onSwitch'> & { here: PushHere | 'unready' }) {
  if (here === 'install' || here === 'unsupported' || here === 'denied')
    return <Alert>{HERE_LINE[here]}</Alert>
  const on = here === 'on'
  return (
    <div className="flex items-center gap-lg">
      {/* A 44px tall target around the 28px drawn track (#922). */}
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={COPY.switch}
        disabled={here === 'checking' || here === 'unready' || busy}
        onClick={() => onSwitch(!on)}
        className="group inline-flex h-touch w-14 shrink-0 cursor-pointer items-center justify-center disabled:cursor-default disabled:opacity-60"
      >
        <span
          aria-hidden
          className="inline-flex h-7 w-12 items-center rounded-pill border-(length:--border-width-stroke) border-ink bg-surface-2 p-0.5 group-aria-checked:bg-ink"
        >
          <span
            className={`size-5 rounded-pill bg-surface transition-transform ${on ? 'translate-x-5' : ''}`}
          />
        </span>
      </button>
      <p role="status" className="text-meta text-ink-2">
        <BusyLabel
          busy={busy}
          label={COPY.state[here]}
          pending={COPY.state.busy}
        />
      </p>
    </div>
  )
}

function Devices({
  view,
  endpoint,
  busy,
  onRemove,
  onKinds,
}: Change & Pick<PanelProps, 'view' | 'endpoint' | 'busy'>) {
  return (
    <div className="flex flex-col gap-md">
      <h3 className="font-display text-control font-bold">{COPY.devices}</h3>
      {view.devices.length === 0 ? (
        <p className="text-meta text-ink-2">{COPY.none}</p>
      ) : (
        // One row a device, split by a 1px rule, as the room's lists are:
        // no grey box around each (#1238).
        <ul className="flex flex-col border-y border-rule">
          {view.devices.map((device) => (
            <DeviceRow
              key={device.endpoint}
              device={device}
              all={view.kinds}
              here={device.endpoint === endpoint}
              busy={busy}
              onRemove={onRemove}
              onKinds={onKinds}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

type RowProps = Change & {
  device: PushDeviceView
  all: ReadonlyArray<string>
  here: boolean
  busy: boolean
}

function DeviceRow({ device, all, here, busy, onRemove, onKinds }: RowProps) {
  const ticked = device.kinds === null ? null : new Set(device.kinds)
  const name = here ? `${device.device} (${COPY.here})` : device.device
  return (
    <li className="flex flex-col gap-xs border-rule py-md not-first:border-t">
      <div className="flex items-center justify-between gap-md">
        <p>
          <span className="font-bold">{name}</span>{' '}
          <span className="text-meta text-ink-2">
            {COPY.since(shortDate(device.createdOn))}
          </span>
        </p>
        <button
          type="button"
          disabled={busy}
          aria-label={COPY.removeLabel(device.device)}
          onClick={() => onRemove(device.endpoint)}
          className={buttonClass({ variant: 'quiet' })}
        >
          {COPY.remove}
        </button>
      </div>
      <fieldset className="flex flex-wrap gap-x-xl gap-y-sm">
        <legend className="sr-only">{COPY.kindsLabel(device.device)}</legend>
        {all.map((kind) => (
          <label
            key={kind}
            className="flex min-h-touch cursor-pointer items-center gap-md"
          >
            <input
              type="checkbox"
              disabled={busy}
              checked={ticked === null || ticked.has(kind)}
              onChange={(event) =>
                onKinds(
                  device.endpoint,
                  nextKinds(all, device.kinds, kind, event.target.checked),
                )
              }
              className="size-5 shrink-0 accent-ink"
            />
            <span>{COPY.kinds[kind] ?? kind}</span>
          </label>
        ))}
      </fieldset>
    </li>
  )
}

type Here = { here: PushHere; endpoint: string | null }

/** This browser, as the page finds it once the JavaScript is in. */
async function lookHere(): Promise<Here> {
  const support = pushSupport()
  if (support !== 'ok') return { here: support, endpoint: null }
  if (pushPermission() === 'denied') return { here: 'denied', endpoint: null }
  const endpoint = await currentEndpoint()
  return { here: endpoint === null ? 'off' : 'on', endpoint }
}

/** Her browsers after the change, or why it did not go; then this browser
 * as it is now (`before` when it cannot be read). */
const changed = (call: () => Promise<PushSettingsView>, before: Here) =>
  call()
    .then(
      (view) => ({ view }),
      (error: unknown) => ({
        failure:
          error instanceof PushError ? error.reason : ('failed' as const),
      }),
    )
    // Only after the change: it is what moves this browser on or off.
    .then((outcome) =>
      lookHere()
        .catch(() => before)
        .then((found) => ({ outcome, found })),
    )

/** Meu gosto's section, run against the browser; `initial` is null when
 * the engine could not read her browsers. */
export function PushSettings({
  initial,
}: {
  initial: PushSettingsView | null
}) {
  const [view, setView] = useState(initial)
  const [state, setState] = useState<Here>({
    here: 'checking',
    endpoint: null,
  })
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<PushFailure | null>(null)

  useEffect(() => {
    lookHere().then(setState, () =>
      setState({ here: 'unsupported', endpoint: null }),
    )
  }, [])

  if (view === null) return <Alert>{COPY.unavailable}</Alert>

  const act = (call: () => Promise<PushSettingsView>) => {
    setBusy(true)
    setFailure(null)
    void changed(call, state).then(({ outcome, found }) => {
      if ('failure' in outcome) setFailure(outcome.failure)
      else setView(outcome.view)
      setState(found)
      setBusy(false)
    })
  }

  // Subscribed for another Pessoa (a shared phone) is off for her: turning
  // it on moves it to her (#578).
  const listed = view.devices.some((d) => d.endpoint === state.endpoint)
  return (
    <PushSettingsPanel
      view={view}
      here={state.here === 'on' && !listed ? 'off' : state.here}
      endpoint={state.endpoint}
      busy={busy}
      failure={failure}
      onSwitch={(on) => act(on ? turnOn : turnOff)}
      onRemove={(endpoint) =>
        act(() =>
          endpoint === state.endpoint ? turnOff() : removeDevice(endpoint),
        )
      }
      onKinds={(endpoint, kinds) => act(() => setKinds(endpoint, kinds))}
    />
  )
}
