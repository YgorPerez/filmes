import type { FailureReport } from '@filmes/engine'
import type { Failure, KeptReport } from '@filmes/engine'
import {
  FAILURE_CLIENTS,
  FAILURE_TEST,
  failureName,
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
import { Item, Items, Section } from './section-parts'
import { Meta } from './meta-line'
import { Facts, FileFacts, Steps } from './report-facts'
import {
  browserOf,
  OPERATIONS,
  tookText,
  whatFacts,
  whereFacts,
} from './report-values'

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
  text: 'O que a pessoa escreveu',
  image: 'Imagem que veio junto',
  noFile: 'Nenhum arquivo chegou a abrir.',
  steps: 'Últimos passos',
  noSteps: 'Nenhum passo registrado.',
  stack: 'No código',
  stackLead: 'De onde o erro saiu, do ponto exato para quem o chamou.',
}

function Stack({ stack }: { stack: NonNullable<FailureReport['stack']> }) {
  return (
    <ol className="flex flex-col gap-2 text-caption">
      {stack.map(({ file, line, column, name }) => {
        const place = [file, line, column].filter(Boolean).join(':')
        return (
          <li key={place} className="flex flex-wrap gap-x-2.5">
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
        <p className="text-fg-2">{FAILURES.unavailable}</p>
      ) : (
        <Items empty={FAILURES.empty}>
          {failures.map((failure) => (
            <Item key={failure.id}>
              <AppLink
                href={failurePath(failure.id)}
                className="flex min-h-control items-center font-semibold underline"
              >
                Falha {failure.id}: {failureName(failure)}
              </AppLink>
              <span className="text-caption font-semibold">
                {failureState(failure)}
              </span>
              <Meta
                parts={[
                  FAILURE_CLIENTS[failure.client],
                  failure.test ? FAILURE_TEST : null,
                  failure.engine ?? null,
                  failureTimes(failure.count),
                  failureAccounts(failure.accounts),
                  shortDate(failure.lastOn),
                ]}
              />
              {(failure.at ?? failure.route) && (
                <Meta parts={[failure.at ?? failure.route ?? null]} />
              )}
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
            ['Página', failure.route],
            ['Cliente', FAILURE_CLIENTS[failure.client]],
            ['Origem', failure.test && FAILURE_TEST],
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
                className="flex min-h-control items-center font-semibold underline"
              >
                {COPY.number(kept.id)}: {failureTitle(kept)}
              </AppLink>
              <Meta
                parts={[
                  dateTime(kept.at),
                  kept.account ?? NO_ACCOUNT,
                  browserOf(kept.report),
                  tookText(kept.report),
                ]}
              />
            </Item>
          ))}
        </Items>
      </Section>
    </Screen>
  )
}

/** What she wrote and sent with it, by "Relatar problema" (#2928). */
function Hers({ text, image }: { text?: string; image: string | null }) {
  return (
    <>
      {text && (
        <Section id="texto" title={COPY.text}>
          <p className="break-words whitespace-pre-wrap">{text}</p>
        </Section>
      )}
      {image && (
        <Section id="imagem" title={COPY.image}>
          <img
            src={`data:image/jpeg;base64,${image}`}
            alt={COPY.image}
            className="max-w-full"
          />
        </Section>
      )}
    </>
  )
}

/** One report, whole. */
export function FailureReportScreen({
  kept,
}: {
  /** `image`: a JPEG in base64 (#2928). */
  kept: KeptReport & { image: string | null }
}) {
  const { report } = kept
  const { film } = report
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
            ...whatFacts(report),
          ]}
        />
      </Section>
      <Hers text={report.text} image={kept.image} />
      <Section id="onde" title={COPY.where}>
        <Facts
          facts={[
            ['Cliente', FAILURE_CLIENTS[report.client]],
            ...whereFacts(report),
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
              <p className="text-fg-2">{COPY.noFile}</p>
            )}
          </Section>
          <Section id="passos" title={COPY.steps}>
            {report.steps ? (
              <Steps steps={report.steps} />
            ) : (
              <p className="text-fg-2">{COPY.noSteps}</p>
            )}
          </Section>
        </>
      )}
    </Screen>
  )
}
