import type { FailureReport, KeptReport } from '@filmes/engine'
import type { ReactNode } from 'react'
import { failureTitle, NO_ACCOUNT } from '#/content/operations'
import { filmPath } from '#/content/paths'
import { dateTime } from './dates'
import { AppLink } from './ds/button'
import { Screen } from './ds/page-head'
import { Section } from './person-parts'

// One Relatório de falha (#2924), at `/operacoes/falhas/<n>`.

const COPY = {
  number: (id: number) => `Falha ${id}`,
  what: 'O que falhou',
  where: 'Onde',
  file: 'Arquivo',
  noFile: 'Nenhum arquivo chegou a abrir.',
  steps: 'Últimos passos',
  noSteps: 'Nenhum passo registrado.',
}
const CLIENTS = { site: 'Site', phone: 'Celular', tv: 'TV' }
const OPERATIONS = { playback: 'Reprodução' }

const CACHES = {
  answered: 'respondeu ao player',
  idle: 'tinha o arquivo e não foi usado',
  none: 'não tinha o arquivo',
  silent: 'não respondeu',
}

const joined = (parts: readonly (string | number | null | undefined)[]) =>
  parts.filter((p) => p !== undefined && p !== null && p !== '').join(' ')

const browserOf = ({ device = {} }: FailureReport) =>
  joined([device.browser, device.browserVersion])

/** "1:02:05", from seconds. */
const clock = (seconds: number) =>
  [seconds / 3600, (seconds / 60) % 60, seconds % 60]
    .map((part) => String(Math.floor(part)).padStart(2, '0'))
    .join(':')

/** Names and values, the ones the report does not say left out. */
function Facts({ facts }: { facts: readonly [string, ReactNode][] }) {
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

type FileLink = NonNullable<NonNullable<FailureReport['file']>['link']>

const linkOutcome = (link: FileLink) =>
  [
    link.readable ? 'o player pôde ler' : 'o player não pôde ler',
    link.status && `HTTP ${link.status}`,
    link.type,
    link.readable && (link.ranges ? 'aceita trechos' : 'não aceita trechos'),
  ]
    .filter(Boolean)
    .join(' · ')

function FileFacts({ file }: { file: NonNullable<FailureReport['file']> }) {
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
        ['Link depois da falha', file.link && linkOutcome(file.link)],
        // On the site, the service worker keeps the video.
        ['Cache do vídeo', file.link?.cache && CACHES[file.link.cache]],
        ['Id', file.id],
      ]}
    />
  )
}

function Steps({ steps }: { steps: NonNullable<FailureReport['steps']> }) {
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
              step.language,
              step.position === undefined ? undefined : clock(step.position),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </li>
      ))}
    </ol>
  )
}

/** One report, whole. */
export function FailureReportScreen({ kept }: { kept: KeptReport }) {
  const { report } = kept
  const { device = {}, film } = report
  const title = film ? (
    <AppLink href={filmPath(film)} className="underline">
      {failureTitle(kept)}
    </AppLink>
  ) : (
    failureTitle(kept)
  )
  return (
    <Screen
      title={COPY.number(kept.id)}
      back={{ href: '/operacoes#falhas', label: 'Operações' }}
    >
      <Section id="o-que" title={COPY.what}>
        <Facts
          facts={[
            ['Título', title],
            ['Conta', kept.account ?? NO_ACCOUNT],
            ['Quando', dateTime(kept.at)],
            ['O quê', OPERATIONS[report.operation]],
            ['Código', report.code],
            ['HTTP', report.status || undefined],
            [
              'Posição',
              report.position === undefined
                ? undefined
                : clock(report.position),
            ],
            ['Áudio', report.audio],
            [
              'Legenda',
              report.subtitle === 'off' ? 'desligada' : report.subtitle,
            ],
          ]}
        />
      </Section>
      <Section id="onde" title={COPY.where}>
        <Facts
          facts={[
            ['Cliente', CLIENTS[report.client]],
            ['Versão', report.version],
            ['Navegador', browserOf(report)],
            ['Motor', device.engine],
            ['Sistema', joined([device.system, device.systemVersion])],
            ['Aparelho', device.kind],
            ['Rede', device.network],
          ]}
        />
      </Section>
      <Section id="arquivo" title={COPY.file}>
        {report.file ? (
          <FileFacts file={report.file} />
        ) : (
          <p className="text-ink-2">{COPY.noFile}</p>
        )}
      </Section>
      <Section id="passos" title={COPY.steps}>
        {report.steps ? (
          <Steps steps={report.steps} />
        ) : (
          <p className="text-ink-2">{COPY.noSteps}</p>
        )}
      </Section>
    </Screen>
  )
}
