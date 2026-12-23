import type { FailureReport } from '@filmes/engine'
import type { ReactNode } from 'react'

// The names and values `report-facts.tsx` draws, from a Relatório de falha.

export type Fact = readonly [name: string, value: ReactNode]

export const OPERATIONS = {
  playback: 'Reprodução',
  page: 'Página',
  action: 'Ação recusada',
  request: 'Pedido ao servidor',
  download: 'Download',
  crash: 'O app fechou',
}

export const joined = (
  parts: readonly (string | number | null | undefined)[],
) => parts.filter((p) => p !== undefined && p !== null && p !== '').join(' ')

export const browserOf = ({ device = {} }: Pick<FailureReport, 'device'>) =>
  joined([device.browser, device.browserVersion])

/** "1:02:05", from seconds. */
export const clock = (seconds: number) =>
  [seconds / 3600, (seconds / 60) % 60, seconds % 60]
    .map((part) => String(Math.floor(part)).padStart(2, '0'))
    .join(':')

/** "4,2 s": how long a slow screen took (#3167). */
export const tookText = ({ took }: Pick<FailureReport, 'took'>) =>
  took === undefined
    ? undefined
    : `${(took / 1000).toLocaleString('pt-BR', {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })} s`

/** What was being done, and why it failed. */
export const whatFacts = (report: FailureReport): readonly Fact[] => [
  ['O quê', OPERATIONS[report.operation]],
  ['Código', report.code],
  ['Motivo', report.reason],
  ['Página', report.route],
  ['Demorou', tookText(report)],
  ['HTTP', report.status || undefined],
  ['Pedido', report.request],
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
  ['Aparelho', joined([device.kind, device.model])],
  ['Rede', device.network],
]
