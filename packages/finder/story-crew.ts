// The whole crew of a big film (#3814), for the site's stories and the
// phone's: more than a hundred people, as the server lays them out.
import face from '../../frontend/src/ui/fixture-posters/tt9000101.svg?url'
import type { CrewSection } from './full-crew'

const FIRST = ['Ana', 'Beto', 'Célia', 'Davi', 'Elza', 'Fábio', 'Gil', 'Inês']
const LAST = ['Luz', 'Sá', 'Marinho', 'Rocha', 'Pio', 'Nunes', 'Porto', 'Vaz']

/** `count` people of one department, some with a photo. */
const many = (title: string, jobs: string, count: number, from: number) => ({
  title,
  people: Array.from({ length: count }, (_, n) => ({
    key: from + n,
    id: `tmdb-person-${from + n}`,
    name: `${FIRST[n % 8]} ${LAST[Math.floor(n / 8) % 8]}`,
    ...(n % 3 === 0 && { photo: face }),
    jobs,
  })),
})

export const MANY_CREW: readonly CrewSection[] = [
  {
    title: 'Direção',
    people: [
      {
        key: 1,
        id: 'Q9000001',
        name: 'Helena Prates',
        photo: face,
        jobs: 'Direção, Roteiro, Produção',
      },
      { key: 2, name: 'Caio Quadros', jobs: '1ª assistência de direção' },
      // Another with her name, and no page.
      { key: 3, name: 'Helena Prates', jobs: 'Continuidade' },
    ],
  },
  many('Fotografia', 'Operação de câmera', 24, 100),
  many('Som e música', 'Edição de som, Mixagem de som', 32, 200),
  many('Efeitos visuais', 'Composição digital', 64, 300),
  {
    title: 'Outras funções',
    people: [{ key: 4, name: 'Zuleica Maia', jobs: 'Dublê' }],
  },
]
