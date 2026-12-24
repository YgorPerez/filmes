import { MONTHS, MONTH_NAMES } from './dates.ts'
import { meanStarsLabel } from './stars.ts'

export const count = (n: number) => n.toLocaleString('pt-BR')

const SHORT_MONTHS = MONTHS.map((month) => `${month}.`)

/** A month of `YYYY-MM`, short: "jan.". */
export const monthName = (month: string) =>
  SHORT_MONTHS[Number(month.slice(5, 7)) - 1] ?? month

/** A day of `YYYY-MM-DD`, short, as the Retrospectiva says it (#1044):
 * "5 jan", with the year when `withYear`: "5 jan 2025". */
export const dayName = (date: string, withYear: boolean) =>
  `${Number(date.slice(8, 10))} ${monthName(date).replace('.', '')}${withYear ? ` ${date.slice(0, 4)}` : ''}`

/** Her Notas of Séries de TV, out of the films' count: why Avaliar and Meu
 * gosto, which count every Nota, say more (#1106). */
const showsApart = (n: number) =>
  n === 0
    ? ''
    : n === 1
      ? ' A Nota de 1 série fica fora desta conta.'
      : ` As Notas de ${count(n)} séries ficam fora desta conta.`

export const rankingTitles = {
  genres: 'Gêneros',
  countries: 'Países',
  directors: 'Diretores',
  cast: 'Elenco',
  languages: 'Idiomas',
  tags: 'Temas',
  moods: 'Climas',
  writers: 'Roteiro',
  cinematographers: 'Fotografia',
  producers: 'Produção',
  composers: 'Música',
  studios: 'Estúdios',
}

export const STATS = {
  gallery: 'Ver na Galeria',
  missing: 'Faltam',
  /** A title the Catálogo no longer has (#1034). */
  outsideCatalog: 'Um filme fora do Catálogo',
  seen: 'Vistos',
  title: (own: boolean, name: string) =>
    own ? 'Estatísticas' : `Estatísticas de ${name}`,
  /** The kind switch (#629). */
  kinds: {
    label: 'O que contar',
    films: 'Filmes',
    shows: 'Séries',
    all: 'Tudo',
  },
  /** The year tabs (#621). All time is "Sempre": "Tudo" is the kind
   * switch's (#1106). */
  tabs: { label: 'Período', all: 'Sempre' },
  /** A year tab without an Assistida. */
  emptyYear: (own: boolean, name: string, year: number) =>
    own
      ? `Você não tem nenhum filme visto com data em ${year}.`
      : `${name} não tem nenhum filme visto com data em ${year}.`,
  back: (own: boolean, name: string) => (own ? 'Você' : name),
  unavailable:
    'Não deu para ler as estatísticas agora. Tente de novo daqui a pouco.',
  empty: (own: boolean, name: string) =>
    own
      ? 'Você ainda não tem nenhum filme visto. Importe seu Letterboxd ou dê Notas, e as estatísticas aparecem aqui.'
      : `${name} ainda não tem nenhum filme visto. Importe o Letterboxd de ${name} ou dê Notas, e as estatísticas aparecem aqui.`,
  importLink: 'Importar',
  tiles: {
    films: (n: number) => (n === 1 ? 'filme' : 'filmes'),
    hours: (n: number) => (n === 1 ? 'hora' : 'horas'),
    directors: (n: number) => (n === 1 ? 'diretor' : 'diretores'),
    countries: (n: number) => (n === 1 ? 'país' : 'países'),
  },
  /** The Vezes of the films of the tiles, every viewing (#2959). */
  viewings: (films: number, times: number) =>
    `${films === 1 ? 'Visto' : 'Vistos'} ${times === 1 ? '1 vez' : `${count(times)} vezes`}${times > films ? ', com as Reprises' : ''}.`,
  /** The films outside the hours. */
  withoutDuration: (n: number) =>
    n === 1
      ? '1 filme sem duração conhecida ficou fora das horas.'
      : `${count(n)} filmes sem duração conhecida ficaram fora das horas.`,
  ratings: {
    title: 'Notas',
    caption: 'Quantos filmes com cada Nota, de 0,5 a 5 estrelas',
    /** Her Notas of the films seen, the Séries de TV apart (#629): says
     * so, since Meu gosto counts every Nota (#923). */
    lead: (n: number, mean: number, shows = 0) =>
      `${n === 1 ? '1 Nota de filme' : `${count(n)} Notas de filmes`}, média ${meanStarsLabel(mean)}.${showsApart(shows)}`,
    none: (shows = 0) => `Nenhuma Nota nos filmes vistos.${showsApart(shows)}`,
  },
  decades: {
    title: 'Décadas',
    caption: 'Filmes vistos por década de lançamento',
    head: ['Década', 'Filmes'] as const,
  },
  /** A list past its first five (#1289): "Ver todos os 10". */
  showAll: (n: number) => `Ver todos os ${n.toLocaleString('pt-BR')}`,
  /** The list under "Ver todos", for a screen reader: "Gêneros mais
   * vistos, por filmes: os outros". */
  restCaption: (caption: string) => `${caption}: os outros`,
  calendar: {
    title: 'Calendário',
    streak: (weeks: number) =>
      weeks === 1
        ? 'semana na maior sequência'
        : 'semanas seguidas, a maior sequência',
    /** One day only (#927, #969): "1 semana", in weeks as the streak
     * counts, not "de 10 jan a 10 jan". The year only when the two days'
     * differ, or for a single day (#1044). */
    streakSpan: (start: string, end: string) => {
      if (start === end)
        return `A maior sequência de semanas com filme: 1 semana (${dayName(start, true)}).`
      const years = start.slice(0, 4) !== end.slice(0, 4)
      return `A maior sequência de semanas com filme foi de ${dayName(start, years)} a ${dayName(end, years)}${years ? '' : ` de ${end.slice(0, 4)}`}.`
    },
    /** All time, beside the films of the tiles (#1044): the chart counts
     * the viewings with a day only. */
    undated: (dated: number) =>
      `O calendário conta ${dated === 1 ? 'a 1 vez' : `as ${count(dated)} vezes`} com data; os filmes vistos sem dia ficam fora dele.`,
    busyDays: (n: number) =>
      n === 1 ? 'dia com 2 ou mais filmes' : 'dias com 2 ou mais filmes',
    first: (n: number) => (n === 1 ? 'primeira vez' : 'primeiras vezes'),
    repeats: (n: number) => (n === 1 ? 'Reprise' : 'Reprises'),
    inYear: (year: number, n: number) =>
      `${n === 1 ? 'lançado' : 'lançados'} em ${year}`,
    earlier: (n: number) => (n === 1 ? 'lançado antes' : 'lançados antes'),
    heat: (year: number) => `Filmes por dia em ${year}`,
    months: 'Filmes por mês',
    monthsHead: ['Mês', 'Filmes'] as const,
    years: 'Filmes por ano',
    yearsHead: ['Ano', 'Filmes'] as const,
    weekdays: 'Filmes por dia da semana',
    weekdaysHead: ['Dia', 'Filmes'] as const,
    weekdayNames: ['seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.', 'dom.'],
    /** A bar's name and the title of the films it opens (#1724): "34
     * filmes em 2024", "5 filmes em março de 2024", "2 filmes às terças". */
    bar: (n: number, when: string) =>
      `${count(n)} ${n === 1 ? 'filme' : 'filmes'} ${when}`,
    inYearBar: (year: string) => `em ${year}`,
    inMonthBar: (month: string) =>
      `em ${MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? month} de ${month.slice(0, 4)}`,
    onWeekday: [
      'às segundas',
      'às terças',
      'às quartas',
      'às quintas',
      'às sextas',
      'aos sábados',
      'aos domingos',
    ],
    /** Under the films of a bar: back to the calendar, closing them. */
    closeBar: 'Fechar',
  },
  /** Her Séries de TV (#629). */
  shows: {
    title: 'Séries',
    /** A Série de TV the Catálogo no longer has (#1034). */
    outsideCatalog: 'Uma série fora do Catálogo',
    tiles: {
      shows: (n: number) => (n === 1 ? 'série' : 'séries'),
      episodes: (n: number) => (n === 1 ? 'episódio' : 'episódios'),
      hours: (n: number) =>
        n === 1 ? 'hora de episódios' : 'horas de episódios',
      finished: (n: number) => (n === 1 ? 'terminada' : 'terminadas'),
    },
    started: (n: number, year: number | null) =>
      year === null
        ? `${n === 1 ? '1 série começada' : `${count(n)} séries começadas`} com data.`
        : `${n === 1 ? '1 série começada' : `${count(n)} séries começadas`} em ${year}.`,
    withoutDuration: (n: number) =>
      n === 1
        ? '1 episódio sem duração conhecida ficou fora das horas.'
        : `${count(n)} episódios sem duração conhecida ficaram fora das horas.`,
    months: 'Episódios por mês',
    monthsHead: ['Mês', 'Episódios'] as const,
    years: 'Episódios por ano',
    yearsHead: ['Ano', 'Episódios'] as const,
    mostWatched: 'Séries mais vistas',
    mostWatchedCaption: 'Séries com mais episódios vistos',
    finished: 'Terminadas',
    finishedOn: (date: string) => `terminou em ${dayName(date, true)}`,
    creators: 'Criadores',
    genres: 'Gêneros das séries',
    unit: 'séries',
    /** "Vila Serena (2019–2022)", "(2015–)" while it runs. */
    label: (title: string, year: number | null, endYear: number | null) =>
      year === null
        ? title
        : `${title} (${endYear === null ? `${year}–` : endYear === year ? year : `${year}–${endYear}`})`,
    empty: (own: boolean, name: string, year: number | null) => {
      const when = year === null ? '' : ` com data em ${year}`
      return own
        ? `Você não tem nenhum episódio visto${when}. Marque os episódios na página da série, ou importe o Trakt ou o TV Time.`
        : `${name} não tem nenhum episódio visto${when}.`
    },
  },
  /** Films and episodes together (#629). */
  all: {
    hours: (n: number) => (n === 1 ? 'hora no total' : 'horas no total'),
  },
  /** The link from her page. */
  link: (own: boolean, name: string) =>
    own ? 'Estatísticas' : `Estatísticas de ${name}`,
}

/** A name at the start of a label: "Você", not "você". */
export const capitalized = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1)

export const COMPARE = {
  /** "Bruno e Quim"; the Dono who looks first, as "Você" (#1096). */
  title: (a: string, b: string, viewer: 'a' | 'b' | null = null) =>
    viewer === 'a'
      ? `Você e ${b}`
      : viewer === 'b'
        ? `Você e ${a}`
        : `${a} e ${b}`,
  lead: (a: string, b: string, viewer: 'a' | 'b' | null = null) =>
    viewer === null
      ? `O gosto de ${a} ao lado do de ${b}, de todos os tempos: onde concordam, onde discordam e o que cada Pessoa mais vê.`
      : `O seu gosto ao lado do de ${viewer === 'a' ? b : a}, de todos os tempos: onde concordam, onde discordam e o que cada uma mais vê.`,
  /** Back to her page; to Meu gosto, by its name, for her own (#1233). */
  back: (name: string, own = false) => (own ? 'Meu gosto' : name),
  unavailable:
    'Não deu para ler a comparação agora. Tente de novo daqui a pouco.',
  tiles: {
    agreement: 'de acordo',
    /** Below the minimum of films both rated. */
    bothSeen: (n: number) =>
      n === 1 ? 'filme visto em comum' : 'filmes vistos em comum',
    shared: (n: number) =>
      n === 1 ? 'filme com nota em comum' : 'filmes com nota em comum',
    films: (n: number) => (n === 1 ? 'filme visto' : 'filmes vistos'),
    mean: 'média das Notas',
  },
  /** The agreement, 0 to 1, as a whole percentage. */
  percent: (value: number) => `${Math.round(value * 100)}%`,
  eachOne: 'Cada Pessoa',
  ratings: {
    title: 'Notas',
    /** "Você e Quim: …"; either may be "você" (#1233). */
    caption: (a: string, b: string) =>
      `${capitalized(a)} e ${b}: a parte das Notas de cada um em cada valor, de 0,5 a 5 estrelas`,
    lead: 'A parte das Notas de cada Pessoa em cada valor, de 0,5 a 5 estrelas.',
    none: 'Ninguém aqui deu Nota ainda.',
  },
  bothLoved: {
    title: 'Adorados em comum',
    lead: 'Filmes a que cada Pessoa deu uma das notas mais altas que costuma dar.',
    none: 'Ainda nenhum filme com nota alta em comum.',
  },
  disagreements: {
    title: 'Onde mais discordam',
    lead: 'Cada nota lida na escala de quem a deu.',
    none: (minShared: number) =>
      `Aparece a partir de ${count(minShared)} filmes com nota em comum.`,
  },
  film: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  sections: [
    { id: 'generos', part: 'genres', title: 'Gêneros' },
    { id: 'decadas', part: 'decades', title: 'Décadas' },
    { id: 'diretores', part: 'directors', title: 'Diretores' },
  ],
  /** The paired sections share one scale (#1233). */
  shareLead: 'A parte dos filmes vistos de cada um, na mesma escala.',
  /** A section's list of both, for a screen reader. */
  caption: (title: string) => `${title} dos dois`,
  /** Her share of her films: "42%", "menos de 1%". */
  share: (value: number) =>
    value > 0 && value < 0.005 ? '<1%' : `${Math.round(value * 100)}%`,
  /** A genre or director outside her most watched, for a screen reader. */
  outside: 'fora dos mais vistos',
  /** A decade without her films, for a screen reader. */
  noFilm: 'nenhum filme',
  /** The one mark of an empty cell, wherever the page has one (#1455). */
  emptyMark: '–',
  /** An empty list as one line (#1455): "Onde mais discordam: aparece a
   * partir de 10 filmes com nota em comum." */
  emptyLine: (title: string, none: string) =>
    `${title}: ${none.charAt(0).toLowerCase()}${none.slice(1)}`,
} as const
