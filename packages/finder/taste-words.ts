// Meu gosto (#2985, map #2937 D33) as the site, the phone and the TV say it: what she likes, her Vetos, what she said
// and her Compatibilidade, in this order, then the way to her Notas.

import { plural } from './personal-words.ts'

export const TASTE_WORDS = {
  title: 'Meu gosto',
  likes: {
    title: 'Do que você mais gosta',
    groups: {
      genres: 'Gêneros',
      directors: 'Diretores',
      actors: 'Atores',
      decades: 'Décadas',
    },
    decade: (year: string) => `Anos ${year}`,
    empty:
      'Nenhum gênero, diretor, ator ou década passa da mediana em dois filmes ou mais.',
  },
  vetoes: {
    title: 'Vetos',
    empty: 'Nenhum Veto.',
    add: 'Acrescentar Veto',
  },
  said: 'O que você disse',
  /** What she feels for what a line of hers is about; none says only `about`. */
  reactions: {
    love: 'ama',
    like: 'gosta de',
    dislike: 'não gosta de',
    hate: 'odeia',
  },
  about: 'sobre',
  /** A line of hers: a Letterboxd tag in words, the rest in quotes. */
  statement: (text: string) => {
    const tag = /^tag: (.+)$/.exec(text)?.[1]
    return tag === undefined ? `“${text}”` : `Marcou com a tag “${tag}”`
  },
  target: (label: string) => label.replace(/^tag: (.+)$/, 'a tag “$1”'),
  /** What another Dono told of her. */
  told: 'O que contaram de você',
  compatibility: {
    title: 'Compatibilidade',
    /** The agreement, 0 to 1, as a whole percentage. */
    agreement: (value: number) => `${Math.round(value * 100)}% de acordo`,
    shared: (n: number) => plural(n, 'filme em comum', 'filmes em comum'),
  },
  ratings: 'Notas',
  programs: 'Programas',
} as const

export const TASTE_GROUPS = [
  'genres',
  'directors',
  'actors',
  'decades',
] as const
