import type { SessionEditRefusal } from '#/content/session-edit'
import { SESSIONS } from './sessions.copy'

/** The edit form of an open Session (#372). */
export const SESSION_EDIT = {
  /** Nova Sessão's fields, the same here. */
  form: SESSIONS.form,
  unavailable: SESSIONS.unavailable,
  back: 'Voltar para a Sessão',
  title: 'Editar o pedido',
  label: 'Editar o pedido da Sessão',
  lead: 'Os filmes que ainda passam ficam no número; os que não passam saem e o lugar é preenchido. Um Clima novo troca a lista inteira.',
  /** In the head's ⋯ menu of an open Session. */
  menu: 'Editar pedido',
  /** Come from the Cartaz's acrescentar with a list filter (#1221). */
  filled: (words: readonly string[]) =>
    `${words.map((w) => `“${w}”`).join(', ')}, do Cartaz, já ${words.length > 1 ? 'estão' : 'está'} nos Filtros. Para valer, toque em Salvar e refazer.`,
  words: 'O pedido',
  wordsHint: 'opcional. As palavras ficam guardadas com a Sessão.',
  submit: 'Salvar e refazer',
  /** The save bar's line (#1166): what this edit puts in and takes out of
   * the request, against the form as it came. */
  changed: (added: readonly string[], removed: readonly string[]) =>
    added.length + removed.length === 0
      ? 'Nada mudou ainda.'
      : [
          added.length > 0 ? `Entra: ${added.join(' · ')}.` : null,
          removed.length > 0 ? `Sai: ${removed.join(' · ')}.` : null,
        ]
          .filter((part) => part !== null)
          .join(' '),
  unknown: 'Não encontrei essa Sessão.',
  closed:
    'Esta Sessão já foi contada: o pedido dela não muda mais. Para mudar quem estava, use Corrigir o que contei.',
  absent: 'Só quem estava na Sessão edita o pedido dela.',
  refusals: {
    ...SESSIONS.refusals,
    fechada:
      'Esta Sessão foi contada enquanto você editava: o pedido dela não muda mais.',
    ausente: 'Só quem estava na Sessão edita o pedido dela.',
  } satisfies Record<SessionEditRefusal, string>,
}
