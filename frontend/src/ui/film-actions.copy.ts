// The words of the film page's actions (#473).
import type { FilmNotice, FilmRefusal } from '#/content/film-action'

export const FILM_ACTIONS = {
  title: 'O que fazer com este filme',
  /** Her Nota now, over the scale that changes it (#923). */
  ratingNow: (n: number) => `Sua nota agora: ${n}.`,
  rate: 'Dar nota',
  change: 'Mudar nota',
  seen: 'Já vi',
  rewatch: 'Já vi, mas reveria',
  veto: 'Nunca mais',
  vetoText: 'Por quê',
  vetoHint: 'se ficar vazio, “nunca mais”',
  unveto: (text: string) => `Tirar o Veto “${text}”`,
  statement: 'O que você acha',
  statementHint: 'fica no seu gosto, sobre este filme',
  side: 'Pesa',
  inFavour: 'a favor',
  against: 'contra',
  state: 'Gravar',
  similar: 'Nova Sessão parecida com este',
  imdb: 'Abrir no IMDb',
  letterboxd: 'Abrir no Letterboxd',
  notices: {
    nota: 'Nota gravada.',
    visto: 'Já vi gravado.',
    reveria: 'Gravado: você já viu e reveria.',
    vetado: 'Veto gravado: o filme não aparece mais nas suas Sessões.',
    'veto-removido': 'Veto tirado.',
    declarado: 'Gravado no seu gosto.',
    igual: 'Isso já estava gravado: nada mudou.',
  } satisfies Record<FilmNotice, string>,
  refusals: {
    pedido: 'Faltou um campo, ou a nota não é de 1 a 10.',
    item: 'Esse Veto já não está no seu arquivo.',
    indisponivel: 'Não deu para gravar agora. Tente de novo daqui a pouco.',
    falha:
      'Não deu para gravar: o site teve um problema, e ele ficou registrado.',
  } satisfies Record<FilmRefusal, string>,
} as const
