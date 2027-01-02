import type { CohortFilters, CohortWeek, PlaybackCohort } from '@filmes/engine'
import { reportFailure } from '@filmes/finder/failure-report'
import type {
  PlayEvent,
  PlaybackMode,
  PlayOpening,
  PlayRoute,
  StartFailure,
  StartSample,
  StartStage,
  StartTrigger,
} from '@filmes/finder/playback-start'
import { plural } from '@filmes/finder/words'
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
} from 'react'
import type {
  PlaybackAnswer,
  PlaybackPart,
  PlaybackQuestion,
} from '#/content/operations-page'
import { refusedByProfile } from '#/content/required'
import { listed, shortDate } from './dates'
import { Select, TextField } from './ds/field'
import { Segmented } from './ds/segmented'
import { StatTile } from './ds/stat-tile'
import { Meta } from './meta-line'
import { Alert, Submit } from './person-parts'
import { useHydrated } from './post-form'
import { Section } from './section-parts'

// The playback diagnostic on Operações (#6271, spec #6262): the two questions of `site-login.ts`, one play by its code
// and the protected totals. It draws what the server answered and counts nothing itself: a number of its own could tell
// of a rare play what the answer holds back (ADR 0010, "Playback cohorts"). The code stays in the field alone.

const MODES: Record<PlaybackMode, string> = {
  cast: 'Chromecast',
  'fire-tv': 'Fire TV',
  'android-tv': 'Android TV',
  'tv-browser': 'Navegador da TV',
  phone: 'Celular',
  computer: 'Computador',
}
const ROUTES: Record<PlayRoute, string> = {
  debrid: 'debrid',
  torrent: 'torrent',
  link: 'link direto',
  relay: 'repasse do Finder',
  local: 'arquivo do aparelho',
  conversion: 'conversão',
  unknown: 'não informada',
}
const OPENINGS: Record<PlayOpening, string> = {
  start: 'Início',
  resume: 'Retomada',
  reopen: 'Reabertura',
}
const SAMPLES: Record<StartSample, string> = {
  real: 'Real',
  'own-copy': 'Cópia própria',
  controlled: 'Controle',
  cold: 'Controle a frio',
  warm: 'Controle a quente',
  resumed: 'Controle de retomada',
}
const PARTS: Record<PlaybackPart['part'], string> = {
  whole: 'Linha do tempo',
  sender: 'Aparelho que enviou',
  receiver: 'Chromecast',
}
const TRIGGERS: Record<StartTrigger, string> = {
  'tv-selected': 'Escolha da TV',
  play: 'Assistir',
  resume: 'Continuar',
  'file-confirmed': 'Arquivo confirmado',
  'countdown-ended': 'Fim da contagem do próximo episódio',
  'wait-skipped': 'Contagem pulada',
  reopen: 'Pediu de novo após uma falha',
}
const STAGES: Record<StartStage, string> = {
  connection: 'Conexão com a TV',
  receiver: 'Abertura do receptor',
  player: 'Abertura do player',
  progress: 'Leitura do progresso',
  list: 'Lista de fontes',
  preparation: 'Preparação do arquivo',
  conversion: 'Conversão',
  buffering: 'Carga do vídeo',
}
const FAILURES: Record<StartFailure, string> = {
  'no-source': 'Nenhuma fonte',
  refused: 'Recusada',
  network: 'Sem resposta da rede',
  connection: 'A TV não conectou',
  media: 'O arquivo não tocou',
}
const SOUNDS = {
  playing: 'Tocando',
  stopped: 'Parado',
  none: 'O arquivo não tem som',
  unknown: 'Não medido',
}
const EVENTS: Record<PlayEvent['type'], string> = {
  started: 'Intenção de assistir',
  stage: 'Etapa concluída',
  firstByte: 'Primeiro byte',
  decoderReady: 'Decodificador pronto',
  retry: 'Nova tentativa',
  picture: 'Imagem',
  sound: 'Som',
  pause: 'Pausa',
  seek: 'Salto',
  change: 'Troca pedida',
  left: 'Saída',
  ended: 'Fim do vídeo',
  failed: 'Falha',
  lost: 'Ninguém contou o resto',
  seen: 'Ainda aberto',
  candidate: 'Arquivo candidato',
  requested: 'Arquivo pedido',
  effective: 'Arquivo em uso',
  conditions: 'Condições',
  stall: 'Travou',
  recovered: 'Voltou a tocar',
  resumed: 'Saiu da pausa',
  switch: 'Trocou de arquivo',
  cancelled: 'Cancelada',
  gap: 'Observações perdidas',
  mediaError: 'Erro do player',
  playing: 'Tocando',
  question: 'Pergunta na tela',
  pickCancelled: 'Escolha cancelada',
  recovering: 'Recuperando',
}
/** What the engine names in `missing`. */
const MISSING: Readonly<Record<string, string>> = {
  sender: 'Relato do aparelho que enviou',
  receiver: 'Relato do Chromecast',
  intent: 'Intenção de assistir',
  firstByte: 'Primeiro byte',
  decoderReady: 'Decodificador pronto',
  motion: 'Imagem em movimento',
  sound: 'Som',
  effective: 'Arquivo em uso',
  termination: 'Fim da reprodução',
}

const COPY = {
  title: 'Diagnóstico da reprodução',
  lead: 'Consulta só para administradores. A resposta é a mesma do comando e não diz de quem é a reprodução nem qual é o título.',
  sample: 'Reproduções',
  real: 'Reais',
  controls: 'Controles',
  asking: 'Consultando…',
  forbidden:
    'Só para administradores. Entre de novo com uma Conta de administrador.',
  otherProfile:
    'O seu perfil não está mais aberto neste navegador. Volte a ele e recarregue a página.',
  unavailable: 'Não deu para ler o diagnóstico agora. Tente daqui a pouco.',
  failed: 'Não deu para consultar. Confira a conexão e tente de novo.',
  one: {
    title: 'Uma reprodução',
    code: 'Código da reprodução',
    hint: 'Está em “Diagnóstico da última reprodução”, nos Ajustes do Finder de quem assistiu. O registro dura 7 dias.',
    send: 'Ver a reprodução',
    invalid:
      'Cole o código inteiro, como aparece nos Ajustes do Finder de quem assistiu.',
    found: (n: number) =>
      `Reprodução encontrada, com ${plural(n, 'registro', 'registros')}.`,
    none: (controls: boolean) =>
      `Nada guardado com esse código entre ${controls ? 'os controles' : 'as reproduções reais'}. O código não existe, passou dos 7 dias ou é de ${controls ? 'uma reprodução real' : 'um controle'}. A resposta é a mesma nos três casos.`,
    clocks:
      'Cada aparelho conta pelo próprio relógio. Não compare os tempos de um com os do outro.',
    missing: 'Não observado',
    missingLead: 'Ninguém mediu. Isso não prova que não aconteceu.',
    cutOff:
      'Interrompida. O app ou a página fechou sem registrar o fim. Não dá para saber quando.',
    silent:
      'Parou de dar notícia. Isso não prova que foi interrompida: o aparelho pode estar suspenso ou sem rede.',
    noEnd:
      'Sem fim registrado. Deu notícia há poucos minutos e pode estar aberta.',
    lost: (from: number, to: number) =>
      from === to ? `Observação ${from}` : `Observações ${from} a ${to}`,
    head: ['Nº', 'Tempo', 'O que aconteceu'],
  },
  groups: {
    title: 'Grupos de reproduções',
    lead: 'Conta semanas inteiras e só grupos grandes o bastante para não apontar uma reprodução.',
    mode: 'Modo',
    route: 'Rota',
    opening: 'Abertura',
    version: 'Versão do app',
    versionHint: 'O código inteiro da versão, como 1150.',
    anyMode: 'Todos',
    any: 'Todas',
    send: 'Ver os totais',
    invalid: 'Escreva a versão como um número inteiro, como 1150.',
    totals: 'Totais',
    asked: 'Pedido',
    applied: 'Contado',
    dropped: (names: readonly string[]) =>
      names.length === 1
        ? `Filtro ignorado: ${names[0]}. Nenhum grupo com ele tinha reproduções bastantes, ou não havia nenhuma. Os totais são do grupo maior.`
        : `Filtros ignorados: ${listed(names)}. Nenhum grupo com eles tinha reproduções bastantes, ou não havia nenhuma. Os totais são do grupo maior.`,
    plays: 'reproduções',
    passed: 'passaram',
    missed: 'perderam',
    inconclusive: 'inconclusivas',
    verdicts:
      'Passa quem começa em até 8 segundos e toca os 10 seguintes sem parar.',
    step: (step: number) =>
      `“≥” quer dizer no mínimo. Cada parte somada é arredondada para baixo, de ${step} em ${step}, e um “≥ 0” pode esconder algumas reproduções.`,
    none: 'Nenhuma semana pôde ser contada. Isso não quer dizer zero reproduções.',
    told: (weeks: number) => `Totais de ${plural(weeks, 'semana', 'semanas')}.`,
    weeks: 'Semanas contadas (UTC)',
    withheld: 'Semanas sem contagem (UTC), com poucas reproduções ou nenhuma',
    noWeeks: 'nenhuma',
    mayOmit: (minimum: number) =>
      `Pode haver reproduções fora destes totais, por serem de grupos com menos de ${minimum}. Este aviso aparece em toda resposta e não diz se há.`,
  },
}

type Ask = (question: PlaybackQuestion) => Promise<PlaybackAnswer>
/** `Ask`, with null for who may not ask: the section says so, and starts
 * over. */
type Guarded = (question: PlaybackQuestion) => Promise<PlaybackAnswer | null>

const seconds = (ms: number) =>
  `${(ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} s`

/** One question at a time. What came is taken away as the question changes,
 * even what is still on its way: no answer stands beside another question. */
function useQuestion(ask: Guarded) {
  const turn = useRef(0)
  const [state, setState] = useState<{
    asking?: true
    answer?: PlaybackAnswer | 'failed'
  }>({})
  async function send(question: PlaybackQuestion) {
    const mine = ++turn.current
    setState({ asking: true })
    const answer = await ask(question).catch((error: unknown) => {
      reportFailure({ operation: 'page', error })
      return 'failed' as const
    })
    if (mine === turn.current) setState(answer === null ? {} : { answer })
  }
  function clear() {
    turn.current++
    setState({})
  }
  return { ...state, send, clear }
}

/** Why there is no answer, or null when there is one. */
function refusalOf(
  answer: PlaybackAnswer | 'failed' | undefined,
  invalid: string,
) {
  if (answer === undefined) return null
  if (answer === 'failed') return COPY.failed
  if (answer.status === 200) return null
  return answer.status === 400 ? invalid : COPY.unavailable
}

/** A question and its answer. The browser sends no form of it: before the page
 * hydrates it takes nothing, and no field has a name. */
function Question({
  title,
  lead,
  send,
  asking = false,
  refusal,
  said,
  controls,
  onControls,
  onAsk,
  fields,
  children,
}: {
  title: string
  lead?: string
  send: string
  asking?: boolean
  refusal: string | null
  /** The answer in a few words, which the screen reader hears. */
  said?: string
  controls: boolean
  onControls: (controls: boolean) => void
  onAsk: () => void
  fields: ReactNode
  children: ReactNode
}) {
  const id = useId()
  const submit = (event: SyntheticEvent) => {
    event.preventDefault()
    if (!asking) onAsk()
  }
  return (
    <section
      aria-labelledby={id}
      className="flex min-w-0 flex-col gap-3.5 border-t border-line pt-4"
    >
      <h3 id={id} className="text-title-s">
        {title}
      </h3>
      {lead && <p className="-mt-2 text-body-m text-fg-2">{lead}</p>}
      <form
        inert={!useHydrated()}
        onSubmit={submit}
        className="flex flex-col gap-3.5"
      >
        {fields}
        <div className="max-w-[360px]">
          <Segmented
            label={COPY.sample}
            showLabel
            options={[
              { value: 'real', label: COPY.real },
              { value: 'controls', label: COPY.controls },
            ]}
            value={controls ? 'controls' : 'real'}
            onChange={(value) => onControls(value === 'controls')}
          />
        </div>
        {/* Not `disabled`, which would take the focus away. */}
        <Submit aria-disabled={asking || undefined}>{send}</Submit>
      </form>
      {refusal && <Alert>{refusal}</Alert>}
      <p role="status" className="text-body-m text-fg-2 empty:hidden">
        {asking ? COPY.asking : said}
      </p>
      {children}
    </section>
  )
}

const fileOf = ({ file, route }: { file: number; route: PlayRoute }) =>
  `Arquivo ${file}, ${ROUTES[route]}`

/** `null` is what the player could not measure, never a zero. */
const measured = <T,>(value: T | null, say: (value: T) => string) =>
  value === null ? null : say(value)

function conditionsOf(event: Extract<PlayEvent, { type: 'conditions' }>) {
  const speed = measured(
    event.bytesPerSecond,
    (bytes) =>
      `${((bytes * 8) / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} Mb/s`,
  )
  const sound = measured(event.audioAdvancing, (on) =>
    on ? 'tocando' : 'parado',
  )
  const picture = measured(event.videoAdvancing, (on) =>
    on ? 'em movimento' : 'parada',
  )
  const subtitles = measured(event.subtitles, (on) =>
    on ? 'ligada' : 'desligada',
  )
  return [
    `Velocidade: ${speed ?? 'não medida'}`,
    `Reserva: ${measured(event.reserveMs, seconds) ?? 'não medida'}`,
    `Som: ${sound ?? 'não medido'}`,
    `Imagem: ${picture ?? 'não medida'}`,
    `Legenda: ${subtitles ?? 'não medida'}`,
  ].join(' · ')
}

/** What an observation says besides its name. */
function detailOf(
  event: PlaybackPart['entries'][number],
  gaps: PlaybackPart['gaps'],
) {
  switch (event.type) {
    case 'started':
      return TRIGGERS[event.trigger]
    case 'stage':
      return `${STAGES[event.stage]}, desde ${seconds(event.from)}`
    case 'picture':
      return event.moving ? 'Em movimento' : 'Parada'
    case 'sound':
      return SOUNDS[event.state]
    case 'failed':
      return FAILURES[event.why]
    case 'candidate':
    case 'requested':
    case 'effective':
      return fileOf(event)
    case 'conditions':
      return conditionsOf(event)
    case 'gap': {
      const gap = gaps.find(
        ({ from, to }) => from <= event.order && event.order <= to,
      )
      return gap && gap.from !== gap.to ? `Da ${gap.from} à ${gap.to}` : null
    }
    default:
      return null
  }
}

/** What nobody observed, apart from what happened. */
function Missing({ missing, gaps }: Pick<PlaybackPart, 'missing' | 'gaps'>) {
  const id = useId()
  if (missing.length + gaps.length === 0) return null
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-1.5 rounded-md bg-sunken p-3"
    >
      <h5 id={id} className="text-control-s">
        {COPY.one.missing}
      </h5>
      <p className="text-caption text-fg-2">{COPY.one.missingLead}</p>
      <ul className="list-disc pl-5 text-body-m">
        {missing.map((name) => (
          <li key={name}>{MISSING[name] ?? name}</li>
        ))}
        {gaps.map(({ from, to }) => (
          <li key={from}>{COPY.one.lost(from, to)}</li>
        ))}
      </ul>
    </section>
  )
}

/** What is known of a play with no end; nothing of one that has it. */
function endOf({ cutOff, silent, missing }: PlaybackPart) {
  if (cutOff) return COPY.one.cutOff
  if (silent) return COPY.one.silent
  return missing.includes('termination') && COPY.one.noEnd
}

function Part({ part }: { part: PlaybackPart }) {
  const id = useId()
  const { entries, gaps, missing } = part
  const end = endOf(part)
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <div className="flex flex-col gap-0.5">
        <h4 id={id} className="text-title-s">
          {PARTS[part.part]}
        </h4>
        <Meta parts={[MODES[part.mode], SAMPLES[part.sample]]} />
      </div>
      {end && <p className="text-body-m">{end}</p>}
      <Missing missing={missing} gaps={gaps} />
      {/* Whole, with no scroll of its own: a stall at the end is in sight. */}
      <div className="overflow-clip rounded-md border border-line">
        <table
          aria-labelledby={id}
          className="w-full text-left text-caption tabular-nums"
        >
          <thead className="bg-sunken font-bold">
            <tr>
              {COPY.one.head.map((name) => (
                <th
                  key={name}
                  scope="col"
                  className="px-2.5 py-1.5 whitespace-nowrap"
                >
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {entries.map((event) => {
              const detail = detailOf(event, gaps)
              return (
                <tr key={event.order} className="border-t border-line">
                  <td className="px-2.5 py-2 align-top text-fg-2">
                    {event.order}
                  </td>
                  <td className="px-2.5 py-2 align-top whitespace-nowrap">
                    {seconds(event.at)}
                  </td>
                  <td className="w-full px-2.5 py-2 align-top">
                    <span className="block font-semibold">
                      {EVENTS[event.type]}
                    </span>
                    {detail && (
                      <span className="block text-fg-2">{detail}</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** One play by its code. */
function OnePlay({ ask }: { ask: Guarded }) {
  const [code, setCode] = useState('')
  const [controls, setControls] = useState(false)
  const { asking, answer, send, clear } = useQuestion(ask)
  const parts = answer === 'failed' ? undefined : answer?.parts
  const seen = parts?.reduce((sum, { entries }) => sum + entries.length, 0)
  return (
    <Question
      title={COPY.one.title}
      send={COPY.one.send}
      asking={asking}
      refusal={refusalOf(answer, COPY.one.invalid)}
      said={
        parts &&
        (parts.length === 0
          ? COPY.one.none(controls)
          : COPY.one.found(seen ?? 0))
      }
      controls={controls}
      onControls={(next) => {
        setControls(next)
        clear()
      }}
      onAsk={() => void send({ code: code.trim(), controls })}
      fields={
        <TextField
          label={COPY.one.code}
          hint={COPY.one.hint}
          required
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={code}
          onChange={(event) => {
            setCode(event.target.value)
            clear()
          }}
        />
      }
    >
      {parts && parts.length > 1 && (
        <p className="text-body-m text-fg-2">{COPY.one.clocks}</p>
      )}
      {parts?.map((part) => (
        <Part key={part.part} part={part} />
      ))}
    </Question>
  )
}

const FILTERS = ['mode', 'version', 'route', 'opening'] as const
type Filter = (typeof FILTERS)[number]

/** The name of `value` in `names`, or the value a newer server has. */
const nameIn = (names: Readonly<Record<string, string>>, value: string) =>
  names[value] ?? value

/** A filter in words, or null when it was not asked. */
function filterName(filters: CohortFilters, name: Filter) {
  const value = filters[name]
  if (value === undefined) return null
  const text = String(value)
  if (name === 'mode') return nameIn(MODES, text)
  if (name === 'version') return `Versão ${text}`
  if (name === 'route') return `Rota: ${nameIn(ROUTES, text)}`
  return nameIn(OPENINGS, text)
}

const groupName = (filters: CohortFilters, controls: boolean) =>
  [
    controls ? COPY.controls : COPY.real,
    ...FILTERS.map((name) => filterName(filters, name)),
  ]
    .filter((name) => name !== null)
    .join(' · ')

const weeksIn = (weeks: readonly CohortWeek[]) =>
  weeks.length === 0
    ? COPY.groups.noWeeks
    : weeks
        .map(({ from, to }) => `${shortDate(from)} a ${shortDate(to)}`)
        .join('; ')

/** The totals, and everything that says what they are of. */
function Totals({
  cohort,
  controls,
}: {
  cohort: PlaybackCohort
  controls: boolean
}) {
  const id = useId()
  const { asked, applied, dropped, totals } = cohort
  const words = COPY.groups
  const names = dropped.flatMap((name) => filterName(asked, name) ?? [])
  const facts = [
    [words.asked, groupName(asked, controls)],
    ...(totals ? [[words.applied, groupName(applied, controls)]] : []),
    [words.weeks, weeksIn(cohort.weeks)],
    [words.withheld, weeksIn(cohort.withheld)],
  ] as const
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h4 id={id} className="text-title-s">
        {words.totals}
      </h4>
      {names.length > 0 && (
        <p className="rounded-md bg-sunken p-3 text-body-m">
          {words.dropped(names)}
        </p>
      )}
      {totals && (
        <>
          <div className="grid grid-cols-2 gap-2 min-[900px]:grid-cols-4">
            {(['plays', 'passed', 'missed', 'inconclusive'] as const).map(
              (name) => (
                <StatTile
                  key={name}
                  value={`≥ ${totals[name].toLocaleString('pt-BR')}`}
                  label={words[name]}
                />
              ),
            )}
          </div>
          <p className="text-caption text-fg-2">
            {words.verdicts} {words.step(cohort.step)}
          </p>
        </>
      )}
      <ul className="flex flex-col gap-1 text-body-m">
        {facts.map(([name, value]) => (
          <li key={name}>
            <span className="font-semibold">{name}:</span> {value}
          </li>
        ))}
      </ul>
      <p className="text-body-m text-fg-2">{words.mayOmit(cohort.minimum)}</p>
    </section>
  )
}

const optionsOf = (any: string, names: Readonly<Record<string, string>>) => [
  { value: '', label: any },
  ...Object.entries(names).map(([value, label]) => ({
    value,
    label: label.charAt(0).toUpperCase() + label.slice(1),
  })),
]

/** The totals of many plays, by what they have in common. */
function Groups({ ask }: { ask: Guarded }) {
  const [filters, setFilters] = useState({
    mode: '',
    version: '',
    route: '',
    opening: '',
  })
  const [controls, setControls] = useState(false)
  const { asking, answer, send, clear } = useQuestion(ask)
  const cohort = answer === 'failed' ? undefined : answer?.cohort
  const words = COPY.groups
  const choose =
    (name: Filter) =>
    ({ target }: { target: { value: string } }) => {
      setFilters((now) => ({ ...now, [name]: target.value }))
      clear()
    }
  /** Only what she filled in. The server alone says what is a version. */
  function question(): CohortFilters {
    const { mode, route, opening } = filters
    const version = filters.version.trim()
    return {
      ...(mode && { mode }),
      ...(version && { version: Number(version) }),
      ...(route && { route }),
      ...(opening && { opening }),
    }
  }
  return (
    <Question
      title={words.title}
      lead={words.lead}
      send={words.send}
      asking={asking}
      refusal={refusalOf(answer, words.invalid)}
      said={
        cohort && (cohort.totals ? words.told(cohort.weeks.length) : words.none)
      }
      controls={controls}
      onControls={(next) => {
        setControls(next)
        clear()
      }}
      onAsk={() => void send({ cohort: question(), controls })}
      fields={
        <div className="grid grid-cols-1 gap-3.5 min-[600px]:grid-cols-2">
          <Select
            label={words.mode}
            options={optionsOf(words.anyMode, MODES)}
            value={filters.mode}
            onChange={choose('mode')}
          />
          <TextField
            label={words.version}
            hint={words.versionHint}
            inputMode="numeric"
            autoComplete="off"
            value={filters.version}
            onChange={choose('version')}
          />
          <Select
            label={words.route}
            options={optionsOf(words.any, ROUTES)}
            value={filters.route}
            onChange={choose('route')}
          />
          <Select
            label={words.opening}
            options={optionsOf(words.any, OPENINGS)}
            value={filters.opening}
            onChange={choose('opening')}
          />
        </div>
      }
    >
      {cohort && <Totals cohort={cohort} controls={controls} />}
    </Question>
  )
}

/** The two questions of the restricted playback report; `ask` takes them to
 * the server, and nothing is asked before she does. Who may no longer ask one
 * may see neither: both start over, answers and code gone, and what is still
 * on its way comes to a visit that ended. */
export function DiagnosticSection({ ask }: { ask: Ask }) {
  const [{ visit, closed }, setAccess] = useState<{
    visit: number
    closed?: string
  }>({ visit: 0 })
  const notice = useRef<HTMLDivElement>(null)
  // The button she pressed left with the visit, and the focus with it.
  useEffect(() => {
    if (visit > 0 && document.activeElement === document.body)
      notice.current?.focus()
  }, [visit])

  const close = (why: string) =>
    setAccess((now) =>
      now.visit === visit ? { visit: visit + 1, closed: why } : now,
    )
  const guarded: Guarded = async (question) => {
    setAccess((now) => (now.closed ? { visit: now.visit } : now))
    const answer = await ask(question).catch((error: unknown) => {
      // Expected, so no Relatório de falha (`content/required.ts`).
      if (refusedByProfile(error)) return null
      throw error
    })
    if (answer && answer.status !== 403) return answer
    close(answer ? COPY.forbidden : COPY.otherProfile)
    return null
  }
  return (
    <Section id="diagnostico" title={COPY.title} lead={COPY.lead}>
      {closed && (
        <div ref={notice} tabIndex={-1} className="scroll-mt-24 outline-none">
          {/* The banner of the site announces another profile by itself. */}
          {closed === COPY.otherProfile ? (
            <p className="text-body-m">{closed}</p>
          ) : (
            <Alert>{closed}</Alert>
          )}
        </div>
      )}
      <OnePlay key={`one-${visit}`} ask={guarded} />
      <Groups key={`groups-${visit}`} ask={guarded} />
    </Section>
  )
}
