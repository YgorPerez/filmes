import type { FailureReport } from '@filmes/engine'
import type { ReactNode } from 'react'

// What a Relatório de falha says, as names and values: an admin reads it in Operações (`failure-report-screen.tsx`),
// and whoever sends one sees the same before it leaves (`report-problem.tsx`, #2928).

type Fact = readonly [name: string, value: ReactNode]

export const OPERATIONS = { playback: 'Reprodução', page: 'Página' }

const joined = (parts: readonly (string | number | null | undefined)[]) =>
  parts.filter((p) => p !== undefined && p !== null && p !== '').join(' ')

export const browserOf = ({ device = {} }: Pick<FailureReport, 'device'>) =>
  joined([device.browser, device.browserVersion])

/** "1:02:05", from seconds. */
const clock = (seconds: number) =>
  [seconds / 3600, (seconds / 60) % 60, seconds % 60]
    .map((part) => String(Math.floor(part)).padStart(2, '0'))
    .join(':')

/** Names and values, the ones the report does not say left out. */
export function Facts({ facts }: { facts: readonly Fact[] }) {
  return (
    <dl className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-x-lg gap-y-sm text-meta">
      {facts
        .filter(([, value]) => value !== undefined && value !== '')
        .map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-ink-2">{name}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
    </dl>
  )
}

const gigabytes = (bytes: number) =>
  `${(bytes / 1024 ** 3).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} GB`

export function FileFacts({
  file,
}: {
  file: NonNullable<FailureReport['file']>
}) {
  return (
    <Facts
      facts={[
        ['Nome', file.name],
        ['Tamanho', file.size && gigabytes(file.size)],
        [
          'Formato',
          joined([
            file.container,
            file.codec,
            file.resolution && `${file.resolution}p`,
          ]),
        ],
        ['Áudio', file.audio?.join(', ')],
        ['Legendas', file.subtitles?.join(', ')],
        ['Veio de', joined([file.provider, file.route])],
        ['Torrent', joined([file.infoHash, file.fileIndex])],
        ['Id', file.id],
      ]}
    />
  )
}

export function Steps({
  steps,
}: {
  steps: NonNullable<FailureReport['steps']>
}) {
  return (
    <ol className="flex flex-col gap-sm text-meta">
      {steps.map((step) => (
        <li
          key={[step.ago, step.step, step.reason, step.origin].join(' ')}
          className="flex flex-wrap gap-x-md"
        >
          <span className="text-ink-2 tabular-nums">
            {((step.ago ?? 0) / 1000).toLocaleString('pt-BR', {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            })}{' '}
            s antes
          </span>
          <span className="font-semibold">{step.step}</span>
          <span>
            {[
              step.reason,
              step.status ? `HTTP ${step.status}` : undefined,
              step.duration ? `${step.duration} ms` : undefined,
              step.format === 'none' ? undefined : step.format,
              step.origin,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </li>
      ))}
    </ol>
  )
}

/** What was being done, and why it failed. */
export const whatFacts = (report: FailureReport): readonly Fact[] => [
  ['O quê', OPERATIONS[report.operation]],
  ['Página', report.page],
  ['Código', report.code],
  ['HTTP', report.status || undefined],
  [
    'Posição',
    report.position === undefined ? undefined : clock(report.position),
  ],
  ['Áudio', report.audio],
  ['Legenda', report.subtitle === 'off' ? 'desligada' : report.subtitle],
]

/** The version and the browser or device. */
export const whereFacts = ({
  version,
  device = {},
}: FailureReport): readonly Fact[] => [
  ['Versão', version],
  ['Navegador', browserOf({ device })],
  ['Motor', device.engine],
  ['Sistema', joined([device.system, device.systemVersion])],
  ['Aparelho', device.kind],
  ['Rede', device.network],
]
