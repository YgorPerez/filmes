import {
  PLAYBACK_TOGGLE_PATH,
  playbackToggleSubmit,
} from '#/content/session-mutations'
import type { OperationsNotice, OperationsRefusal } from '#/content/operations'
import type { PlaybackHousehold } from '#/content/operations-page'
import { PLATFORM_KEYS_PATH, platformKeySubmit } from '#/content/platform-keys'
import { shortDate } from './dates'
import { FoldRow } from './ds/fold-row'
import { Alert, Submit } from './person-parts'
import { Item, Items, Section } from './section-parts'
import { Meta } from './meta-line'
import { ValidatedForm } from './post-form'

// Reprodução liberada (#2610): every Casa on Operações, with the switch that lets it play, and the one
// that lets it use the Chaves do Finder (#3448). Both off for a new Casa. The Casas that asked for the key (#4022) come
// first, each with one answer that turns on both.

const COPY = {
  title: 'Reprodução nas Casas',
  lead: 'Só a Casa liberada aqui recebe fontes e mostra o botão de assistir, no site, no celular e na TV.',
  empty: 'Nenhuma Casa ainda.',
  unavailable: 'Não deu para carregar as Casas. Recarregue a página.',
  members: (n: number) => (n === 1 ? '1 membro' : `${n} membros`),
  on: (day: string) => `Liberada em ${shortDate(day)}`,
  off: 'Sem reprodução',
  enable: 'Liberar',
  disable: 'Bloquear',
  enabling: 'Liberando…',
  disabling: 'Bloqueando…',
  lentOn: (day: string) => `Usa a Chave do Finder desde ${shortDate(day)}`,
  lentOff: 'Sem Chave do Finder',
  lend: 'Autorizar Chave do Finder',
  takeBack: 'Tirar Chave do Finder',
  lending: 'Autorizando…',
  takingBack: 'Tirando…',
  lendTo: (casa: string) => `Autorizar ${casa} a usar a Chave do Finder`,
  takeBackFrom: (casa: string) => `Tirar a Chave do Finder de ${casa}`,
  opens: (n: number) => (n === 1 ? '1 abertura' : `${n} aberturas`),
  checks: (n: number) => (n === 1 ? '1 conferência' : `${n} conferências`),
  through: (counts: string) => `${counts} pela Chave do Finder em 90 dias`,
  noOpens: 'Nenhuma abertura pela Chave do Finder em 90 dias',
  notPlaying:
    'A Casa precisa da reprodução liberada para usar a Chave do Finder.',
  requests: 'Pedidos da Chave do Finder',
  requestsLead:
    'Aprovar libera a reprodução e autoriza a Chave do Finder para a Casa, de uma vez.',
  all: 'Todas as Casas',
  requestedOn: (day: string) => `Pedida em ${shortDate(day)}`,
  approve: 'Aprovar',
  approving: 'Aprovando…',
  approveFor: (casa: string) =>
    `Aprovar ${casa}: liberar a reprodução e a Chave do Finder`,
  refuse: 'Recusar',
  refusing: 'Recusando…',
  refuseFor: (casa: string) => `Recusar o pedido de ${casa}`,
  answered: 'Esse pedido já foi respondido.',
  done: {
    liberada: 'Casa liberada para reproduzir.',
    bloqueada: 'A Casa não reproduz mais.',
    autorizada: 'Casa autorizada a usar a Chave do Finder.',
    desautorizada: 'A Casa não usa mais a Chave do Finder.',
    'pedido-aprovado':
      'Pedido aprovado: a Casa reproduz e usa a Chave do Finder.',
    'pedido-recusado': 'Pedido recusado.',
  } as Partial<Record<OperationsNotice, string>>,
}

function Toggle({ casa }: { casa: PlaybackHousehold }) {
  const on = casa.enabledOn !== null
  return (
    <ValidatedForm
      submit={playbackToggleSubmit}
      values={{ casa: casa.household, liberar: on ? 'nao' : 'sim' }}
      action={PLAYBACK_TOGGLE_PATH}
    >
      {(sending) => (
        <Submit
          disabled={sending}
          aria-label={`${on ? COPY.disable : COPY.enable} ${casa.name}`}
        >
          {sending
            ? on
              ? COPY.disabling
              : COPY.enabling
            : on
              ? COPY.disable
              : COPY.enable}
        </Submit>
      )}
    </ValidatedForm>
  )
}

/** Lets a Casa that plays use the Chaves do Finder, or no more. */
function KeyToggle({ casa }: { casa: PlaybackHousehold }) {
  const on = casa.platformKeyOn !== null
  const label = on ? COPY.takeBack : COPY.lend
  const sendingLabel = on ? COPY.takingBack : COPY.lending
  return (
    <ValidatedForm
      submit={platformKeySubmit}
      values={{
        casa: casa.household,
        acao: on ? 'desautorizar' : 'autorizar',
      }}
      action={PLATFORM_KEYS_PATH}
    >
      {(sending) => (
        <Submit
          disabled={sending}
          aria-label={(on ? COPY.takeBackFrom : COPY.lendTo)(casa.name)}
        >
          {sending ? sendingLabel : label}
        </Submit>
      )}
    </ValidatedForm>
  )
}

/** One of the two answers to a Casa's request. */
function Answer({
  casa,
  approve,
}: {
  casa: PlaybackHousehold
  approve: boolean
}) {
  const label = approve ? COPY.approve : COPY.refuse
  const sendingLabel = approve ? COPY.approving : COPY.refusing
  return (
    <ValidatedForm
      submit={platformKeySubmit}
      values={{
        casa: casa.household,
        acao: approve ? 'aprovar-pedido' : 'recusar-pedido',
      }}
      action={PLATFORM_KEYS_PATH}
    >
      {(sending) => (
        <Submit
          disabled={sending}
          aria-label={(approve ? COPY.approveFor : COPY.refuseFor)(casa.name)}
        >
          {sending ? sendingLabel : label}
        </Submit>
      )}
    </ValidatedForm>
  )
}

/** The Casas that wait for an answer, the first to ask first, and the heading
 * of the list after them; nothing without one. */
function Requests({
  households,
}: {
  households: readonly PlaybackHousehold[]
}) {
  const asking = households
    .filter((casa) => casa.keyRequestedOn !== null)
    .toSorted((a, b) => a.keyRequestedOn!.localeCompare(b.keyRequestedOn!))
  if (asking.length === 0) return null
  return (
    <>
      <section
        aria-labelledby="pedidos-chave"
        className="flex flex-col gap-2 border-b border-line pb-4"
      >
        <h3 id="pedidos-chave" className="text-title-s">
          {COPY.requests}
        </h3>
        <p className="text-body-m text-fg-2">{COPY.requestsLead}</p>
        <Items empty="">
          {asking.map((casa) => (
            <Item
              key={casa.household}
              actions={
                <div className="flex flex-wrap gap-2">
                  <Answer casa={casa} approve />
                  <Answer casa={casa} approve={false} />
                </div>
              }
            >
              <span className="font-semibold">{casa.name}</span>
              <Meta
                parts={[
                  COPY.members(casa.members),
                  COPY.requestedOn(casa.keyRequestedOn!),
                ]}
              />
            </Item>
          ))}
        </Items>
      </section>
      <h3 className="text-title-s">{COPY.all}</h3>
    </>
  )
}

/** What the Casa has: its members, its playback and, when it plays, whether
 * it may use the Chaves do Finder. */
function partsOf(casa: PlaybackHousehold) {
  const members = COPY.members(casa.members)
  if (casa.enabledOn === null) return [members, COPY.off]
  return [
    members,
    COPY.on(casa.enabledOn),
    casa.platformKeyOn === null
      ? COPY.lentOff
      : COPY.lentOn(casa.platformKeyOn),
  ]
}

type Counts = Omit<PlaybackHousehold['platformOpens'][number], 'day'>

/** The opens and, apart, the Conferências, each when there is any. */
const countsOf = ({ opens, checks }: Counts) => [
  ...(opens === 0 ? [] : [COPY.opens(opens)]),
  ...(checks === 0 ? [] : [COPY.checks(checks)]),
]

/** What the Casa opened through the Chaves do Finder (#3452) and, apart from
 * it, its Conferências do arquivo (#3456), day by day in a fold; one that may
 * no longer use them still shows what it did. */
function Opens({ casa }: { casa: PlaybackHousehold }) {
  const days = casa.platformOpens
  if (days.length === 0)
    return casa.platformKeyOn === null ? null : <Meta parts={[COPY.noOpens]} />
  const total = days.reduce(
    (sum, day) => ({
      opens: sum.opens + day.opens,
      checks: sum.checks + day.checks,
    }),
    { opens: 0, checks: 0 },
  )
  return (
    <FoldRow
      rule={false}
      summary={
        <span className="text-caption text-fg-2">
          {COPY.through(countsOf(total).join(' e '))}
        </span>
      }
    >
      <ul className="flex max-w-[360px] flex-col gap-1 text-caption text-fg-2">
        {days.map((counts) => (
          <li
            key={counts.day}
            className="flex flex-wrap justify-between gap-x-4"
          >
            <span>{shortDate(counts.day)}</span>
            <span className="tabular-nums">{countsOf(counts).join(' · ')}</span>
          </li>
        ))}
      </ul>
    </FoldRow>
  )
}

/** The Casas and their switches; `households` is null when the list did
 * not load. */
export function PlaybackSection({
  households,
  notice,
  refusal,
}: {
  households: readonly PlaybackHousehold[] | null
  notice?: OperationsNotice
  refusal?: OperationsRefusal
}) {
  const done = notice && COPY.done[notice]
  return (
    <Section id="reproducao" title={COPY.title} lead={COPY.lead}>
      {refusal === 'sem-reproducao' && <Alert>{COPY.notPlaying}</Alert>}
      {refusal === 'pedido-respondido' && <Alert>{COPY.answered}</Alert>}
      {done && (
        <p role="status" className="text-caption text-fg-2">
          {done}
        </p>
      )}
      {households && <Requests households={households} />}
      {households === null ? (
        <p className="text-fg-2">{COPY.unavailable}</p>
      ) : (
        <Items empty={COPY.empty}>
          {households.map((casa) => (
            <Item
              key={casa.household}
              id={`reproducao-${casa.household}`}
              actions={
                <div className="flex flex-wrap gap-2">
                  {casa.enabledOn !== null && <KeyToggle casa={casa} />}
                  <Toggle casa={casa} />
                </div>
              }
            >
              <span className="font-semibold">{casa.name}</span>
              <Meta parts={partsOf(casa)} />
              <Opens casa={casa} />
            </Item>
          ))}
        </Items>
      )}
    </Section>
  )
}
