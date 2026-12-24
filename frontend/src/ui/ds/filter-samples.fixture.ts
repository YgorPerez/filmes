import type { Filters, Group, Option } from '@filmes/finder/discovery'
import { discoveryGroups } from '@filmes/finder/filter-groups'
import type { FindOptions } from '@filmes/finder/filter-page'

// Explorar's filters as Filtros' stories and tests show them (#3176).

const same = (...names: string[]) => names.map((id) => ({ id, label: id }))

export const FILTER_GROUPS: readonly Group[] = discoveryGroups(
  {
    genres: same(
      'Drama',
      'Comédia',
      'Ação',
      'Romance',
      'Suspense',
      'Terror',
      'Crime',
      'Aventura',
      'Ficção científica',
      'Fantasia',
      'Animação',
      'Mistério',
      'Família',
      'Biografia',
      'Histórico',
      'Guerra',
      'Musical',
      'Faroeste',
      'Documentário',
      'Esporte',
    ),
    moods: [
      'leve',
      'tenso',
      'pra rir',
      'pra chorar',
      'cabeça',
      'sombrio',
      'romântico',
      'aventura',
      'aconchegante',
      'surreal',
      'épico',
    ],
    countries: same('Brasil', 'Estados Unidos', 'França', 'Japão', 'Coreia'),
    languages: same('português', 'inglês', 'francês', 'japonês'),
    services: [
      { id: 8, name: 'Netflix' },
      { id: 119, name: 'Prime Video' },
      { id: 337, name: 'Disney+' },
      { id: 1899, name: 'Max' },
      { id: 307, name: 'Globoplay' },
      { id: 350, name: 'Apple TV+' },
      { id: 531, name: 'Paramount+' },
      { id: 11, name: 'MUBI' },
    ],
    awards: same('Oscar de Melhor Filme', 'Palma de Ouro', 'Urso de Ouro'),
    curatedLists: same('Criterion', '1001 Filmes', 'National Film Registry'),
    tags: [
      { name: 'heist', label: 'assalto' },
      { name: 'time-loop', label: 'loop temporal' },
      { name: 'slow-burn', label: 'ritmo lento' },
    ],
    topRated: { size: 250 },
    serviceRow: [],
  },
  [],
)

/** What a search finds in `FILTER_FOUND`. */
const FOUND: Readonly<Record<string, readonly Option[]>> = {
  com: [
    { value: 'Q1', label: 'Fernanda Montenegro' },
    { value: 'Q2', label: 'Fernanda Torres' },
  ],
  compositor: [{ value: 'Q3', label: 'Fernando Velázquez' }],
  estudio: [{ value: 'Q4', label: 'Pixar' }],
}

export const findSample: FindOptions = async (key, text) =>
  (FOUND[key] ?? []).filter(({ label }) =>
    label.toLowerCase().includes(text.toLowerCase()),
  )

/** The names of the values on that no filter lists. */
export const FILTER_NAMES: readonly Option[] = Object.values(FOUND).flat()

/** Something on in every line and row, one far down its list. */
export const MANY_ON: Filters = {
  tipo: 'filme',
  visto: 'nao',
  genero: 'Drama,Faroeste',
  'sem-genero': 'Terror',
  clima: 'leve',
  nota: '7',
  decada: '1990,2000',
  servico: '8,11',
  premio: 'Palma de Ouro',
  'sem-curadoria': 'Criterion',
  maior_nota: 'sim',
  pais: 'Brasil,França',
  'sem-idioma': 'inglês',
  com: 'Q1',
  estudio: 'Q4',
  tag: 'heist,time-loop,slow-burn',
  'sem-votos': '10000',
  classificacao: '14',
}
