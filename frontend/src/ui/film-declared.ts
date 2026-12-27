import { plural } from '@filmes/finder/words'
import { starsLabel, predictedLabel } from '@filmes/finder/stars'
import { type StatementSide, REWATCH_STATEMENT } from '#/content/person-action'
import { type FilmNotice } from '#/content/film-search'
import { CARD_MENU } from '@filmes/finder/card-menu-words'
import { showStateNotice } from '@filmes/finder/show-state'
import { listed, shortDate } from './dates'
import { FILM_REFUSALS } from './film-refusals'
import type { FilmPageViewer, ShowState } from '@filmes/engine'
import { reasonSections } from '@filmes/finder/title-reasons'
import { onOwnList, seenBy } from './film-marks'
import { ownSourceText } from './account-labels'

/** A film or a Série de TV. */
export type Kind = 'film' | 'show'

export const FILM_ACTIONS = {
  title: 'O que fazer com este título',
  /** The scale's name (#990). */
  yourRating: 'Sua nota',
  /** Her Nota now and its day, the scale's name over the cells that
   * change it (#923, #1087): the one line that says it. */
  ratingNow: (value: number, date: string) =>
    `Sua nota: ${starsLabel(value)} · ${date}`,
  list: CARD_MENU.list,
  seen: CARD_MENU.seen,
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
  vetoAsk: 'Nunca mais quer ver este título?',
  veto: 'Nunca mais',
  vetoText: 'Por quê? (opcional)',
  /** Under the reason (#990): an empty one is still a Veto. */
  vetoHint: 'Sem motivo, fica “nunca mais”. O título sai das suas Sessões.',
  unveto: (text: string) => `Tirar o Veto “${text}”`,
  statement: 'O que você acha deste título?',
  statementHint:
    'fica no seu gosto; a favor ou contra pesa nas próximas Sessões',
  side: 'Isso conta',
  sides: {
    'a-favor': 'a favor',
    misto: 'misto',
    contra: 'contra',
  } satisfies Record<StatementSide, string>,
  state: 'Gravar no meu gosto',
  trailer: 'Ver o trailer',
  imdb: 'Abrir no IMDb',
  letterboxd: 'Abrir no Letterboxd',
  elsewhere: 'Em outros sites',
  newTab: '(abre em outra aba)',
  notices: {
    nota: 'Nota salva.',
    vetado: 'Veto gravado: o título não aparece mais nas suas Sessões.',
    'veto-removido': 'Veto tirado.',
    declarado: 'Gravado no seu gosto.',
    vez: 'Salvo no seu Diário.',
    'na-lista': 'Na sua lista para ver.',
    'fora-da-lista': 'Fora da sua lista para ver.',
    'sem-fillers': 'Próximo episódio vai pular os fillers desta série.',
    'com-fillers': 'Próximo episódio volta a incluir os fillers desta série.',
    pausada: showStateNotice('paused'),
    largada: showStateNotice('left'),
    retomada: showStateNotice(null),
    igual: 'Isso já estava salvo.',
    'nao-vi': 'Não vi: o Já visto, a nota e o que você registrou saíram.',
    desfeito: 'Desfeito: voltou tudo como estava.',
  } satisfies Record<FilmNotice, string>,
  /** Não vi's "Desfazer" (#2029), for the 10 seconds before the removal goes to Trakt. */
  undo: 'Desfazer',
  /** A Já visto an import or a Sessão gave (#2029): where it came from, in her words ("seu Trakt", "Sessão de 20 nov"). */
  seenElsewhere: (sources: readonly string[]) =>
    `Você viu por ${listed(sources)}: isso não sai por aqui.`,
  refusals: FILM_REFUSALS,
} as const

/** The Declarado she wrote of the film herself, the latest; the
 * Reveria's line is not one she wrote. */
export const declaredOf = (viewer: FilmPageViewer) =>
  viewer.statements.findLast(
    (s) => s.kind === 'said' && s.text !== REWATCH_STATEMENT,
  ) ?? null

export const FILM_PAGE = {
  series: (name: string) => `Série: ${name}`,
  tmdbCollection: (name: string) => `Da coleção ${name}`,
  distinctions: 'Prêmios e listas',
  critics: 'Crítica',
  you: 'Você e este título',
  /** A show's span (#529): "2015–2022", "2015–" while it runs. */
  years: (from: number, to: number | null) => `${from}–${to ?? ''}`,
  seasons: (n: number) => plural(n, 'temporada', 'temporadas'),
  episodeLength: (duration: string) => `episódios de ~${duration}`,
  /** Under the IMDb's Nota (#990): "81 mil votos". */
  votes: (count: string) => `${count} votos`,
  /** What a screen reader hears while the page loads (#990). */
  loading: 'Carregando a página…',
  /** The sheet's link to the film's own page (#990). */
  openPage: 'Abrir página',
  /** The film's page opened from a vote's card (#1585): back to that
   * card. */
  backToVote: 'Voltar à votação',
  seen: (date: string) => `Você já viu · ${date}`,
  showState: {
    paused: (date: string) => `Você pausou esta série · ${date}`,
    left: (date: string) => `Você largou esta série · ${date}`,
  } satisfies Record<ShowState, (date: string) => string>,
  watchlist: (source: string) => `Na sua lista para ver · ${source}`,
  veto: (text: string, target: string) => `Seu Veto: “${text}” (${target})`,
  statement: (text: string) => `Você disse: “${text}”`,
  /** The tags her Letterboxd brought (#930): never "Você disse: tag: …". */
  tags: (tags: readonly string[]) =>
    `Você marcou com ${tags.length === 1 ? 'a tag' : 'as tags'} ${listed(tags)}`,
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
  /** The tabs' name, for a screen reader (#2975). */
  parts: 'Partes da página',
  unavailableTitle: 'A página não abriu',
  unavailable: 'O erro ficou registrado. Tente de novo daqui a pouco.',
  unknown: {
    title: 'Não achamos este título',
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
  const { showState } = viewer
  return [
    ...(showState
      ? [FILM_PAGE.showState[showState.state](shortDate(showState.date))]
      : []),
    ...seen,
    // On her own Lista, Minha lista pressed says it.
    ...(viewer.watchlist && !onOwnList(viewer)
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

const sourced = (fact: string | null) => {
  const source = ownSourceText(fact)
  return source ? { source } : {}
}

/** Her reasons for the title and against it, as the page says them (#3825). */
export const viewerReasons = (viewer: FilmPageViewer) =>
  reasonSections(
    viewer.reasons.map(({ text, against, source, details }) => ({
      text,
      against,
      ...sourced(source),
      ...(details.length > 0 && {
        details: details.map((detail) => ({
          text: detail.text,
          ...sourced(detail.source),
        })),
      }),
    })),
    seenBy(viewer) || viewer.rating !== null,
  )

/** The title an app from before #3825 puts over `why`. "Por que pode ser para você" only while it reads as that, on a film she has not seen and whose lines are all for it
 * (#930): over a line that weighs against, it is "O que o Finder sabe" (#1348). */
export const whyTitle = (viewer: FilmPageViewer) =>
  viewer.seen || viewer.rating || viewer.lines.some((line) => line.against)
    ? FILM_PAGE.whyNeutral
    : FILM_PAGE.why
