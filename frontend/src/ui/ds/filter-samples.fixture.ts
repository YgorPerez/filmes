import type { Filters, Group, Option } from '@filmes/finder/discovery'
import { discoveryGroups } from '@filmes/finder/filter-groups'
import type { FindOptions } from '@filmes/finder/filter-page'
import type { ReadTags } from '@filmes/finder/tag-menu'

// Explorar's filters as Filtros' stories and tests show them (#3176).

const same = (...names: string[]) => names.map((id) => ({ id, label: id }))

const VARIANTS: Readonly<Record<string, readonly string[]>> = {
  inglês: ['inglês americano', 'inglês britânico'],
  português: ['português brasileiro', 'português europeu'],
  holandês: ['neerlandês', 'flamengo'],
  'chinês (mandarim)': ['Putonghua', 'mandarim taiwanês'],
}

/** Names in the order of their titles, as the Catálogo gives them. */
const named = (names: string) =>
  same(...names.split(', ')).map((option, at) => ({
    ...option,
    films: 1000 - at,
  }))

export const SAMPLE_COUNTRIES = named(
  'Estados Unidos, Índia, Reino Unido, Japão, França, Itália, Canadá, Alemanha, Coreia do Sul, Espanha, Austrália, Brasil, Turquia, Rússia, Hong Kong, China, Suécia, México, Bélgica, Argentina, Dinamarca, Polônia, Irã, Finlândia, Egito, Noruega, Grécia, Hungria, Tailândia, Israel, Áustria, Tchéquia, Irlanda, Romênia, Suíça, Portugal, Chile, Colômbia, Ucrânia, Nigéria, Vietnã, Uruguai',
)
/** The languages of `config/origins.toml` come with their variants. */
export const SAMPLE_LANGUAGES = named(
  'inglês, francês, japonês, espanhol, alemão, italiano, hindi, russo, coreano, turco, chinês (mandarim), português, tâmil, malaiala, sueco, árabe, holandês, cantonês, persa (farsi), polonês, bengali, grego, dinamarquês, finlandês, tcheco, norueguês, hebraico, romeno, tailandês, húngaro, sérvio, croata, catalão, galego, basco, quíchua, zulu, língua de sinais americana',
).map((language) => ({
  ...language,
  variants: (VARIANTS[language.id] ?? []).map((label) => ({
    id: label,
    label,
  })),
}))

const sampleGroups = (anime: boolean): readonly Group[] =>
  discoveryGroups(
    {
      ...(anime && {
        animeSources: [
          { id: 'manga', label: 'Mangá' },
          { id: 'novel', label: 'Romance' },
        ],
        demographics: [
          { id: 'seinen', label: 'Seinen' },
          { id: 'shonen', label: 'Shonen' },
        ],
        animeTags: [
          { id: 'coming of age', label: 'amadurecimento' },
          { id: 'school', label: 'escola' },
          ...same(
            'amizade',
            'viagem',
            'esporte',
            'música',
            'robôs',
            'magia',
            'família',
          ),
        ],
      }),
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
      countries: SAMPLE_COUNTRIES,
      languages: SAMPLE_LANGUAGES,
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

export const FILTER_GROUPS = sampleGroups(false)
export const ANIME_GROUPS = sampleGroups(true)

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

const TAG_GROUPS: Readonly<Record<string, readonly [string, ...string[]]>> = {
  themes: [
    'Temas',
    'violência',
    'relacionamentos',
    'obsessão',
    'solidão',
    'amor',
    'amizade',
    'vingança',
    'crítica social',
    'morte',
    'depressão',
    'corrupção',
    'infância',
    'política',
    'psicologia',
    'destino',
  ],
  plots: [
    'O que acontece',
    'assassinato',
    'perseguição',
    'tiroteio',
    'conspiração',
    'fuga',
    'sobrevivência',
    'assalto',
    'loop temporal',
    'espionagem',
    'viagem no tempo',
    'fim do mundo',
  ],
  characters: [
    'Personagens',
    'detetive',
    'serial killer',
    'pai solteiro',
    'mentor',
    'nerds',
  ],
  places: [
    'Lugares e países',
    'Japão',
    'França',
    'cidade pequena',
    'colégio',
    'Londres',
    'Nova York',
    'hotel',
    'ilha',
    'deserto',
    'trem',
  ],
  other: ['Outras tags', 'corvo', 'farol'],
}

/** Every tag of the samples, in its group (#3371). */
export const readSampleTags: ReadTags = async (_, { group, limit }) => {
  const groups = Object.entries(TAG_GROUPS).map(([id, [title, ...tags]]) => ({
    id,
    title,
    total: tags.length,
    tags: tags.map((tag) => ({ value: tag, label: tag })),
  }))
  return {
    total: groups.reduce((n, { total }) => n + total, 0),
    top: groups.flatMap(({ tags }) => tags.slice(0, 3)).slice(0, 12),
    groups: groups
      .filter(({ id }) => group === undefined || id === group)
      .map((each) => ({ ...each, tags: each.tags.slice(0, limit) })),
  }
}
