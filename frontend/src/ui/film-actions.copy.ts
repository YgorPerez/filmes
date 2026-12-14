// The words of the film page's actions (#473), and of the series page's
// (#930): each that names the title has a film's and a show's.
import type {
  FilmNotice,
  FilmRefusal,
  StatementSide,
} from '#/content/film-action'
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
