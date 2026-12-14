import type { Billboard, BillboardDropped } from '@filmes/engine'

// The words of Nada agradou? (#549): after two versions with every film
// Trocado or Já vi, the Cartaz asks for a new request above the list.

export const ASK = {
  title: 'Nada agradou? O que vocês querem hoje?',
  lead: 'Nenhum filme ficou nas duas últimas listas. Diga o que vocês querem e o Cartaz refaz a lista.',
  moods: 'Clima',
  moodsHint: 'outro Clima refaz a lista inteira',
  presets: 'Programa',
  request: 'Pedido',
  requestHint: '“algo leve pra rir”, “só 1h30”, “nada de terror”',
} as const

/** The box with the Programa's name in it, or out of it. */
export function withPreset(text: string, preset: string, on: boolean) {
  const without = text
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '' && part !== preset)
  return (on ? [...without, preset] : without).join(', ')
}

// What "Refeito" counts (#1092): since the version the Dono's own reply
// answered, not only since the version before this one. Two Donas who
// send at once make two versions; each, back on the Cartaz, sees all that
// changed since the list she answered.

type Redone = {
  /** How many films of her list are gone. */
  readonly left: number
  /** Why each one left, where a version says it, in her list's order. */
  readonly dropped: ReadonlyArray<BillboardDropped>
  /** How many films came in. */
  readonly arrived: number
}

/** Nothing changed: her reply made no new version (#1286). */
const UNCHANGED: Redone = { left: 0, dropped: [], arrived: 0 }

/** What changed since version `since` (the one she replied to); without
 * it, or when it is the version before, what this version changed. When
 * it is this very version ("Enviar assim", a comment that redid nothing),
 * nothing did: the Refeito of the last redo is not said again (#1286). */
export const redoneSince = (billboard: Billboard, since?: number): Redone => {
  if (since !== undefined && since >= billboard.version) return UNCHANGED
  const earlier = billboard.earlier ?? []
  const base =
    since === undefined || since >= billboard.version - 1
      ? undefined
      : earlier.find((v) => v.version === since)
  if (!base)
    return {
      left: billboard.dropped.length,
      dropped: billboard.dropped,
      arrived: billboard.films.filter((film) => film.new).length,
    }
  const now = new Set(billboard.films.map((film) => film.id))
  const before = new Set(base.films)
  // The later drop of a film says why it left last.
  const why = new Map(
    [
      ...earlier
        .filter((v) => v.version > base.version)
        .flatMap((v) => v.dropped),
      ...billboard.dropped,
    ].map((drop) => [drop.id, drop]),
  )
  const gone = base.films.filter((id) => !now.has(id))
  return {
    left: gone.length,
    dropped: gone.flatMap((id) => why.get(id) ?? []),
    arrived: billboard.films.filter((film) => !before.has(film.id)).length,
  }
}

// The request on the Cartaz's shelf label: what the Dono asked for. The
// engine's reading (`request.parts`) also carries the IMDb floor, which
// holds for every Recomendação (AGENTS.md, Nota mínima): it is no limit
// of this night, so the label and the empty Cartaz leave it out (#277).
// A Nota mínima she asked is hers, and the label says it (#1092).

/** A time as the engine writes it: "20min", "2h", "1h30". */
const TIME = String.raw`\d+h(?:\d{2})?|\d+min`
const MOST = new RegExp(`^até (${TIME})$`, 'u')
const LEAST = new RegExp(`^pelo menos (${TIME})$`, 'u')
const BOTH = new RegExp(`^de (?:${TIME}) a (?:${TIME})$`, 'u')

/** The duration limit ("até 20min", "pelo menos 1h30", "de 1h30 a 2h"),
 * not a year's ("até 1999"). */
const isDuration = (part: string) =>
  MOST.test(part) || LEAST.test(part) || BOTH.test(part)

/** The two ends of the duration said once (#1298): "até 2h" and "pelo
 * menos 1h30" are "de 1h30 a 2h", as the bar by Recomendar says them. */
export const joinDurations = (parts: readonly string[]): string[] => {
  const most = parts.map((p) => MOST.exec(p)?.[1]).find(Boolean)
  const least = parts.map((p) => LEAST.exec(p)?.[1]).find(Boolean)
  if (!most || !least) return [...parts]
  return parts.flatMap((part) => {
    if (MOST.test(part)) return [`de ${least} a ${most}`]
    return LEAST.test(part) ? [] : [part]
  })
}

const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()

/** An acrescentar the label already says (#1352): its words are one of
 * the label's items ("leve"), or each time in it ("mais curto, até 1h40")
 * is in a duration item ("até 1h40"), so the label would say it twice. */
export const echoes = (words: string, items: readonly string[]): boolean => {
  if (items.map(fold).includes(fold(words))) return true
  const times = fold(words).match(new RegExp(TIME, 'gu')) ?? []
  const durations = items.filter(isDuration).map(fold)
  return (
    times.length > 0 &&
    times.every((time) =>
      durations.some((item) => item.split(/\s+/u).includes(time)),
    )
  )
}

/** Words a request says around what it asks: no fact of the night. */
const FILLER = new Set([
  'a',
  'o',
  'um',
  'uma',
  'algo',
  'alguma',
  'coisa',
  'filme',
  'filmes',
  'serie',
  'de',
  'do',
  'da',
  'pra',
  'para',
  'e',
  'com',
  'hoje',
  'que',
  'seja',
  'quero',
  'queremos',
  'ver',
])

/** What she wrote, when the label already says all of it (#1407): each
 * word but the filler is a word of the label, or it echoes it. Then the
 * label says the night once, and her note does not repeat it. */
export const repeatsLabel = (
  words: string,
  items: readonly string[],
): boolean => {
  if (echoes(words, items)) return true
  const label = new Set(fold(items.join(' ')).split(/[^\p{L}\p{N}]+/u))
  const said = fold(words)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '' && !FILLER.has(word))
  return said.length > 0 && said.every((word) => label.has(word))
}

/** The parts of the request the Dono asked for, in order: all but the
 * floor (`floor`), the duration said once. */
export const askedParts = (request: {
  readonly parts: readonly string[]
  readonly floor?: string
}) => joinDurations(request.parts.filter((part) => part !== request.floor))

const IN_WORDS = [
  '',
  '',
  'dois',
  'três',
  'quatro',
  'cinco',
  'seis',
  'sete',
  'oito',
  'nove',
  'dez',
]

/** The shelf label of a Session outside the Cartaz (Contar), the same as
 * the Cartaz's (#272): who, as the engine's `requestWho` says it ("Você",
 * "Iara", "Vocês quatro"), the duration, the Climas, the other
 * Restrições. `constraints` are the Session's labels, the duration
 * first. */
export const sessionLabel = (s: {
  attendees: readonly { name: string; owner: boolean }[]
  moods: readonly string[]
  constraints: readonly string[]
}): string[] => {
  const [only] = s.attendees
  const who =
    s.attendees.length === 1 && only
      ? only.owner
        ? 'Você'
        : only.name
      : `Vocês ${IN_WORDS[s.attendees.length] ?? s.attendees.length}`
  const constraints = joinDurations(s.constraints)
  return [
    who,
    ...constraints.filter(isDuration),
    ...s.moods,
    ...constraints.filter((c) => !isDuration(c)),
  ]
}

export const SESSION_SHEET = {
  /** Over each Presente's tab: what the app knows of each one. */
  people: 'Fatos de cada um',
  /** The name of one Presente's list of lines, for a screen reader. */
  why: 'Por que',
  /** The tabs' name, for a screen reader. */
  tabs: 'De quem',
  /** A Presente with no Fato about the film. */
  noFact: (name: string) => `${name}: sem fato sobre este filme`,
  /** A Presente's tab with nothing to say: no line, no Nota prevista. */
  nothing: 'Nada a dizer sobre este filme ainda.',
} as const

// The Link da Sessão's words: the Dono's share button on the Session's
// page and the Presente's pages (#180, #275). The Presente has no login
// and may not know the app: no jargon on her side.

/** "Bruno" when the link knows who opened the Session, else "quem te
 * mandou o link". */
const who = (owner: string | null) => owner ?? 'quem te mandou o link'

export const PARTICIPATION = {
  share: 'Link para os Presentes',
  /** What Compartilhar sends with the link (#655). */
  shareTitle: 'Filme de hoje',
  shareText: 'Vem escolher o filme de hoje:',
  /** The link's tab and its preview in a chat. */
  preview: (owner: string | null, names: readonly string[]) => ({
    title: owner
      ? `${owner} chamou você pra escolher o filme`
      : 'Escolha o filme da noite',
    description: `Escolha o filme com ${listed(names)}. Sem login: é só tocar no seu nome.`,
  }),
  /** Before the day, which the screen sets on one line (#1359). */
  invited: (owner: string | null) =>
    owner
      ? `${owner} chamou você pra escolher o filme · `
      : 'Escolha o filme da noite · ',
  pick: 'Quem é você?',
  opened: 'abriu a Sessão',
  noLogin: 'Não precisa de conta. Toque no seu nome para votar.',
  unavailable: {
    broken: 'Esse link não abre',
    brokenLead:
      'O link pode ter vindo cortado ou ser de outra Sessão. Peça um novo pra quem te mandou.',
    closed: 'Essa Sessão já fechou',
    deleted: 'Esta Sessão foi excluída',
    deletedLead: 'O link deixou de aceitar votos e respostas.',
    /** What the night ended with: the chosen film, when the Feedback
     * named one. */
    closedLead: (chosen: string | null) =>
      chosen
        ? `Vocês viram ${chosen}. A votação acabou; na próxima, peça o link novo pra quem te mandou.`
        : 'A Sessão terminou sem filme escolhido, e a votação acabou. Na próxima, peça o link novo pra quem te mandou.',
  },
  unknownPerson: 'Esse nome não está nesta Sessão. Toque no seu nome abaixo.',
  as: 'Você entrou como',
  notYou: 'Não é você?',
  /** The opener's way back, in place of "Não é você?" (#376). */
  toCartaz: 'Voltar ao Cartaz',
  films: 'Filmes da Sessão',
  /** The count is the list shown; an Indicação (#506) adds to what the
   * filmes picked, and says so (#939). */
  lead: (n: number, nominated = 0) =>
    nominated > 0
      ? `Os ${n} filmes da noite: ${n - nominated === 1 ? '1 recomendado' : `${n - nominated} recomendados`} e ${nominated === 1 ? '1 indicado' : `${nominated} indicados`} por quem está na Sessão.`
      : n === 1
        ? 'O filme recomendado pra noite.'
        : `Os ${n} filmes recomendados pra noite, do primeiro ao último da ordem.`,
  /** To a child (#1222): what to do, in her words, no "ordem". */
  childLead: (n: number) =>
    n === 1
      ? 'O filme de hoje. Toque em Votar e diga se quer ver.'
      : `Os ${n} filmes de hoje. Toque em Votar e diga quais você quer ver.`,
  empty: 'A Sessão ainda não tem filmes.',
  vote: 'Votar nos filmes',
  /** Films that came in after her Votos: an extra she may skip, never a
   * new to-do (#939). */
  voteNew: (n: number) =>
    n === 1 ? 'Votar no que chegou' : `Votar nos ${n} que chegaram`,
  /** After her Votos, what she may still do, rows of one weight (#1355). */
  optional: 'Se quiser',
  questionsTitle: 'Quer ajudar a acertar da próxima?',
  /** A Dona decides for herself: no one else to name (#1214). */
  questionsLead: (owner: string | null, dona = false) =>
    dona
      ? 'Perguntas rápidas sobre filmes que você já viu.'
      : `Perguntas rápidas sobre filmes que você já viu. ${owner ?? 'Quem abriu a Sessão'} decide se elas entram no seu gosto.`,
  mine: (vote: 'yes' | 'no') =>
    vote === 'yes' ? 'Você topou' : 'Você recusou',
  /** A film that came in after her Votos, on a list where she voted the
   * rest: a quiet tag on its row (#1413); the "Se quiser" row to vote on
   * it says the rest, once (#1457). */
  arrived: 'novo',
  /** What her não and her "vi" took out, each said apart (#1288). */
  leftNo: (titles: readonly string[]) =>
    `${titles.length === 1 ? 'Saiu' : 'Saíram'} da noite pelo seu não: ${titles.join(', ')}.`,
  leftSeen: (titles: readonly string[]) =>
    `${titles.length === 1 ? 'Saiu' : 'Saíram'} da noite porque você já viu: ${titles.join(', ')}.`,
  /** The IMDb chip, with its votes as the Cartaz's (#1288). */
  imdb: (rating: string, votes: string) => `${rating} IMDb · ${votes} votos`,
  who,
} as const

/** "Chamar" on the Cartaz (#396, #1509): the Dono's words, the code's page
 * read by the room. */
export const SESSION_QR = {
  /** The head's one way in (#1509): it opens the QR, the code and
   * Compartilhar. */
  call: 'Chamar',
  title: 'Entrem pelo celular',
  lead: 'Aponte a câmera para o código: cada um toca no seu nome e vota nos filmes.',
  image: 'QR code do link para os Presentes',
  close: 'Fechar',
  /** Under the QR (#646): where to type the code, on a TV browser or a
   * phone without a camera. */
  codeLead: (where: string) => `Sem câmera? Abra ${where} e digite o código:`,
  code: 'Código da Sessão',
} as const

/** "Bruno, Iara e Quim". */
function listed(names: readonly string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`
}

// The Presentes' names in one line, beside their avatars (`session-parts.tsx`).
// Code, not a component: it stays out of the component files, as Fast
// Refresh needs.

/** "Bruno, Vera, Teo". */
export const names = (people: readonly { readonly name: string }[]) =>
  people.map((p) => p.name).join(', ')
