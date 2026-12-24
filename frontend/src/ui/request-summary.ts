import { SAVE_REFUSALS } from '@filmes/finder/words'
import { sessionListState } from '#/content/request-fields'
import { LIST_FILTERS } from './gallery-query'
import type { KeyboardEvent } from 'react'
import { type FeedbackRefusal } from '#/content/session-request'
import type { SessionRequestForm } from '#/content/request-form'
import {
  SESSION_PARAMS,
  fieldsOf,
  LIST_GROUPS,
  listFieldsOf,
} from '#/content/gallery-search'
import { SESSIONS } from './billboard-lines'
import type {
  PanelSlider,
  PopularTag,
  TagMatch,
  SeenReaction,
} from '@filmes/engine'
import { WATCH } from '@filmes/finder/watch-offers'
import { ASK_FILM } from '@filmes/finder/ask-words'
import { CYCLE_WORDS } from '@filmes/finder/filter-cycle'
import {
  OFFER_WORDS,
  ONLY_MOODS,
  ONLY_OURS_WORDS,
} from '@filmes/finder/ask-fields'
import {
  askRowLines as rowLines,
  durationOf,
  kindIn as kindOf,
  listSizeOf as sizeOf,
  movedSteps,
  requestLine,
  type NightExtras,
  type RowContext,
} from '@filmes/finder/ask-lines'
import { TELL } from '@filmes/finder/tell'
import type { SessionLinkView } from '#/platform/session-link'
import { openStorage } from './billboard-marks'
import { listed as inWords } from './dates'

// What a Programa (#402) or a Casa's Padrões (#489) mark, in one line, as the bar says the night: "leve, pra rir ·
// nada assustador · com criança". A Casa's Painel steps (#505) lead it, as the Painel's line has them.

/** The fields a Programa or a Casa marks. */
type PresetSummaryFields = {
  readonly moods?: readonly string[]
  readonly noMoods?: readonly string[]
  /** `false` on a form only: off tonight (#1116). */
  readonly child?: number | false
  readonly maxDuration?: number
  readonly since?: number
  readonly until?: number
  readonly language?: string
  readonly unseen?: boolean
  readonly noSlow?: boolean
  readonly noViolence?: boolean
  readonly noSad?: boolean
  readonly onlyOurs?: object
  /** The Painel's steps off the default, by slider (#505). */
  readonly panel?: Readonly<Record<string, number>>
}

/** What a Programa marks, as the bar says the night: the Painel's steps
 * of `sliders`, its Climas, then its Restrições ("Desconhecido · leve, pra
 * rir · nada assustador · com criança"). */
export function presetSummary(
  fields: PresetSummaryFields,
  sliders: readonly PanelSlider[] = [],
): string {
  const { night, presetSummary: said } = SESSIONS.form
  return [
    ...movedSteps(sliders, fields.panel),
    fields.moods && fields.moods.length > 0 ? fields.moods.join(', ') : null,
    fields.noMoods && fields.noMoods.length > 0
      ? night.noMoods(fields.noMoods)
      : null,
    typeof fields.child !== 'number' ? null : night.child(String(fields.child)),
    durationOf(fields.maxDuration),
    fields.since === undefined ? null : said.since(fields.since),
    fields.until === undefined ? null : said.until(fields.until),
    fields.language === undefined ? null : said.language(fields.language),
    fields.noSlow ? night.noSlow : null,
    fields.noViolence ? night.noViolence : null,
    fields.noSad ? night.noSad : null,
    fields.unseen ? night.unseen : null,
    fields.unseen === false ? night.seenToo : null,
    fields.onlyOurs ? night.onlyOurs : null,
  ]
    .filter((item): item is string => item !== null)
    .join(' · ')
}

// Whether the form still asks what a Programa set (#1103): its chip stays marked while it does. The child's age
// refines the Programa, so any age holds a Programa that asks for a child.

const includes = (
  set: readonly string[] | undefined,
  now: readonly string[] | undefined,
) => {
  const asked = new Set(now)
  return (set ?? []).every((value) => asked.has(value))
}

const same = <T>(set: T | undefined, now: T | undefined) =>
  set === undefined || set === now

const flag = (set: boolean | undefined, now: boolean | undefined) =>
  set === undefined || set === (now === true)

/** Whether `now`, the form as it is, still asks every field `preset`
 * sets. */
export function presetHolds(
  preset: PresetSummaryFields,
  now: PresetSummaryFields,
): boolean {
  return (
    includes(preset.moods, now.moods) &&
    includes(preset.noMoods, now.noMoods) &&
    (preset.child === undefined || typeof now.child === 'number') &&
    same(preset.maxDuration, now.maxDuration) &&
    same(preset.since, now.since) &&
    same(preset.until, now.until) &&
    same(preset.language, now.language) &&
    // "Só o que ninguém viu" is on unless turned off (#996).
    (preset.unseen === undefined || preset.unseen === (now.unseen !== false)) &&
    flag(preset.noSlow, now.noSlow) &&
    flag(preset.noViolence, now.noViolence) &&
    flag(preset.noSad, now.noSad) &&
    (preset.onlyOurs === undefined || now.onlyOurs !== undefined) &&
    Object.entries(preset.panel ?? {}).every(
      ([slider, step]) => now.panel?.[slider] === step,
    )
  )
}

export const REQUEST_WORDS = {
  /** The line under the chip that filled the request (#1504). */
  filled: {
    household: (name: string) =>
      `${name} preencheu o pedido. Confira ou mude o que quiser.`,
    preset: (name: string) =>
      `O Programa ${name} preencheu o pedido. Confira ou mude o que quiser.`,
  },
  /** The Climas' one list and its switch (#1580). */
  clima: {
    chips: 'Climas',
    hint: CYCLE_WORDS.hint,
    stateOf: (mood: string, state: 'include' | 'exclude') =>
      state === 'include' ? mood : `nada de ${mood}`,
    only: ONLY_MOODS.title,
    onlyHint: ONLY_MOODS.hint,
    /** The line with the switch on: "só leve e pra rir". */
    onlyLine: (moods: readonly string[]) => `só ${inWords(moods)}`,
  },
  clear: 'Limpar',
  decades: 'Década',
  exactYear: 'Ano exato',
  /** "anos 90", "anos 2000": the Galeria's word too (#1556). */
  decade: LIST_FILTERS.decadeOf,
  rating: 'Nota no IMDb',
  gallery: OFFER_WORDS,
} as const

/** Enter in a field of O que assistir? never opens the Session half filled: in
 * the sentence it reads it, in a Programa's name it saves it, and the
 * searches keep their own (#2956). */
export function askEnter(event: KeyboardEvent<HTMLFormElement>) {
  if (event.key !== 'Enter') return
  const target = event.target as HTMLElement
  if (!(target instanceof HTMLInputElement)) return
  if (target.name === 'buscar' || target.name === 'pessoa-nova') return
  if (target.getAttribute('role') === 'combobox') return
  event.preventDefault()
  const button = { pedido: 'ler', 'programa-nome': 'salvar-programa' }[
    target.name
  ]
  if (button)
    target.form
      ?.querySelector<HTMLButtonElement>(`button[name="${button}"]`)
      ?.click()
}






const text = (data: FormData, name: string) => {
  const value = data.get(name)
  return typeof value === 'string' ? value : undefined
}

/** The Presentes the form holds: the chips marked, and never the select
 * of "Chamar mais alguém" left on "Escolha" (#1156). */
export const presentOf = (data: FormData) =>
  data
    .getAll('presentes')
    .map(String)
    .filter((slug) => slug !== '')

/** The kind the form asks. */
export const kindIn = (data: FormData | null) =>
  data ? kindOf(fieldsOf(data)) : {}

/** The films the form asks: its "Quantos títulos", or the default. */
export const listSizeOf = (data: FormData | null) =>
  sizeOf(data ? text(data, 'quantos') : undefined)

/** What the form asks besides who, as the request line says it. */
export const requestOf = (data: FormData, extras: NightExtras) =>
  requestLine(fieldsOf(data), extras)

/** The rows of O que assistir? and Editar o pedido, each with what it holds. */
export const askRowLines = (data: FormData, context: RowContext) =>
  rowLines(fieldsOf(data), context)

// The tag picker's chips (#588): the tags the Dono chose, as the Painel keeps them (`usePanel`) and the summary line
// says them.

/** A chosen tag: its English name (what the engine takes) and how it
 * reads. The tags that keep only their films are the filter sheet's
 * (#989), not chips. */
export type TagChip = {
  readonly name: string
  readonly label: string
}

/** How a tag reads: its pt-BR label, else its name. */
export const labelOf = (tag: Pick<TagMatch, 'name' | 'label'>) =>
  tag.label ?? tag.name

/** The chips a request asked for, labelled by the popular tags when one
 * of them is the tag; a tag that keeps only its films is on the filter
 * sheet instead. */
export function startingTags(
  asked: { tags?: readonly string[]; onlyTags?: readonly string[] },
  popular: readonly PopularTag[],
): TagChip[] {
  const only = new Set(asked.onlyTags)
  const names = [...new Set(asked.tags ?? [])].filter((n) => !only.has(n))
  return names.map((name) => {
    const known = popular.find((tag) => tag.name === name)
    return { name, label: known ? labelOf(known) : name }
  })
}

/** The summary line's items for the chips: "heist". */
export const tagsSummary = (chips: readonly TagChip[]) =>
  chips.map((chip) => chip.label)

/** Só o que temos on the forms (#500). */
export const ONLY_OURS = {
  ...ONLY_OURS_WORDS,
  /** Instead of `lead`, on the edit of a Session asked with the Casa's
   * Coleção and no service (#656, #2980). */
  collectionLead:
    'Só entra o que está na Coleção da Casa. Um serviço marcado entra junto.',
  /** Under the chip, with the Casa's services: "Netflix e Max, da Casa do
   * Bruno". */
  fromHousehold: (services: readonly string[], household: string) =>
    `${onlyOursOpenListed(services)}, da ${household}`,
  /** A service TMDB's list does not name now. */
  unknownName: (id: number) => `serviço ${id}`,
  /** TMDB's list did not open, and there is nothing marked to show. */
  noList:
    'Não deu para abrir a lista de serviços agora. Tente de novo daqui a pouco.',
  /** On the Casa's Padrões: the services are the Casa's. */
  householdLead: 'usa os Serviços da Casa',
  /** JustWatch's credit wherever its data shows (#482). */
  attribution: WATCH.attribution,
} as const

/** "Netflix", "Netflix e Max", "Netflix, Max e Globoplay". */
function onlyOursOpenListed(names: readonly string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`
}

type Asked = Partial<
  Pick<
    SessionRequestForm,
    'filters' | 'onlyMoods' | 'noMoods' | 'onlyTags' | 'withPeople'
  >
>

/** The names the sheet's fields post under. */
const LIST_NAMES: ReadonlySet<string> = new Set(
  LIST_GROUPS.flatMap((group) => [
    SESSION_PARAMS[group].include,
    SESSION_PARAMS[group].exclude,
  ]),
)

/** A form's `data` with the sheet's fields of `asked` in place of its own:
 * the edit form as it came before the Cartaz filled a list filter in
 * (#1221). */
export function withListsOf(data: FormData, asked: Asked): FormData {
  const out = new FormData()
  for (const [name, value] of data)
    if (!LIST_NAMES.has(name)) out.append(name, value)
  for (const [name, value] of listFieldsOf(
    sessionListState(asked),
    SESSION_PARAMS,
  ))
    out.append(name, value)
  return out
}

// "Por causa de" (#1116): the youngest child among the Presentes a form has marked, for the child Restrição's box.

/** A Pessoa the form offers, with her age when she is a child. */
export type ChildPerson = {
  readonly person: string
  readonly name: string
  readonly childAge?: number
  readonly childBirthYear?: number
}

/** The youngest child marked: her age, her name and, when known, the year
 * she was born. */
export type YoungestChild = { age: number; name: string; birthYear?: number }

/** The youngest child among `present` (slugs), with her name; null with
 * none. On a tie, the first offered. */
export function youngestPresent(
  people: readonly ChildPerson[],
  present: readonly string[],
): YoungestChild | null {
  const marked = new Set(present)
  let youngest: YoungestChild | null = null
  for (const p of people)
    if (
      p.childAge !== undefined &&
      marked.has(p.person) &&
      (youngest === null || p.childAge < youngest.age)
    )
      youngest = {
        age: p.childAge,
        name: p.name,
        ...(p.childBirthYear !== undefined && { birthYear: p.childBirthYear }),
      }
  return youngest
}

export const FEEDBACK = {
  /** The way back names where it goes (#1358): the Sessão. */
  back: 'Sessão',
  unavailable: 'Não deu para abrir a Sessão. O erro ficou registrado.',

  form: {
    title: TELL.title,
    unknown: 'Não encontrei essa Sessão.',
    unknownLead: 'O endereço pode estar errado, ou a Sessão é de outro Dono.',
    /** The Session was told already (#272): what they saw, and the way to
     * it. */
    told: (title: string | null) =>
      title === null
        ? 'Esta Sessão já foi contada: não viram nada da prateleira.'
        : `Esta Sessão já foi contada: viram ${title}.`,
    /** The film they saw is not in the Catálogo (#1034). */
    toldOutside:
      'Esta Sessão já foi contada: viram um título fora do Catálogo.',
    toSession: 'Ver a Sessão',
    /** A Dono who was there corrects a told Session (#344). */
    correct: TELL.correct,
    correctTitle: TELL.correct,
    correctSubmit: TELL.correctSubmit,
    toList: 'Ver Sessões',
    label: TELL.title,
    /** Said to one when the Session had one Presente (#272). */
    film: TELL.film,
    /** Brings the posters back over the film chosen (#2958). */
    change: TELL.change,
    other: TELL.other(false),
    /** The films that left the shelf in a redo (#272), under one folded
     * line (#1036, #1452). */
    earlierFolded: TELL.earlier,
    search: TELL.search,
    nothing: TELL.nothing,
    reactions: TELL.reactions,
    reactionsLead: 'Sem nota, o título fica só como Já visto.',
    /** The Dono who looks, in her row, as the Cartaz says her (#346). */
    you: TELL.you,
    ownRatingLabel: 'Sua nota',
    ownComment: 'Seu comentário',
    reaction: 'Reação',
    none: 'sem reação',
    noRating: 'sem nota',
    /** Folds the Relato under the Nota: one scale per row (#1074). */
    noRatingKnown: 'não sei a nota',
    /** Her own Nota from Como foi, kept as hers (#1074). */
    theirOwn: TELL.theirOwn,
    /** Another film chosen over a Feedback Como foi wrote (#1452): only
     * the form counts (#1074), so her Nota goes. `film` is the film she
     * rated, when the shelf has it; `chosen`, what the form records. */
    dropsTheirOwn: TELL.dropsTheirOwn,
    /** What the form records when no title is at hand: "outro filme". */
    anotherFilm: 'outro filme',
    ratingLabel: (name: string) => `Nota de ${name}`,
    reports: 'Relato',
    comment: 'Comentário',
    openComment: 'comentar',
    submit: TELL.submit,
    submitting: TELL.submitting,
    /** The button asks before it records (#936). */
    confirm: 'Gravar e fechar a Sessão?',
    confirmLead:
      'Depois de gravar, a Sessão fecha. Se algo sair errado, “Corrigir o que contei” troca o que foi gravado.',
    confirmSubmit: 'Sim, gravar e fechar',
    confirmCorrect: 'Gravar a correção?',
    confirmCorrectLead: 'O que estava gravado dá lugar ao que está aqui.',
    confirmCorrectSubmit: 'Sim, gravar a correção',
    confirmBack: 'Voltar ao formulário',
  },

  /** A Sessão of séries (#523): what the Contar says of a show and its
   * episodes where it says film. */
  show: {
    other: TELL.other(true),
    episode: (alone: boolean) =>
      alone ? 'Até qual episódio você viu?' : 'Até qual episódio vocês viram?',
    episodeLead: (alone: boolean) =>
      alone
        ? 'Fica visto do primeiro episódio que você ainda não tinha visto até este.'
        : 'Fica visto, para cada um, do primeiro episódio que nem todos tinham visto até este.',
    episodeLabel: 'Último episódio visto',
    episodeOption: (code: string | null, title: string) =>
      code === null ? title : `${code} · ${title}`,
    reactionsLead:
      'A nota vai para o último episódio. Sem nota, os episódios ficam só como vistos.',
    refusals: {
      filme:
        'Escolha a série que vocês viram, outra série ou “não vimos nada”.',
      desconhecido:
        'Nenhuma série do Catálogo tem esse título. Confira o nome ou use o ID do IMDb (tt…).',
      ambiguo:
        'Mais de uma série tem esse título. Ponha o ano entre parênteses ou use o ID do IMDb (tt…).',
    } satisfies Partial<Record<FeedbackRefusal, string>>,
  },

  satisfaction: {
    title: 'Satisfação',
    lead: 'Quem gostou menos das últimas escolhas pesa mais na próxima Sessão do grupo.',
    empty: 'Ninguém deste grupo está atrás dos outros agora.',
  },

  refusals: {
    filme: 'Escolha o que vocês viram, outro título ou “não vimos nada”.',
    comentario:
      'O comentário vai junto da Nota ou do Relato. Dê uma reação a quem comentou.',
    nada: 'Tire as Notas e os Relatos para gravar “Não vimos nada”.',
    desconhecido:
      'Nada no Catálogo tem esse título. Confira o nome ou use o ID do IMDb (tt…).',
    ambiguo:
      'Mais de um no Catálogo tem esse título. Ponha o ano entre parênteses ou use o ID do IMDb (tt…).',
    pedido: 'Um valor do formulário não vale. Confira e grave de novo.',
    fechada: 'Esta Sessão já está fechada.',
    ...SAVE_REFUSALS,
  } satisfies Record<FeedbackRefusal, string>,
} as const

// The Escolha de grupo's words (#415): the Presente's screen on the Link da Sessão, before the Perguntas par a par,
// and her line in the Dono's section on the Session's page.
export const GROUP_PICK = {
  title: 'Qual destes grupos tem mais a sua cara?',
  /** A Dona decides for herself: no one else to name (#1214). */
  lead: (owner: string | null, max: number, dona = false) =>
    dona
      ? `Escolha de 1 a ${max} grupos pelos filmes, ou Nenhum. Depois vêm as perguntas de um filme contra outro.`
      : `Escolha de 1 a ${max} grupos pelos filmes, ou Nenhum. ${owner ?? 'Quem abriu a Sessão'} vê a resposta e decide se vira gosto. Depois vêm as perguntas de um filme contra outro.`,
  legend: 'Grupos de filmes',
  /** On the bar at the foot (#1099): short, the screen reader hears
   * `pickedSr` after it. */
  picked: (n: number, max: number) => `${n} de ${max}`,
  pickedSr: ' grupos escolhidos',
  send: 'Pronto',
  none: 'Nenhum',
  failed: (max: number) =>
    `Não deu para guardar. Escolha de 1 a ${max} grupos ou toque em “Nenhum”.`,
  /** The pairs' page, right after Pronto (#1099). */
  kept: 'Grupos guardados.',
  back: 'Voltar à lista',
  /** The Dono's section: the group and its films. */
  chose: (group: string, films: string) =>
    `Escolheu o grupo ${group}: ${films}`,
} as const

// The Perguntas par a par's words (#181, #275): the Presente's page on the Link da Sessão and the Dono's section on
// the Session's page.
export const PAIRWISE = {
  invite: 'Responder perguntas de gosto',
  title: 'Qual dos dois você gostou mais?',
  /** A Dona decides for herself whether her answers become taste: she is
   * not told someone else does (#1214). */
  lead: (owner: string | null, dona = false) =>
    dona
      ? 'Toque no filme que você gostou mais, se viu os dois.'
      : `Toque no filme que você gostou mais, se viu os dois. ${owner ?? 'Quem abriu a Sessão'} vê as respostas e decide se viram gosto.`,
  progress: (n: number, total: number) => `Pergunta ${n} de ${total}`,
  /** While her answer goes (#1037): the tap shows it was taken, so she
   * does not tap again on a pair that is leaving. */
  saving: 'Guardando…',
  canStop: 'Pode parar quando quiser.',
  skip: 'Não vi um dos dois',
  failed: 'Não deu para guardar essa resposta. Responda a pergunta abaixo.',
  doneTitle: 'Obrigado!',
  done: (owner: string | null, dona = false) =>
    dona
      ? 'Suas respostas foram guardadas.'
      : `${owner ?? 'Quem abriu a Sessão'} vê suas respostas e decide se viram gosto.`,
  noneTitle: 'Nenhuma pergunta agora',
  none: 'Não há perguntas para você agora.',
  unavailable:
    'Não deu para abrir as perguntas agora. Tente de novo daqui a pouco.',
  back: 'Voltar à lista',
  film: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  owner: {
    /** In plain words (#966): what each one said, and whether it goes
     * into her taste. */
    title: 'O que responderam pelo link',
    lead: 'Pelo link, cada um contou o que já viu e do que gosta. Grave para usar nas próximas listas, ou descarte.',
    prefers: (chosen: string, other: string) => `Preferiu ${chosen} a ${other}`,
    saw: (film: string, reaction: SeenReaction) =>
      'Viu e ' +
      {
        love: 'gostou muito de ',
        like: 'gostou de ',
        dislike: 'não gostou de ',
        hate: 'odiou ',
      }[reaction] +
      film,
    record: (name: string) => `Gravar no gosto de ${name}`,
    discard: 'Descartar',
    sending: 'Salvando…',
  },
} as const

// The Painel's Conhecido do gosto ↔ Descoberta (#488) said in films of the list, not in a share (#1424): "Arriscar: 2
// de 5 filmes", not "40% de apostas". The engine gives `round(share × films asked)` slots to the Apostas, the half
// up, and its default step keeps the one Aposta of always; the first step, none, keeps its own words.


type Film = SessionLinkView['films'][number]

/** Her Votos are in once any film has one (#939). */
export const hasVoted = (films: readonly Pick<Film, 'mine'>[]) =>
  films.some((f) => f.mine !== null)

type StoredControl = {
  name: string
  value: string
  checked?: boolean
}

export type RequestDraft = {
  controls: StoredControl[]
}

const keyOf = (owner: string) => `filmes-pedido:${owner}`
const listeners = new Set<() => void>()
let revision = 0
let clears = 0

const changed = () => {
  revision += 1
  for (const listener of listeners) listener()
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function parseRequestDraft(text: string | null): RequestDraft | null {
  try {
    const value: unknown = text === null ? null : JSON.parse(text)
    if (!isRecord(value) || !Array.isArray(value.controls)) return null
    const controls = value.controls.filter(
      (control): control is StoredControl =>
        isRecord(control) &&
        typeof control.name === 'string' &&
        typeof control.value === 'string' &&
        (control.checked === undefined || typeof control.checked === 'boolean'),
    )
    return { controls }
  } catch {
    return null
  }
}

const storedRequestDraft = (owner: string): string | null =>
  openStorage()?.getItem(keyOf(owner)) ?? null

export function subscribeRequestDraft(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = () => {
    revision += 1
    listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export const requestDraftRevision = (): number => revision

/** The saved draft's text at a revision of the store: read again only
 * when the revision moves (a save as she types does not move it, so the
 * page does not read it again under her). The server's revision, -1, has
 * no draft: the storage is the browser's. */
export const requestDraftAt = (
  owner: string | undefined,
  at: number,
): string | null => (owner && at >= 0 ? storedRequestDraft(owner) : null)

/** Saves without `changed()`: the form itself writes this as she types,
 * and the page reading it again would remount the form under her. */
export function saveRequestDraft(owner: string, draft: RequestDraft): void {
  openStorage()?.setItem(keyOf(owner), JSON.stringify(draft))
}

export function clearRequestDraft(owner: string): void {
  openStorage()?.removeItem(keyOf(owner))
  clears += 1
  changed()
}

/** How many times a draft was cleared: an edit made before a clear is not
 * saved after it (the form unmounting once the Session opened). */
export const requestDraftClears = (): number => clears

export function mergeRequestDraft(
  draft: RequestDraft,
  additions: { similar?: string; people?: string },
): RequestDraft {
  const controls = [...draft.controls]
  const similar = [
    ...controls
      .filter((control) => control.name === 'parecido')
      .flatMap((control) => control.value.split(',')),
    ...(additions.similar ?? '').split(','),
  ].filter(Boolean)
  if (similar.length > 0) {
    const unique = [...new Set(similar)]
    const first = controls.findIndex((control) => control.name === 'parecido')
    for (let i = controls.length - 1; i >= 0; i--)
      if (controls[i]?.name === 'parecido') controls.splice(i, 1)
    controls.splice(first < 0 ? controls.length : first, 0, {
      name: 'parecido',
      value: unique.join(','),
    })
  }
  for (const person of (additions.people ?? '').split(',').filter(Boolean)) {
    if (
      !controls.some(
        (control) =>
          control.name === 'com' && control.value.split(',').includes(person),
      )
    )
      controls.push({ name: 'com', value: person })
  }
  return { ...draft, controls }
}

/** What the post carries beside the request: the note it came from. */
const POST_ONLY = new Set(['nota'])

/** What the form holds, to save as a draft: its fields, and the values that
 * a control of ours only gives as the form is read (`controlValues`), like the
 * list filters, Parecido com and the running time (#2870). */
export function controlsOf(form: HTMLFormElement): StoredControl[] {
  const fields = fieldControls(form)
  const held = fields.filter((field) => field.checked !== false)
  const given = [...new FormData(form)].flatMap(([name, value]) => {
    if (typeof value !== 'string' || POST_ONLY.has(name)) return []
    const at = held.findIndex(
      (field) => field.name === name && field.value === value,
    )
    if (at < 0) return [{ name, value }]
    held.splice(at, 1)
    return []
  })
  return [...fields, ...given]
}

function fieldControls(form: HTMLFormElement): StoredControl[] {
  return Array.from(form.elements).flatMap((element) => {
    if (
      !(element instanceof HTMLInputElement) &&
      !(element instanceof HTMLSelectElement) &&
      !(element instanceof HTMLTextAreaElement)
    )
      return []
    if (!element.name || element.disabled) return []
    if (element instanceof HTMLSelectElement && element.multiple)
      return Array.from(element.selectedOptions, (option) => ({
        name: element.name,
        value: option.value,
      }))
    return [
      {
        name: element.name,
        value: element.value,
        ...(element instanceof HTMLInputElement &&
          (element.type === 'checkbox' || element.type === 'radio') && {
            checked: element.checked,
          }),
      },
    ]
  })
}

function byName(controls: readonly StoredControl[]) {
  const groups = new Map<string, StoredControl[]>()
  for (const control of controls) {
    const group = groups.get(control.name) ?? []
    group.push(control)
    groups.set(control.name, group)
  }
  return groups
}

export function restoreControls(
  form: HTMLFormElement,
  controls: readonly StoredControl[],
): void {
  for (const [name, saved] of byName(controls)) {
    const fields = Array.from(form.elements).filter(
      (
        element,
      ): element is
        | HTMLInputElement
        | HTMLSelectElement
        | HTMLTextAreaElement =>
        (element instanceof HTMLInputElement ||
          element instanceof HTMLSelectElement ||
          element instanceof HTMLTextAreaElement) &&
        element.name === name,
    )
    if (fields.length === 0) continue
    if (fields[0] instanceof HTMLInputElement && fields[0].type === 'radio') {
      for (const field of fields)
        if (field instanceof HTMLInputElement)
          field.checked = saved.some(
            (entry) => entry.value === field.value && entry.checked !== false,
          )
    } else if (
      fields[0] instanceof HTMLInputElement &&
      fields[0].type === 'checkbox'
    ) {
      for (const [index, field] of fields.entries()) {
        if (!(field instanceof HTMLInputElement)) continue
        const entry = saved[index]
        if (entry) {
          field.value = entry.value
          // A click, not `checked`: shadcn's Checkbox draws what its hidden
          // input hears.
          if (field.checked !== (entry.checked ?? true)) field.click()
        }
      }
    } else if (fields[0] instanceof HTMLSelectElement && fields[0].multiple) {
      const selected = new Set(saved.map((entry) => entry.value))
      for (const field of fields) {
        if (field instanceof HTMLSelectElement)
          for (const option of Array.from(field.options))
            option.selected = selected.has(option.value)
      }
    } else {
      for (const [index, field] of fields.entries())
        field.value = saved[index]?.value ?? (index === 0 ? '' : field.value)
    }
    for (const field of fields) {
      field.dispatchEvent(new Event('input', { bubbles: true }))
      field.dispatchEvent(new Event('change', { bubbles: true }))
    }
  }
}
