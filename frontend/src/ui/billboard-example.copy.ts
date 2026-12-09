import type { EvidenceStrength } from './ds/evidence-line'

// The example `/entrar` links to (#1178): one night's Cartaz, written here
// and nowhere else. The films, the Presentes and every line are made up
// (the fixture's world: Iara, Teo, Helena Prado), so no real Pessoa's
// taste and no real Sessão ever show to a visitor. The three films are the
// ones `/entrar` draws in its small Cartaz (`login.copy.ts`).

export type ExampleLine = {
  /** Whose Evidência it is. */
  person: string
  strength: EvidenceStrength
  /** The engine's wording, without the name. */
  text: string
  source: string
}

export type ExampleVote = {
  person: string
  /** Where she put the film in her Ordem ("1º"). */
  place: string
}

export type ExampleFilm = {
  title: string
  /** Year, length and genres. */
  facts: readonly string[]
  /** Each Presente's Nota prevista; nobody is guessed. */
  predicted: readonly { person: string; value: string }[]
  lines: readonly ExampleLine[]
  /** The Presentes the app knows nothing of about this film. */
  withoutFact: readonly string[]
  votes: readonly ExampleVote[]
}

const FILMS: readonly ExampleFilm[] = [
  {
    title: 'Sal & Ferrugem',
    facts: ['2019', '1h52', 'Aventura', 'Comédia'],
    predicted: [
      { person: 'Iara', value: '8,6' },
      { person: 'Teo', value: '8,1' },
    ],
    lines: [
      {
        person: 'Iara',
        strength: 'strong',
        text: 'deu 10 de 10 a As Horas Lentas (2021), também de Helena Prado',
        source: 'Letterboxd da Iara',
      },
      {
        person: 'Teo',
        strength: 'moderate',
        text: 'dirigido por Helena Prado, como 2 filmes a que deu nota alta',
        source: 'Wikidata',
      },
    ],
    withoutFact: [],
    votes: [
      { person: 'Iara', place: '1º' },
      { person: 'Teo', place: '1º' },
    ],
  },
  {
    title: 'Jardim Suspenso',
    facts: ['2016', '1h38', 'Comédia', 'Romance'],
    predicted: [{ person: 'Iara', value: '7,9' }],
    lines: [
      {
        person: 'Teo',
        strength: 'moderate',
        text: 'está na lista do Letterboxd',
        source: 'Letterboxd do Teo',
      },
      {
        person: 'Iara',
        strength: 'moderate',
        text: 'deu 9 de 10 a Pequenos Milagres (2014); das 500 pessoas que deram 8 ou mais a ele, 62% fizeram o mesmo com este',
        source: 'MovieLens',
      },
    ],
    withoutFact: [],
    votes: [
      { person: 'Iara', place: '2º' },
      { person: 'Teo', place: '3º' },
    ],
  },
  {
    title: 'Cais 2',
    facts: ['2018', '1h45', 'Comédia'],
    predicted: [{ person: 'Teo', value: '8,3' }],
    lines: [
      {
        person: 'Teo',
        strength: 'strong',
        text: 'deu 9 de 10 a Cais (2015), da mesma série',
        source: 'Trakt do Teo',
      },
    ],
    withoutFact: ['Iara'],
    votes: [
      { person: 'Iara', place: '3º' },
      { person: 'Teo', place: '2º' },
    ],
  },
]

export const EXAMPLE = {
  back: 'Entrar',
  overline: 'Exemplo',
  title: 'O Cartaz de uma noite',
  lead: 'É isto que o filmes responde quando alguém pede um filme: a lista, o porquê de cada um e os Votos de quem vai assistir. Esta noite é inventada, com filmes e pessoas que não existem.',
  /** The night's request, as the Cartaz says it. */
  request: {
    items: ['Iara e Teo', 'até 2h', 'pra rir', 'ninguém viu'],
    speech: 'uma comédia pra sexta, que a gente ainda não viu',
  },
  tonight: {
    label: 'Hoje é este',
    title: FILMS[0]!.title,
    reason: '1º na ordem do grupo: Iara e Teo votaram sim e o puseram em 1º.',
  },
  filmsLabel: 'Os filmes da noite',
  predicted: 'previsto',
  why: 'Por que cada um vai gostar',
  /** A Presente with no Fato about the film: said, never guessed. */
  withoutFact: (person: string) =>
    `${person}: sem fato sobre este filme. O filmes diz quando não sabe.`,
  votes: 'Votos',
  yes: 'sim',
  /** "Iara: sim, em 1º lugar", for a screen reader. */
  voteLabel: (vote: ExampleVote) =>
    `${vote.person}: sim, em ${vote.place} lugar`,
  dropped:
    'Saiu da lista: Sessão Maldita. Iara votou não, e um não basta para trocar o filme.',
  films: FILMS,
  cta: {
    title: 'Monte o Cartaz da sua noite',
    lead: 'Entre, diga quem vai ver e o clima, e o filmes responde assim, com o gosto de vocês.',
    signIn: 'Entrar com Google',
    /** For a Dono who opened the example logged in. */
    home: 'Ir para Hoje',
  },
} as const
