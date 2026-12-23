import { starsLabel, predictedLabel } from '@filmes/finder/stars'
import {
  type StatementSide,
  type FilmNotice,
  REWATCH_STATEMENT,
} from '#/content/person-action'
import { listed, shortDate } from './dates'
import { FILM_REFUSALS } from './film-refusals'
import type { FilmPageViewer } from '@filmes/engine'
import { ownSourceText } from './account-labels'

/** A film or a Série de TV. */
export type Kind = 'film' | 'show'

type ByKind = { readonly film: string; readonly show: string }

export const FILM_ACTIONS = {
  title: {
    film: 'O que fazer com este filme',
    show: 'O que fazer com esta série',
  } satisfies ByKind,
  /** The scale's name (#990). */
  yourRating: 'Sua nota',
  /** Her Nota now and its day, the scale's name over the cells that
   * change it (#923, #1087): the one line that says it. */
  ratingNow: (value: number, date: string) =>
    `Sua nota: ${starsLabel(value)} · ${date}`,
  /** Under the scale (#970): a tap gives the Nota. */
  rateHint: 'Toque na estrela, ou na metade dela, para gravar.',
  want: 'Quero ver',
  unwant: 'Tirar da minha lista',
  logWatch: 'Registrar que vi',
  /** After a Nota (#1542): the sheet's name, and the field's under the
   * Nota. */
  why: 'Quer dizer por quê?',
  whyHint: 'É opcional: a nota já está salva.',
  skip: 'Agora não',
  /** The Declarado she wrote, under her Nota (#1542). */
  declared: (text: string) => `Você disse: “${text}”.`,
  counts: {
    'a-favor': 'Conta a favor.',
    misto: 'Misto: só a nota conta.',
    contra: 'Conta contra.',
  } satisfies Record<StatementSide, string>,
  edit: 'Editar',
  /** After a Nota from 1 to 3 (#1542). */
  vetoAsk: {
    film: 'Nunca mais quer ver este filme?',
    show: 'Nunca mais quer ver esta série?',
  } satisfies ByKind,
  veto: 'Nunca mais',
  vetoText: 'Por quê? (opcional)',
  /** Under the reason (#990): an empty one is still a Veto. */
  vetoHint: {
    film: 'Sem motivo, fica “nunca mais”. O filme sai das suas Sessões.',
    show: 'Sem motivo, fica “nunca mais”. A série sai das suas Sessões.',
  } satisfies ByKind,
  unveto: (text: string) => `Tirar o Veto “${text}”`,
  statement: {
    film: 'O que você acha deste filme?',
    show: 'O que você acha desta série?',
  } satisfies ByKind,
  statementHint:
    'fica no seu gosto; a favor ou contra pesa nas próximas Sessões',
  side: 'Isso conta',
  sides: {
    'a-favor': 'a favor',
    misto: 'misto',
    contra: 'contra',
  } satisfies Record<StatementSide, string>,
  state: 'Gravar no meu gosto',
  similar: {
    film: 'Nova Sessão parecida com este',
    show: 'Nova Sessão parecida com esta',
  } satisfies ByKind,
  trailer: 'Ver o trailer',
  imdb: 'Abrir no IMDb',
  letterboxd: 'Abrir no Letterboxd',
  elsewhere: 'Em outros sites',
  newTab: '(abre em outra aba)',
  notices: {
    nota: 'Nota salva.',
    vetado: 'Veto gravado: o filme não aparece mais nas suas Sessões.',
    'veto-removido': 'Veto tirado.',
    declarado: 'Gravado no seu gosto.',
    vez: 'Salvo no seu Histórico.',
    'na-lista': 'Na sua lista para ver.',
    'fora-da-lista': 'Fora da sua lista para ver.',
    igual: 'Isso já estava salvo.',
    'nao-vi': 'Não vi: o Já visto, a nota e o que você registrou saíram.',
    desfeito: 'Desfeito: voltou tudo como estava.',
  } satisfies Record<FilmNotice, string>,
  /** Não vi's "Desfazer" (#2029), for the 10 seconds before the removal goes to Trakt. */
  undo: 'Desfazer',
  /** A Já visto an import or a Sessão gave (#2029): where it came from, in her words ("seu Trakt", "Sessão de 20 nov"). */
  seenElsewhere: (sources: readonly string[]) =>
    `Você viu por ${listed(sources)}: isso não sai por aqui.`,
  /** What a show's page says in place of the film's. */
  showNotices: {
    vetado: 'Veto gravado: a série não aparece mais nas suas Sessões.',
  } satisfies Partial<Record<FilmNotice, string>>,
  refusals: FILM_REFUSALS,
} as const

/** The Declarado she wrote of the film herself, the latest; the
 * Reveria's line is not one she wrote. */
export const declaredOf = (viewer: FilmPageViewer) =>
  viewer.statements.findLast(
    (s) => s.kind === 'said' && s.text !== REWATCH_STATEMENT,
  ) ?? null

/** "a", "a e b", "a, b e c". */
const andList = (items: readonly string[]) =>
  items.length <= 1
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

export const FILM_PAGE = {
  series: (name: string) => `Série: ${name}`,
  tmdbCollection: (name: string) => `Da coleção ${name}`,
  distinctions: 'Prêmios e listas',
  critics: 'Crítica',
  you: 'Você e este filme',
  youShow: 'Você e esta série',
  /** A show's span (#529): "2015–2022", "2015–" while it runs. */
  years: (from: number, to: number | null) => `${from}–${to ?? ''}`,
  episodeLength: (duration: string) => `episódios de ~${duration}`,
  /** Under the IMDb's Nota (#990): "81 mil votos". */
  votes: (count: string) => `${count} votos`,
  /** What a screen reader hears while the page loads (#990). */
  loading: 'Carregando a página…',
  /** The sheet's title (#990), over the film's own. */
  sheetTitle: { film: 'Filme', show: 'Série' },
  /** The sheet's link to the film's own page (#990). */
  openPage: 'Abrir página',
  /** The film's page opened from a vote's card (#1585): back to that
   * card. */
  backToVote: 'Voltar à votação',
  seen: (date: string) => `Você já viu · ${date}`,
  watchlist: (source: string) => `Na sua lista para ver · ${source}`,
  veto: (text: string, target: string) => `Seu Veto: “${text}” (${target})`,
  statement: (text: string) => `Você disse: “${text}”`,
  /** The tags her Letterboxd brought (#930): never "Você disse: tag: …". */
  tags: (tags: readonly string[]) =>
    `Você marcou com ${tags.length === 1 ? 'a tag' : 'as tags'} ${andList(tags)}`,
  /** Her review from the Letterboxd (#930), shown as her text, without
   * quotes around it. */
  review: 'Sua resenha',
  /** With how sure it is (#1702). */
  predicted: (value: number, raters: number, confidence: number) =>
    `${predictedLabel({ value, confidence })}, pela nota de ${raters} ${raters === 1 ? 'pessoa' : 'pessoas'} de gosto parecido`,
  /** Not a promise the lines may not keep (#1043). */
  why: 'Por que pode ser para você',
  /** The same list, on a film she saw or whose strongest line weighs
   * against it (#930). */
  whyNeutral: 'O que o Finder sabe',
  /** The shortcuts under the title (#1175), and each section's name. */
  shortcuts: 'Nesta página',
  sections: {
    watch: 'Onde assistir',
    synopsis: 'Sinopse',
    cast: 'Elenco',
    details: 'Ficha',
    why: 'Por que',
  },
  /** Where her part would be, with no Conta (#1175): each action says
   * what it does, and leads to Entrar and back. */
  signIn: {
    lead: {
      film: 'Com uma conta, o Finder diz por que este filme pode ser para você e guarda o que você acha dele.',
      show: 'Com uma conta, o Finder diz por que esta série pode ser para você e guarda o que você acha dela.',
    },
    enter: 'Entrar',
    actions: [
      {
        label: 'Quero ver',
        does: {
          film: 'Entre para guardar o filme na sua lista.',
          show: 'Entre para guardar a série na sua lista.',
        },
      },
      {
        label: 'Dar nota',
        does: {
          film: 'Entre para dar de meia a 5 estrelas: é por elas que o Finder aprende o seu gosto.',
          show: 'Entre para dar de meia a 5 estrelas: é por elas que o Finder aprende o seu gosto.',
        },
      },
      {
        label: 'Já vi',
        does: {
          film: 'Entre para marcar que você já viu este filme.',
          show: 'Entre para marcar os episódios que você já viu.',
        },
      },
    ],
  },
  unavailableTitle: 'A página não abriu',
  unavailable: 'O erro ficou registrado. Tente de novo daqui a pouco.',
  unknown: {
    title: 'Não achamos este filme',
    lead: 'Ele não está no Catálogo, ou o endereço veio cortado.',
    home: 'Ir para o início',
  },
} as const

/** Her Já visto (her Nota is over the scale), watchlist, Vetos, Declarados and Letterboxd
 * tags, as lines; her reviews are `Reviews`. */
export function viewerFacts(viewer: FilmPageViewer): string[] {
  // The Declarado under her Nota is said there, with Editar (#1542).
  const under = viewer.rating ? declaredOf(viewer) : null
  const tags = viewer.statements
    .filter((s) => s.kind === 'tag')
    .map((s) => s.text)
  // Her Nota and its day are the scale's name, over it (#1087).
  const seen = viewer.rating
    ? []
    : viewer.seen
      ? [FILM_PAGE.seen(shortDate(viewer.seen.date))]
      : []
  return [
    ...seen,
    ...(viewer.watchlist
      ? [
          FILM_PAGE.watchlist(
            ownSourceText(viewer.watchlist.source) ?? viewer.watchlist.source,
          ),
        ]
      : []),
    ...viewer.vetoes.map((v) => FILM_PAGE.veto(v.text, v.target)),
    ...viewer.statements
      .filter((s) => s.kind === 'said' && s.id !== under?.id)
      .map((s) => FILM_PAGE.statement(s.text)),
    ...(tags.length > 0 ? [FILM_PAGE.tags([...new Set(tags)])] : []),
  ]
}

/** "Por que pode ser para você" only while it reads as that, on a film she has not seen and whose lines are all for it
 * (#930): over a line that weighs against, it is "O que o Finder sabe" (#1348). */
export const whyTitle = (viewer: FilmPageViewer) =>
  viewer.seen || viewer.rating || viewer.lines.some((line) => line.against)
    ? FILM_PAGE.whyNeutral
    : FILM_PAGE.why
