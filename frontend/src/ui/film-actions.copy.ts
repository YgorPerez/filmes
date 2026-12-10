// The words of the film page's actions (#473), and of the series page's
// (#930): each that names the title has a film's and a show's.
import type { FilmNotice, FilmRefusal } from '#/content/film-action'
import { ratingText } from './ds/nota'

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
  ratingNow: (value: string, date: string) =>
    `Sua nota: ${ratingText(value)} · ${date}`,
  /** Under the scale (#970): a tap on a number gives the Nota. */
  rateHint: 'Um toque no número grava a nota.',
  want: 'Quero ver',
  unwant: 'Tirar da minha lista',
  logDiary: 'Registrar no diário',
  /** Under the Nota (#1043), as in Avaliar. */
  seen: 'Vi, sem nota',
  rewatch: 'Já vi, mas reveria',
  veto: 'Nunca mais',
  vetoText: 'Por quê? (opcional)',
  /** Under the reason (#990): an empty one is still a Veto. */
  vetoHint: {
    film: 'Sem motivo, fica “nunca mais”. O filme sai das suas Sessões.',
    show: 'Sem motivo, fica “nunca mais”. A série sai das suas Sessões.',
  } satisfies ByKind,
  vetoWithReason: 'Vetar com o motivo',
  /** Where she writes what she thinks (#990). */
  tasteTitle: 'No seu gosto',
  unveto: (text: string) => `Tirar o Veto “${text}”`,
  statement: {
    film: 'O que você acha deste filme?',
    show: 'O que você acha desta série?',
  } satisfies ByKind,
  statementHint: 'fica no seu gosto e pesa nas próximas Sessões',
  side: 'Isso conta',
  inFavour: 'a favor',
  against: 'contra',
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
    visto: 'Já vi salvo.',
    reveria: 'Gravado: você já viu e reveria.',
    vetado: 'Veto gravado: o filme não aparece mais nas suas Sessões.',
    'veto-removido': 'Veto tirado.',
    declarado: 'Gravado no seu gosto.',
    'na-lista': 'Na sua lista para ver.',
    'fora-da-lista': 'Fora da sua lista para ver.',
    igual: 'Isso já estava salvo.',
  } satisfies Record<FilmNotice, string>,
  /** What a show's page says in place of the film's. */
  showNotices: {
    vetado: 'Veto gravado: a série não aparece mais nas suas Sessões.',
  } satisfies Partial<Record<FilmNotice, string>>,
  refusals: {
    pedido: 'Faltou um campo, ou a nota não é de 1 a 10.',
    item: 'Esse Veto já não está no seu arquivo.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
  } satisfies Record<FilmRefusal, string>,
} as const
