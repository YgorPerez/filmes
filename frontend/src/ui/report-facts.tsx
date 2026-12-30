import type { FailureReport } from '@filmes/engine'
import {
  LEFT_FILE,
  LEFT_FILE_LABEL,
  leftFileWords,
} from '@filmes/engine/failure-words'
import { clock, joined, type Fact } from './report-values'

// What a Relatório de falha says, as names and values: an admin reads it in Operações (`failure-report-screen.tsx`),
// and whoever sends one sees the same before it leaves (`report-problem.tsx`, #2928).

/** Names and values, the ones the report does not say left out. */
export function Facts({ facts }: { facts: readonly Fact[] }) {
  return (
    <dl className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-x-3 gap-y-2 text-caption">
      {facts
        .filter(([, value]) => value !== undefined && value !== '')
        .map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-fg-2">{name}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
    </dl>
  )
}

const gigabytes = (bytes: number) =>
  `${(bytes / 1024 ** 3).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} GB`

const CACHES = {
  answered: 'respondeu ao player',
  idle: 'tinha o arquivo e não foi usado',
  none: 'não tinha o arquivo',
  silent: 'não respondeu',
}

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
            file.audioCodec,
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

const audioTold = (name: string, codes?: readonly string[]) =>
  codes?.length ? `${name}: ${codes.join(', ')}` : undefined

export function Steps({
  steps,
}: {
  steps: NonNullable<FailureReport['steps']>
}) {
  return (
    <ol className="flex flex-col gap-2 text-caption">
      {steps.map((step) => (
        <li
          key={[step.ago, step.step, step.reason, step.origin].join(' ')}
          className="flex flex-wrap gap-x-2.5"
        >
          <span className="text-fg-2 tabular-nums">
            {((step.ago ?? 0) / 1000).toLocaleString('pt-BR', {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            })}{' '}
            s antes
          </span>
          <span className="font-semibold">
            {step.step === LEFT_FILE ? LEFT_FILE_LABEL : step.step}
          </span>
          <span>
            {[
              step.step === LEFT_FILE
                ? leftFileWords(step.reason)
                : step.reason,
              step.status ? `HTTP ${step.status}` : undefined,
              step.duration ? `${step.duration} ms` : undefined,
              step.format === 'none' ? undefined : step.format,
              step.origin,
              step.route,
              step.language,
              audioTold('pedido', step.wanted),
              audioTold('anunciado', step.advertised),
              audioTold('no arquivo', step.actual),
              step.position === undefined ? undefined : clock(step.position),
              step.speed
                ? `${Math.round(step.speed / 125_000)} Mb/s`
                : undefined,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </li>
      ))}
    </ol>
  )
}
