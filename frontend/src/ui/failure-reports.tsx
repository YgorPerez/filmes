import type { FailureReport, KeptReport } from '@filmes/engine'
import type { ReactNode } from 'react'
import { filmPath } from '#/content/paths'
import { dateTime } from './dates'
import { AppLink } from './ds/button'
import { Screen } from './ds/page-head'
import { Item, Items, Meta, Section } from './person-parts'

// The Relatórios de falha in Operações (#2924): the newest ones, and each on a page of its own by its number.

const COPY = {
  title: 'Relatórios de falha',
  lead: 'O que falhou no site, com o que é preciso para repetir. Cada um é apagado depois de 30 dias.',
  empty: 'Nenhuma falha nos últimos 30 dias.',
  unavailable: 'Não deu para carregar os relatórios. Recarregue a página.',
  number: (id: number) => `Falha ${id}`,
  noTitle: 'Título desconhecido',
  noAccount: 'Sem Conta',
  what: 'O que falhou',
  where: 'Onde',
  file: 'Arquivo',
  noFile: 'Nenhum arquivo chegou a abrir.',
  steps: 'Últimos passos',
  noSteps: 'Nenhum passo registrado.',
}
const CLIENTS = { site: 'Site', phone: 'Celular', tv: 'TV' }
const OPERATIONS = { playback: 'Reprodução' }

const joined = (parts: readonly (string | number | null | undefined)[]) =>
  parts.filter((p) => p !== undefined && p !== null && p !== '').join(' ')

function titleOf({ title, report }: KeptReport) {
  const { season, episode } = report
  const code =
    season !== undefined && episode !== undefined && `T${season}E${episode}`
  return [title?.title ?? report.film ?? COPY.noTitle, code]
    .filter(Boolean)
    .join(' ')
}

const browserOf = ({ device = {} }: FailureReport) =>
  joined([device.browser, device.browserVersion])

/** "1:02:05", from seconds. */
const clock = (seconds: number) =>
  [seconds / 3600, (seconds / 60) % 60, seconds % 60]
    .map((part) => String(Math.floor(part)).padStart(2, '0'))
    .join(':')

/** The newest reports; `reports` is null when they did not load. */
export function FailureReportsSection({
  reports,
}: {
  reports: readonly KeptReport[] | null
}) {
  return (
    <Section id="falhas" title={COPY.title} lead={COPY.lead}>
      {reports === null ? (
        <p className="text-ink-2">{COPY.unavailable}</p>
      ) : (
        <Items empty={COPY.empty}>
          {reports.map((kept) => (
            <Item key={kept.id}>
              <AppLink
                href={`/operacoes/falhas/${kept.id}`}
                className="flex min-h-touch items-center font-semibold underline"
              >
                {COPY.number(kept.id)}: {titleOf(kept)}
              </AppLink>
              <Meta
                parts={[
                  dateTime(kept.at),
                  kept.account ?? COPY.noAccount,
                  kept.report.code,
                  browserOf(kept.report),
                ]}
              />
            </Item>
          ))}
        </Items>
      )}
    </Section>
  )
}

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
      {titleOf(kept)}
    </AppLink>
  ) : (
    COPY.noTitle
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
            ['Conta', kept.account ?? COPY.noAccount],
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
