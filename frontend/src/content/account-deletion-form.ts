/** "Excluir minha conta" (#606): the confirmation page, and where it posts. */
export const ACCOUNT_DELETION_PAGE = '/meu-gosto/excluir-conta'
export const ACCOUNT_DELETION_POST = '/conta/excluir'

/** The login page's query after a deletion: it says the Conta is gone. */
export const ACCOUNT_DELETED = 'conta=excluida'

/** Why the page came back: the handle typed was not hers, or the server
 * cannot delete now. */
const ERRORS = ['handle', 'indisponivel', 'falha'] as const
export type AccountDeletionError = (typeof ERRORS)[number]
export const isAccountDeletionError = (
  value: unknown,
): value is AccountDeletionError =>
  (ERRORS as readonly unknown[]).includes(value)
