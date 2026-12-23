import type { Failure, FailureReport, KeptReport } from '@filmes/engine'
import type { ReactNode } from 'react'
import {
  FAILURE_CLIENTS,
  failureState,
  failureTitle,
  NO_ACCOUNT,
  failureAccounts,
  failureTimes,
  failureVersions,
} from '#/content/operations-page'
import { failurePath, failureReportPath, filmPath } from '#/content/paths'
import { dateTime, shortDate } from './dates'
import { AppLink } from './ds/button'
import { Screen } from './ds/page-head'
import { Item, Items, Meta, Section } from './person-parts'

// The Falhas on Operações (#2927), one of them, at `/operacoes/falhas/<n>`, and one of its Relatórios (#2924), at `/operacoes/relatorios/<n>`.

const COPY = {
  failure: (id: number) => `Falha ${id}`,
  reports: 'Relatórios',
  reportsLead: 'Os mais novos. Cada um é apagado depois de 30 dias.',
  noReports: 'Os relatórios desta falha já foram apagados.',
  number: (id: number) => `Relatório ${id}`,
  what: 'O que falhou',
  where: 'Onde',
  file: 'Arquivo',
  noFile: 'Nenhum arquivo chegou a abrir.',
  steps: 'Últimos passos',
  noSteps: 'Nenhum passo registrado.',
  stack: 'No código',
  stackLead: 'De onde o erro saiu, do ponto exato para quem o chamou.',
}
const OPERATIONS = {
  playback: 'Reprodução',
  page: 'Página',
  action: 'Ação recusada',
  request: 'Pedido ao servidor',
  download: 'Download',
  crash: 'O app fechou',
}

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

function Stack({ stack }: { stack: NonNullable<FailureReport['stack']> }) {
  return (
    <ol className="flex flex-col gap-sm text-meta">
      {stack.map(({ file, line, column, name }) => {
        const place = [file, line, column].filter(Boolean).join(':')
        return (
          <li key={place} className="flex flex-wrap gap-x-md">
            {name && <span className="font-semibold">{name}</span>}
            <span className="break-all">{place}</span>
          </li>
        )
      })}
    </ol>
  )
}

const FAILURES = {
  title: 'Falhas',
  lead: 'O que quebrou para quem usa o Finder. Falhas iguais são uma só.',
  empty: 'Nenhuma falha até agora.',
  unavailable: 'Não deu para carregar as falhas. Recarregue a página.',
}

/** The Falhas; `failures` is null when they did not load. */
export function FailuresSection({
  failures,
}: {
  failures: readonly Failure[] | null
}) {
  return (
    <Section id="falhas" title={FAILURES.title} lead={FAILURES.lead}>
      {failures === null ? (
        <p className="text-ink-2">{FAILURES.unavailable}</p>
      ) : (
        <Items empty={FAILURES.empty}>
          {failures.map((failure) => (
            <Item key={failure.id}>
              <AppLink
                href={failurePath(failure.id)}
                className="flex min-h-touch items-center font-semibold underline"
              >
                Falha {failure.id}: {failure.code}
              </AppLink>
              <span className="text-meta font-semibold">
                {failureState(failure)}
              </span>
              <Meta
                parts={[
                  FAILURE_CLIENTS[failure.client],
                  failure.engine ?? null,
                  failureTimes(failure.count),
                  failureAccounts(failure.accounts),
                  shortDate(failure.lastOn),
                ]}
              />
              {failure.at && <Meta parts={[failure.at]} />}
              <Meta parts={[failureVersions(failure)]} />
            </Item>
          ))}
        </Items>
      )}
    </Section>
  )
}

/** One Falha, with the reports of it still kept. */
export function FailureScreen({
  failure,
}: {
  failure: Failure & { reports: readonly KeptReport[] }
}) {
  return (
    <Screen
      title={COPY.failure(failure.id)}
      back={{ href: '/operacoes#falhas', label: 'Operações' }}
    >
      <Section id="o-que" title={COPY.what}>
        <Facts
          facts={[
            ['Estado', failureState(failure)],
            ['O quê', OPERATIONS[failure.operation]],
            ['Código', failure.code],
            ['Cliente', FAILURE_CLIENTS[failure.client]],
            ['Motor', failure.engine],
            ['No código', failure.at],
            ['Vezes', failure.count],
            ['Contas em 30 dias', failure.accounts],
            ['Primeira versão', failure.firstVersion ?? undefined],
            ['Última versão', failure.lastVersion ?? undefined],
            ['Primeiro dia', shortDate(failure.firstOn)],
            ['Último dia', shortDate(failure.lastOn)],
          ]}
        />
      </Section>
      <Section
        id="relatorios"
        title={COPY.reports}
        lead={failure.reports.length > 0 ? COPY.reportsLead : undefined}
      >
        <Items empty={COPY.noReports}>
          {failure.reports.map((kept) => (
            <Item key={kept.id}>
              <AppLink
                href={failureReportPath(kept.id)}
                className="flex min-h-touch items-center font-semibold underline"
              >
                {COPY.number(kept.id)}: {failureTitle(kept)}
              </AppLink>
              <Meta
                parts={[
                  dateTime(kept.at),
                  kept.account ?? NO_ACCOUNT,
                  browserOf(kept.report),
                ]}
              />
            </Item>
          ))}
        </Items>
      </Section>
    </Screen>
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
      back={{
        href: failurePath(kept.failure),
        label: COPY.failure(kept.failure),
      }}
    >
      <Section id="o-que" title={COPY.what}>
        <Facts
          facts={[
            ['Título', title],
            ['Conta', kept.account ?? NO_ACCOUNT],
            ['Quando', dateTime(kept.at)],
            ['O quê', OPERATIONS[report.operation]],
            ['Código', report.code],
            ['Motivo', report.reason],
            ['Página', report.route],
            ['HTTP', report.status || undefined],
            ['Pedido', report.request],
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
            ['Cliente', FAILURE_CLIENTS[report.client]],
            ['Versão', report.version],
            ['Navegador', browserOf(report)],
            ['Motor', device.engine],
            ['Sistema', joined([device.system, device.systemVersion])],
            ['Aparelho', joined([device.kind, device.model])],
            ['Rede', device.network],
          ]}
        />
      </Section>
      {report.stack && (
        <Section id="codigo" title={COPY.stack} lead={COPY.stackLead}>
          <Stack stack={report.stack} />
        </Section>
      )}
      {report.operation === 'playback' && (
        <>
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
        </>
      )}
    </Screen>
  )
}
