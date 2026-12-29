import type { FailureReport } from '@filmes/engine'
import { resolutionLabel } from '@filmes/finder/source-details'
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

/** "4,2 s", from milliseconds. */
const secondsText = (ms: number) =>
  `${(ms / 1000).toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} s`

const msText = (ms: number | undefined) =>
  ms === undefined ? undefined : secondsText(ms)

/** How long a slow screen took (#3167). */
export const tookText = ({ took }: Pick<FailureReport, 'took'>) => msText(took)

/** Where a slow screen's time went, by its slowest read (#4867). */
const splitFacts = ({
  redirect,
  answer,
  serverWait,
  server,
  after,
}: FailureReport): readonly Fact[] => [
  ['Redirecionamentos', msText(redirect)],
  ['Resposta', msText(answer)],
  ['Espera pelo servidor', msText(serverWait)],
  ['Só o servidor', msText(server)],
  ['Depois da resposta', msText(after)],
]

/** The frames of a screen that lost some (#4420). */
const fpsFacts = ({
  fps: { low, mean, worst, ms, frames, late, launch, open, refresh } = {},
}: FailureReport): readonly Fact[] => [
  ['Quadros por segundo', mean],
  ['No 1% mais lento', low],
  ['Quadro mais demorado', worst === undefined ? undefined : `${worst} ms`],
  ['Tempo medido', msText(ms)],
  ['Quadros medidos', frames],
  ['Quadros atrasados', late],
  ['Desde que abriu o Finder', msText(launch)],
  ['Desde que abriu a tela', msText(open)],
  ['Taxa da tela', refresh && `${refresh} Hz`],
]

/** What the first stop followed (#5290). */
const STOPPED_AFTER = {
  start: 'o começo do filme',
  jump: 'um pulo',
  change: 'uma troca de fonte',
  subtitle: 'a chegada de uma legenda',
} satisfies Record<
  NonNullable<NonNullable<FailureReport['stutter']>['after']>,
  string
>

/** The first stop of a film that kept stopping (#5290). */
const firstStopFacts = ({
  stutter: { first, after, heldStart, heldStop, pace } = {},
}: FailureReport): readonly Fact[] => [
  [
    'Primeira parada',
    first === undefined ? undefined : `${msText(first)} depois de começar`,
  ],
  ['Parou depois de', after && STOPPED_AFTER[after]],
  ['Filme guardado ao começar', msText(heldStart)],
  ['Filme guardado ao parar', msText(heldStop)],
  [
    'Chegada do filme',
    pace === undefined ? undefined : `${pace}% da velocidade dele`,
  ],
]

/** How much the film stopped, or its picture did not follow it (#4057). */
const stutterFacts = ({
  stutter: { times, total, longest, played, shown, dropped } = {},
}: FailureReport): readonly Fact[] => [
  ['Travou', times && `${times} ${times === 1 ? 'vez' : 'vezes'}`],
  ['Tempo travado', total && secondsText(total)],
  ['A mais longa', longest && secondsText(longest)],
  ['Tempo tocado', played && clock(played / 1000)],
  ['Quadros mostrados', shown],
  ['Quadros perdidos', dropped],
]

const heightText = (height?: number) =>
  height === 0 ? 'nenhuma' : height && resolutionLabel(height)

/** What she asked for, and what there was (#4057). */
const missedFacts = ({
  missed: { resolution, listed, inLanguage, heard } = {},
}: FailureReport): readonly Fact[] => [
  ['Qualidade pedida', heightText(resolution)],
  ['Maior encontrada', heightText(listed)],
  ['Maior no idioma pedido', heightText(inLanguage)],
  ['Áudio que tocou', heard],
]

/** How a pick found no source (#4866). */
const ENDINGS = {
  same_file: 'veio o mesmo arquivo',
  not_better: 'a qualidade encontrada não toma o lugar do filme',
  left_list: 'a fonte saiu da lista',
  no_language: 'as fontes no idioma acabaram',
  nothing_found: 'nenhuma fonte foi encontrada',
} satisfies Record<NonNullable<FailureReport['ending']>, string>

const yesNo = (said: boolean | undefined) =>
  said === undefined ? undefined : said ? 'sim' : 'não'

/** How a play whose code is of its last file ended (#5287). */
const endedText = ({ playEnd }: FailureReport) =>
  playEnd &&
  [playEnd.code, playEnd.status && `HTTP ${playEnd.status}`]
    .filter(Boolean)
    .join(', ')

/** What was being done, and why it failed. */
export const whatFacts = (report: FailureReport): readonly Fact[] => [
  ['O quê', OPERATIONS[report.operation]],
  ['Código', report.code],
  ['Motivo', report.reason],
  ['Fim da troca', report.ending && ENDINGS[report.ending]],
  ['Como terminou', endedText(report)],
  ['Página', report.route],
  ['Página escondida', yesNo(report.hidden)],
  ['Sem conexão', yesNo(report.offline)],
  ['Demorou', tookText(report)],
  ...splitFacts(report),
  ['HTTP', report.status || undefined],
  ['Pedido', report.request],
  [
    'Posição',
    report.position === undefined ? undefined : clock(report.position),
  ],
  ['Áudio', report.audio],
  ['Legenda', report.subtitle === 'off' ? 'desligada' : report.subtitle],
  ...fpsFacts(report),
  ...stutterFacts(report),
  ...firstStopFacts(report),
  ...missedFacts(report),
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
  ['Aparelho em teste', yesNo(device.test)],
]
