import { MONTHS } from './personal-words.ts'

export const count = (n: number) => n.toLocaleString('pt-BR')

/** A mean on 1 to 10 with one decimal at most: "8,3". */
export const oneDecimal = (value: number) => Math.round(value * 10) / 10

const SHORT_MONTHS = MONTHS.map((month) => `${month.slice(0, 3)}.`)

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

/** A signed difference to one place: "+1,2", "−0,4", "0". */
const signed = (value: number) => {
  const text = Math.abs(oneDecimal(value)).toLocaleString('pt-BR')
  return value > 0 ? `+${text}` : value < 0 ? `−${text}` : text
}

const statsKindsFilms = (n: number) =>
  n === 1 ? '1 filme' : `${count(n)} filmes`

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
    own ? 'Suas estatísticas' : `Estatísticas de ${name}`,
  lead: (own: boolean, name: string, year: number | null) => {
    const when = year === null ? 'de todos os tempos' : `em ${year}`
    return own
      ? `Os filmes que você ${year === null ? 'já viu' : 'viu'}, ${when}: quantos, quanto tempo, como você dá nota e o que mais aparece.`
      : `Os filmes que ${name} ${year === null ? 'já viu' : 'viu'}, ${when}: quantos, quanto tempo, como dá nota e o que mais aparece.`
  },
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
  /** The films outside the hours. */
  withoutDuration: (n: number) =>
    n === 1
      ? '1 filme sem duração conhecida ficou fora das horas.'
      : `${count(n)} filmes sem duração conhecida ficaram fora das horas.`,
  ratings: {
    title: 'Notas',
    caption: 'Quantos filmes com cada Nota, de 1 a 10',
    /** Her Notas of the films seen, the Séries de TV apart (#629): says
     * so, since Meu gosto counts every Nota (#923). */
    lead: (n: number, mean: number, shows = 0) =>
      `${n === 1 ? '1 Nota de filme' : `${count(n)} Notas de filmes`}, média ${count(oneDecimal(mean))} de 10.${showsApart(shows)}`,
    none: (shows = 0) => `Nenhuma Nota nos filmes vistos.${showsApart(shows)}`,
  },
  decades: {
    title: 'Décadas',
    caption: 'Filmes vistos por década de lançamento',
    head: ['Década', 'Filmes'] as const,
  },
  mostWatchedFilms: {
    title: 'Filmes mais vistos',
    caption: 'Filmes vistos mais de uma vez, com quantas vezes',
  },
  /** The rankings the page shows, in order: a section of `personStats` that is a ranking, or a part of one that groups them
   * (the crew, the themes). What the engine returns and this list does not name is left out; so is a ranking without films. */
  rankings: [
    { section: 'genres', title: rankingTitles.genres },
    { section: 'countries', title: rankingTitles.countries },
    { section: 'languages', title: rankingTitles.languages },
    { section: 'crew', part: 'directors', title: rankingTitles.directors },
    { section: 'crew', part: 'cast', title: rankingTitles.cast },
    { section: 'crew', part: 'writers', title: rankingTitles.writers },
    {
      section: 'crew',
      part: 'cinematographers',
      title: rankingTitles.cinematographers,
    },
    { section: 'crew', part: 'producers', title: rankingTitles.producers },
    { section: 'crew', part: 'composers', title: rankingTitles.composers },
    { section: 'crew', part: 'studios', title: rankingTitles.studios },
    { section: 'themes', part: 'tags', title: rankingTitles.tags },
    { section: 'themes', part: 'moods', title: rankingTitles.moods },
  ] as ReadonlyArray<{ section: string; part?: string; title: string }>,
  toggle: { watched: 'Vistos', rated: 'Nota' },
  /** The crew's lists in one card, a switch over them (#1455). */
  crewTitle: 'Elenco e equipe',
  /** The switch over the crew's lists, for the screen reader. */
  crewLabel: 'Que parte do elenco e da equipe',
  /** The page's one switch over every ranking (#1289), for the screen
   * reader. */
  toggleLabel: 'Ordem das listas',
  /** A list past its first five (#1289): "Ver todos os 10". */
  showAll: (n: number) => `Ver todos os ${n.toLocaleString('pt-BR')}`,
  /** The list under "Ver todos", for a screen reader: "Gêneros mais
   * vistos, por filmes: os outros". */
  restCaption: (caption: string) => `${caption}: os outros`,
  watchedCaption: (title: string, unit = 'filmes') =>
    `${title} mais vistos, por ${unit}`,
  ratedCaption: (title: string) =>
    `${title} de maior nota, pela média de 1 a 10`,
  /** No item has enough rated films for "Maior nota". */
  fewRated: 'Ainda faltam filmes com Nota para esta lista.',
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
      `em ${MONTHS[Number(month.slice(5, 7)) - 1] ?? month} de ${month.slice(0, 4)}`,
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
  crowd: {
    title: 'Contra o IMDb',
    /** In the person's words (#1428): how much more or less she gives
     * than the IMDb, then how often hers is the higher. A mean that rounds
     * to 0 is the same Nota (#1044). `who` null is the one looking. */
    lead: (who: string | null, mean: number, shareAbove: number) => {
      const gap = oneDecimal(mean)
      const amount = Math.abs(gap).toLocaleString('pt-BR')
      const gives =
        gap === 0
          ? 'a mesma nota que o IMDb'
          : `${amount} a ${gap > 0 ? 'mais' : 'menos'} que o IMDb`
      const share = `${Math.round(shareAbove * 100)}%`
      return who === null
        ? `Você dá em média ${gives}; em ${share} dos filmes, a sua nota é maior.`
        : `${who} dá em média ${gives}; em ${share} dos filmes, a nota de ${who} é maior.`
    },
    above: 'Mais acima do IMDb',
    below: 'Mais abaixo do IMDb',
    row: (rating: number, imdb: number, difference: number) =>
      `${count(rating)} · IMDb ${imdb.toLocaleString('pt-BR')} · ${signed(difference)}`,
  },
  progress: {
    title: 'Progresso',
    lead: (year: number | null) =>
      year === null
        ? 'Quantos filmes de cada lista foram vistos.'
        : `Quantos filmes de cada lista foram vistos em ${year}.`,
    lists: 'Listas',
    /** A curated list's label is a line of the film ("na Criterion
     * Collection"); here it names the list: "Criterion Collection". */
    listName: (label: string) => {
      const name = label.replace(/^n[ao]s? /, '')
      return name.charAt(0).toUpperCase() + name.slice(1)
    },
    awards: 'Ganhadores',
    /** Her Listas and those of whom she follows (#631). */
    filmLists: 'Listas no Finder',
    /** A followed Pessoa's Lista: "de Beto". */
    by: (name: string) => `de ${name}`,
    topRated: (n: number) => `As ${count(n)} maiores notas do IMDb`,
    of: (seen: number, total: number) => `${count(seen)} de ${count(total)}`,
    series: 'Séries de filmes',
    /** A group past its first five (#1362): "Ver todas as 70". */
    showAll: (n: number, feminine: boolean) =>
      feminine ? `Ver todas as ${count(n)}` : `Ver todos os ${count(n)}`,
    complete: 'completa',
    missing: (title: string) => `falta ${title}`,
    watchlist: 'Watchlist',
    watchlistLead: (
      current: number,
      listed: number,
      seen: number,
      year: number | null,
    ) =>
      `${statsKindsFilms(current)} na lista agora. Dos ${statsKindsFilms(listed)} que já estiveram nela, ${count(seen)} ${seen === 1 ? 'foi visto' : 'foram vistos'}${year === null ? '' : ` em ${year}`}.`,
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
    own ? 'Suas estatísticas' : `Estatísticas de ${name}`,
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
  /** A mean on 1 to 10, "7,4". */
  mean: (value: number) => count(oneDecimal(value)),
  eachOne: 'Cada Pessoa',
  ratings: {
    title: 'Notas',
    /** "Você e Quim: …"; either may be "você" (#1233). */
    caption: (a: string, b: string) =>
      `${capitalized(a)} e ${b}: a parte das Notas de cada um em cada valor, de 1 a 10`,
    lead: 'A parte das Notas de cada Pessoa em cada valor, de 1 a 10.',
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
  /** Each one's Nota, 1 to 10: "Bruno 9 · Quim 10", "Você 9 · Quim 10". */
  ratingsOf: (a: string, mine: number, b: string, theirs: number) =>
    `${capitalized(a)} ${mine} · ${capitalized(b)} ${theirs}`,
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
