import type { FailureReceiver } from './failure-report.ts'
import { browserContext } from './playback-outcome.ts'

// The site's Relatórios de falha on their way out (#2924). The server is asked first whether one may leave, only
// once something failed: a play waits for nothing, and a Conta that turned the reports off sends nothing about it.

const ADDRESS = '/api/falhas'

/** The browsers by what only they put in the user agent; Chrome and Safari
 * last, since the others claim to be them. */
const BROWSERS: [name: string, version: RegExp][] = [
  ['samsung', /SamsungBrowser\/([\d.]+)/],
  ['edge', /Edg(?:A|iOS)?\/([\d.]+)/],
  ['opera', /OPR\/([\d.]+)/],
  ['firefox', /(?:Firefox|FxiOS)\/([\d.]+)/],
  ['chrome', /(?:Chrome|CriOS)\/([\d.]+)/],
  ['safari', /Version\/([\d.]+).*Safari/],
]
const SYSTEMS: [name: string, version: RegExp][] = [
  ['android', /Android ([\d.]+)/],
  ['ios', /(?:iPhone OS|CPU OS) ([\d_]+)/],
  ['windows', /Windows NT ([\d.]+)/],
  ['chromeos', /CrOS \S+ ([\d.]+)/],
  ['macos', /Mac OS X ([\d_.]+)/],
  ['linux', /Linux/],
]

function match(agent: string, known: typeof BROWSERS) {
  for (const [name, form] of known) {
    const found = form.exec(agent)
    // Two numbers say which one it is, and four would look like an address.
    if (found)
      return {
        name,
        version: found[1]?.split(/[._]/).slice(0, 2).join('.') || undefined,
      }
  }
}

/** The browser, its engine and the system, from the user agent. */
export function browserOf(agent: string, brave = false) {
  const browser = match(agent, BROWSERS)
  const system = match(agent, SYSTEMS)
  const engine =
    system?.name === 'ios' || browser?.name === 'safari'
      ? 'webkit'
      : browser?.name === 'firefox'
        ? 'gecko'
        : browser && 'blink'
  return {
    browser: brave ? 'brave' : browser?.name,
    browserVersion: browser?.version,
    engine,
    system: system?.name,
    systemVersion: system?.version,
  }
}

async function leaves(watchers: readonly string[]) {
  // On a Casa's browser, whose switch counts is who was watching.
  const who = new URLSearchParams(watchers.map((w) => ['quem', w]))
  const asked = await fetch(`${ADDRESS}?${who}`)
  const { automatic } = (await asked.json()) as { automatic?: unknown }
  return automatic === true
}

async function send(report: { watchers: readonly string[]; report: object }) {
  if (!(await leaves(report.watchers))) return
  await fetch(ADDRESS, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(report),
    // She may leave the page that failed.
    keepalive: true,
  })
}

/** Sends the failures of this page, which runs `version` of the site. One
 * that does not arrive is lost in silence. */
export const siteFailures = (version: string): FailureReceiver => ({
  leaves,
  send: (failure, watchers) => {
    const context = browserContext()
    void send({
      watchers,
      report: {
        ...failure,
        client: 'site',
        version,
        device: {
          kind: context?.device,
          network: context?.network,
          ...browserOf(navigator.userAgent, 'brave' in navigator),
        },
      },
    }).catch(() => undefined)
  },
})
