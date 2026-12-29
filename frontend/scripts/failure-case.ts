// What `failures.ts` says of a Relatório de falha (#2932): what of it this PC can repeat, and the part that may go
// to the public repository. Pure: the machine and the report come from the caller.

// It loads nothing of the product, which runs here beside the owner's logins.

import type { AUDIO_LANGUAGES, FailureReport } from '@filmes/engine'

/** The fixture's Casa and account the site here is served to. */
export const HOUSEHOLD = 'casa-do-bruno'
export const LOGIN = 'bruno@example.org'

/** What this PC has to repeat a failure with. */
export type Machine = {
  /** Installed browsers by engine, with their version. */
  browsers: Partial<
    Record<'blink' | 'gecko' | 'webkit', { name: string; version: string }>
  >
  system: string
  /** The Android emulators, by name. */
  emulators: readonly string[]
  /** The checkout's commit. */
  commit: string
}

/** One thing of the report that this PC does not have. */
export type Unmatched = {
  what: string
  reported: string | null
  here: string | null
}

/** The report's play, over a title of the fixture. */
export type Play = {
  page: string
  target: { film: string; season?: number; episode?: number }
  /** In seconds. */
  position: number
  /** The languages chosen, as the Perfil de reprodução names them. */
  audio?: (typeof AUDIO_LANGUAGES)[number]
  subtitle?: (typeof AUDIO_LANGUAGES)[number]
  browser: string | null
}

/** The engine's list, which the type holds equal. */
const LANGUAGES = [
  'pt-BR',
  'en',
  'es',
  'fr',
  'de',
  'it',
  'ja',
  'ko',
  'zh',
  'ru',
  'hi',
  'ar',
] as const satisfies typeof AUDIO_LANGUAGES

/** A language without its country, `por` as `pt`; empty for none. */
export function languageBase(tag: string) {
  const code = tag.trim().toLowerCase().split(/[-_]/)[0] ?? ''
  if (code === 'und') return ''
  return /^[a-z]{3}$/.test(code) ? Intl.getCanonicalLocales(code)[0]! : code
}

const known = (language: string | undefined) =>
  language === undefined
    ? undefined
    : LANGUAGES.find((l) => languageBase(l) === languageBase(language))

export const playOf = (report: FailureReport, machine: Machine): Play => {
  const episode = report.episodeId !== undefined || report.season !== undefined
  const audio = known(report.audio)
  const subtitle = known(report.subtitle)
  return {
    page: episode ? '/serie/tt9050703' : '/filme/tt9000102',
    target: episode
      ? { film: 'tt9050703', season: 1, episode: 2 }
      : { film: 'tt9000102' },
    position: report.position ?? 0,
    ...(audio && { audio }),
    ...(subtitle && { subtitle }),
    browser: browserFor(report, machine)?.name ?? null,
  }
}

const browserFor = ({ client, device }: FailureReport, machine: Machine) =>
  client === 'site'
    ? machine.browsers[device?.engine as keyof Machine['browsers']]
    : undefined

/** The browser of a report of the site, or the emulator of the app's. */
function clientGaps(report: FailureReport, machine: Machine): Unmatched[] {
  const { client, device = {} } = report
  if (client !== 'site') {
    const emulator = machine.emulators.find(
      (name) => /tv/i.test(name) === (client === 'tv'),
    )
    // The local site plays the file; the app's own player is another.
    return [{ what: 'app', reported: client, here: emulator ?? null }]
  }
  const here = browserFor(report, machine)
  const same =
    here !== undefined &&
    here.name === device.browser &&
    device.browserVersion !== undefined &&
    here.version.split('.')[0] === device.browserVersion.split('.')[0]
  return same
    ? []
    : [
        {
          what: 'browser',
          reported: words(device.browser, device.browserVersion),
          here: here ? `${here.name} ${here.version}` : null,
        },
      ]
}

const words = (...values: (string | undefined)[]) =>
  values.filter(Boolean).join(' ') || null

function deviceGaps(
  { device = {} }: FailureReport,
  machine: Machine,
): Unmatched[] {
  const { system, systemVersion, kind = null, network } = device
  const gaps = [
    {
      what: 'system',
      reported: words(system, systemVersion),
      here: machine.system,
      same: system === machine.system,
    },
    {
      what: 'device',
      reported: kind,
      here: 'desktop',
      same: kind === 'desktop',
    },
    {
      what: 'network',
      reported: 'cellular',
      here: 'this PC’s',
      same: network !== 'cellular',
    },
  ]
  return gaps.flatMap(({ same, ...gap }) => (same ? [] : [gap]))
}

/** The site's version ends with its commit; the app's says none. */
function versionGaps(
  { client, version }: FailureReport,
  { commit }: Machine,
): Unmatched[] {
  const reported = client === 'site' ? version?.split('-')[1] : undefined
  return reported && commit.startsWith(reported)
    ? []
    : [{ what: 'version', reported: version ?? null, here: commit.slice(0, 9) }]
}

function trackGaps(report: FailureReport): Unmatched[] {
  return (['audio', 'subtitle'] as const).flatMap((what) => {
    const reported = report[what]
    return reported === undefined || known(reported) !== undefined
      ? []
      : [{ what, reported, here: null }]
  })
}

function sourceGaps({ file, steps = [] }: FailureReport): Unmatched[] {
  const gaps: Unmatched[] = []
  if (file?.route === 'torrent')
    gaps.push({ what: 'route', reported: 'torrent', here: 'debrid' })
  if (steps.some((s) => s.step === 'conversion'))
    gaps.push({ what: 'conversion', reported: 'asked', here: null })
  return gaps
}

/** What the prepared case does not repeat, for the reader to weigh. */
export const unmatchedOf = (
  report: FailureReport,
  machine: Machine,
): Unmatched[] => [
  ...clientGaps(report, machine),
  ...deviceGaps(report, machine),
  ...versionGaps(report, machine),
  ...trackGaps(report),
  ...sourceGaps(report),
]

const line = (label: string, values: readonly unknown[]) => {
  const said = values.filter((v) => v !== undefined && v !== false)
  return said.length > 0
    ? [`- ${label}: ${said.map((v) => `\`${String(v)}\``).join(' ')}`]
    : []
}

type Step = NonNullable<FailureReport['steps']>[number]

const stepLine = (s: Step) =>
  `  - ${[
    s.ago !== undefined && `-${(s.ago / 1000).toFixed(1)} s`,
    ...[s.step, s.reason, s.format, s.origin, s.language, s.status].map(
      (v) => v !== undefined && `\`${v}\``,
    ),
    s.duration !== undefined && `${s.duration} ms`,
  ]
    .filter((v) => v !== false)
    .join(' ')}`

/** The technical part, for an issue or a PR. Each field is named here, so one
 * that the report gains stays private until someone adds it. Never the title,
 * the Conta, the file's name, hash or size, nor the time. */
export function publicSummary({
  id,
  failure,
  report,
}: {
  id: number
  failure: number
  report: FailureReport
}): string {
  const { device = {}, file = {}, steps = [] } = report
  return [
    `Failure ${failure}, report ${id}`,
    '',
    ...line('What', [report.operation, report.code, report.status]),
    ...line('Client', [report.client, report.version]),
    ...line('Browser', [device.browser, device.browserVersion, device.engine]),
    ...line('System', [device.system, device.systemVersion]),
    ...line('Device', [device.kind, device.network]),
    ...line('File', [file.container, file.codec, file.resolution]),
    ...line('Source', [file.provider, file.route]),
    ...line('Audio in the file', file.audio ?? []),
    ...line('Subtitles in the file', file.subtitles ?? []),
    ...line('End of the pick', [report.ending]),
    ...line('Took', [report.took !== undefined && `${report.took} ms`]),
    ...line(
      'By its slowest read',
      (['redirect', 'answer', 'serverWait', 'server', 'after'] as const).map(
        (part) => report[part] !== undefined && `${part}=${report[part]} ms`,
      ),
    ),
    ...line('Position', [
      report.position !== undefined && `${report.position} s`,
    ]),
    ...line('Chosen audio', [report.audio]),
    ...line('Chosen subtitle', [report.subtitle]),
    ...(file.link
      ? line(
          'Link',
          Object.entries(file.link).map(([name, value]) => `${name}=${value}`),
        )
      : []),
    ...(steps.length > 0 ? ['- Last steps:', ...steps.map(stepLine)] : []),
  ].join('\n')
}
