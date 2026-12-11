import type { Uncounted } from '#/content/request-count'

// The words of Pedir filme's live count (#1634).

const number = (n: number) => n.toLocaleString('pt-BR')

type Noun = { one: string; many: string; none: string; few: string }

const FILMS: Noun = {
  one: 'filme',
  many: 'filmes',
  none: 'Nenhum filme',
  few: 'poucos filmes',
}
const SHOWS: Noun = {
  one: 'série',
  many: 'séries',
  none: 'Nenhuma série',
  few: 'poucas séries',
}

export const nounOf = (show: boolean) => (show ? SHOWS : FILMS)

/** "a duração, os serviços e o Parecido". */
const listed = (items: readonly string[]) =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

/** "A, B ou C", for the steps to loosen. */
const either = (items: readonly string[]) =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} ou ${items.at(-1)}`

export const LIVE_COUNT = {
  /** "312 filmes passam", "1 série passa", "Nenhum filme passa". */
  passing: (n: number, noun: Noun) =>
    n === 0
      ? `${noun.none} passa`
      : n === 1
        ? `1 ${noun.one} passa`
        : `${number(n)} ${noun.many} passam`,
  /** What the number leaves out, after it. */
  without: (parts: readonly Uncounted[]) =>
    parts.length === 0
      ? ''
      : `, sem contar ${listed(parts.map((part) => LIVE_COUNT.parts[part]))}`,
  parts: {
    duration: 'a duração',
    services: 'os serviços',
    child: 'a idade da criança',
    themes: 'os temas tirados',
    lists: 'as listas de vocês',
    similar: 'o Parecido',
  } satisfies Record<Uncounted, string>,
  /** The count the engine could not give. */
  unknown: 'Não deu para contar os filmes agora.',
  /** Few pass: fewer than the list asks, or under the floor. */
  few: (n: number, asked: number, noun: Noun) =>
    n === 0
      ? `Assim não sobra ${noun.none.toLowerCase()}.`
      : n < asked
        ? `Sobram ${noun.few}: só ${number(n)}, e a lista pede ${number(asked)}.`
        : `Sobram ${noun.few}: só ${number(n)}.`,
  /** The steps to loosen, by their summary's word. */
  loosen: (steps: readonly string[]) =>
    steps.length === 0 ? '' : ` Afrouxe ${either(steps)}.`,
} as const
