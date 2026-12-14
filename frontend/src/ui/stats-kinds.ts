import { ratingText } from './ds/nota'
import type { StatsShows, PublicYearInReview, StatsFilm } from '@filmes/engine'
import { MONTH_NAMES } from './dates'
import { yearInReviewTitle } from './page-title'

const count = (n: number) => n.toLocaleString('pt-BR')

/** A mean on 1 to 10 with one decimal at most: "8,3". */
export const oneDecimal = (value: number) => Math.round(value * 10) / 10

const MONTHS = [
  'jan.',
  'fev.',
  'mar.',
  'abr.',
  'mai.',
  'jun.',
  'jul.',
  'ago.',
  'set.',
  'out.',
  'nov.',
  'dez.',
] as const

/** A month of `YYYY-MM`, short: "jan.". */
export const monthName = (month: string) =>
  MONTHS[Number(month.slice(5, 7)) - 1] ?? month

/** A day of `YYYY-MM-DD`, short, as the Retrospectiva says it (#1044):
 * "5 jan", with the year when `withYear`: "5 jan 2025". */
const dayName = (date: string, withYear: boolean) =>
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

const films = (n: number) => (n === 1 ? '1 filme' : `${count(n)} filmes`)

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
      `${n === 1 ? '1 Nota de filme' : `${count(n)} Notas de filmes`}, média ${ratingText(oneDecimal(mean))}.${showsApart(shows)}`,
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
  /** The rankings the page shows, in order: a section of `personStats`
   * that is a ranking, or a part of one that groups them (the crew, the
   * themes). What the engine returns and this list does not name is left
   * out; so is a ranking without films. */
  rankings: [
    { section: 'genres', title: 'Gêneros' },
    { section: 'countries', title: 'Países' },
    { section: 'languages', title: 'Idiomas' },
    { section: 'crew', part: 'directors', title: 'Diretores' },
    { section: 'crew', part: 'cast', title: 'Elenco' },
    { section: 'crew', part: 'writers', title: 'Roteiro' },
    { section: 'crew', part: 'cinematographers', title: 'Fotografia' },
    { section: 'crew', part: 'producers', title: 'Produção' },
    { section: 'crew', part: 'composers', title: 'Música' },
    { section: 'crew', part: 'studios', title: 'Estúdios' },
    { section: 'themes', part: 'tags', title: 'Temas' },
    { section: 'themes', part: 'moods', title: 'Climas' },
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
    filmLists: 'Listas no filmes',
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
      `${films(current)} na lista agora. Dos ${films(listed)} que já estiveram nela, ${count(seen)} ${seen === 1 ? 'foi visto' : 'foram vistos'}${year === null ? '' : ` em ${year}`}.`,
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

// What the Estatísticas count (#629, map #586): whether a period has a Série
// de TV. The years its tabs offer come from the engine (`tabs`, #1085),
// whatever the page counts.

/** Whether she has anything to show: a show or an episode in the period. */
export const hasShows = (shows: StatsShows) =>
  shows.shows > 0 || shows.episodes > 0

const yearInReviewCardFilmsCount = (n: number) => n.toLocaleString('pt-BR')

const yearInReviewCardFilmsFilms = (n: number) =>
  n === 1 ? '1 filme' : `${yearInReviewCardFilmsCount(n)} filmes`

const hours = (n: number) =>
  n === 1 ? '1 hora' : `${yearInReviewCardFilmsCount(n)} horas`

export const YEAR_IN_REVIEW_CARD = {
  heading: 'RETROSPECTIVA',
  label: (review: PublicYearInReview) =>
    `Retrospectiva de ${review.year} de ${review.name}: ${yearInReviewCardFilmsFilms(review.totals.films)} e ${hours(Math.round(review.totals.minutes / 60))}.`,
  films: (n: number) => (n === 1 ? 'filme' : 'filmes'),
  hours: (n: number) => (n === 1 ? 'hora' : 'horas'),
  viewings: (n: number) => (n === 1 ? 'vez' : 'vezes'),
  summary: (filmCount: number, hourCount: number) =>
    `${yearInReviewCardFilmsFilms(filmCount)} · ${hours(hourCount)}`,
  top: 'As maiores Notas',
  firstAndLast: 'O primeiro e o último',
  rating: ratingText,
  /** TMDB's name where its posters are (the credits' rule). */
  posters: 'Pôsteres: TMDB',
  share: {
    share: 'Compartilhar',
    download: 'Baixar imagem',
    /** The file the phone saves or shares. */
    fileName: (handle: string, year: number) =>
      `retrospectiva-${year}-${handle}.png`,
    title: yearInReviewTitle,
    failed:
      'Não deu para compartilhar a imagem. Tente de novo ou baixe a imagem.',
  },
}

/** The sentence with its period, once: "jan." already ends in one. */
const endSentence = (text: string) => (text.endsWith('.') ? text : `${text}.`)

export const YEAR_IN_REVIEW = {
  title: (own: boolean, name: string, year: number) =>
    own
      ? `Sua Retrospectiva de ${year}`
      : `Retrospectiva de ${year} de ${name}`,
  lead: (own: boolean, name: string, year: number) =>
    own
      ? `O seu ${year} no cinema, contado pelos filmes que você viu com data.`
      : `O ${year} de ${name} no cinema, contado pelos filmes que viu com data.`,
  back: 'Estatísticas',
  unavailable:
    'Não deu para ler a Retrospectiva agora. Tente de novo daqui a pouco.',
  empty: (own: boolean, name: string, year: number) =>
    own
      ? `Nenhum filme com data de quando você viu em ${year}. O diário do Letterboxd, o histórico do Trakt e as Sessões contadas dão essa data.`
      : `Nenhum filme com data de quando ${name} viu em ${year}. O diário do Letterboxd, o histórico do Trakt e as Sessões contadas dão essa data.`,
  /** A year not offered yet (#927): the current one before December 1st,
   * or one to come. */
  soon: (own: boolean, name: string, year: number) => ({
    title: `Ainda pouco em ${year}`,
    body: own
      ? `A sua Retrospectiva de ${year} abre em 1º de dezembro de ${year}, com o ano quase inteiro para contar.`
      : `A Retrospectiva de ${year} de ${name} abre em 1º de dezembro de ${year}, com o ano quase inteiro para contar.`,
    link: `Ver as Estatísticas de ${year}`,
  }),
  tiles: {
    films: (n: number) => (n === 1 ? 'filme' : 'filmes'),
    hours: (n: number) => (n === 1 ? 'hora' : 'horas'),
    viewings: (n: number) =>
      n === 1 ? 'vez, com as Reprises' : 'vezes, com as Reprises',
  },
  withoutDuration: (n: number) =>
    n === 1
      ? '1 filme sem duração conhecida ficou fora das horas.'
      : `${yearInReviewCardFilmsCount(n)} filmes sem duração conhecida ficaram fora das horas.`,
  first: 'O primeiro do ano',
  last: 'O último do ano',
  milestones: 'Marcos',
  milestone: (n: number) => `${yearInReviewCardFilmsCount(n)}º filme do ano`,
  top: {
    title: 'As maiores Notas',
    caption: (year: number) => `Os filmes de ${year} com as suas maiores Notas`,
  },
  rating: ratingText,
  people: {
    title: 'Quem mais apareceu',
    director: 'Diretor',
    actor: 'Elenco',
    films: yearInReviewCardFilmsFilms,
  },
  numbers: {
    title: 'O ano em números',
    repeats: (first: number, repeats: number) =>
      `${yearInReviewCardFilmsFilms(first)} pela primeira vez e ${repeats === 1 ? '1 Reprise' : `${yearInReviewCardFilmsCount(repeats)} Reprises`}.`,
    released: (year: number, inYear: number, earlier: number) =>
      `${yearInReviewCardFilmsFilms(inYear)} ${inYear === 1 ? 'lançado' : 'lançados'} em ${year} e ${yearInReviewCardFilmsFilms(earlier)} ${earlier === 1 ? 'mais antigo' : 'mais antigos'}.`,
    /** One day only (#927, #969) reads "1 semana com filme (10 de jan.)". The dates may end
     * in a period ("jan."): the sentence does not add another. */
    streak: (weeks: number, start: string, end: string) =>
      endSentence(
        start === end
          ? `A maior sequência: 1 semana com filme (${start})`
          : weeks === 1
            ? `A maior sequência: 1 semana com filme, de ${start} a ${end}`
            : `A maior sequência: ${yearInReviewCardFilmsCount(weeks)} semanas seguidas com filme, de ${start} a ${end}`,
      ),
  },
  sessions: {
    title: 'Sessões',
    count: (n: number) =>
      n === 0
        ? 'Nenhuma Sessão no ano.'
        : n === 1
          ? '1 Sessão no ano.'
          : `${yearInReviewCardFilmsCount(n)} Sessões no ano.`,
    favourite: 'O Filme escolhido de que mais gostou',
    liked: 'gostou',
  },
  /** Her Séries de TV of the year (#629). */
  shows: {
    title: 'Séries do ano',
    lead: (episodes: number, shows: number) =>
      `${episodes === 1 ? '1 episódio' : `${yearInReviewCardFilmsCount(episodes)} episódios`} de ${shows === 1 ? '1 série' : `${yearInReviewCardFilmsCount(shows)} séries`}.`,
    hours: (n: number) =>
      n === 1
        ? '1 hora de episódios.'
        : `${yearInReviewCardFilmsCount(n)} horas de episódios.`,
    started: (n: number) =>
      n === 1
        ? '1 série começada no ano.'
        : `${yearInReviewCardFilmsCount(n)} séries começadas no ano.`,
    most: 'As mais vistas',
    episodes: (n: number) =>
      n === 1 ? '1 episódio' : `${yearInReviewCardFilmsCount(n)} episódios`,
    finished: 'Terminou',
    empty: (own: boolean, name: string, year: number) =>
      own
        ? `Nenhum episódio com data de quando você viu em ${year}.`
        : `Nenhum episódio com data de quando ${name} viu em ${year}.`,
  },
  /** The link from a year's tab of the Estatísticas (#621). */
  link: {
    year: (year: number) => `Retrospectiva de ${year}`,
  },
}

// The films on the Retrospectiva's share image (#628, map #586).

export type CardFormat = 'story' | 'og'

/** The films the card shows: her highest Notas, else the first and the
 * last of the year. */
export const cardFilms = (
  review: PublicYearInReview,
  format: CardFormat,
): ReadonlyArray<StatsFilm> => {
  const films =
    review.top.length > 0
      ? review.top
      : [review.first, review.last].filter(
          (film, i, all): film is NonNullable<typeof film> =>
            film !== null &&
            all.findIndex((other) => other?.filmId === film.filmId) === i,
        )
  return films.slice(0, format === 'story' ? 5 : 3)
}
