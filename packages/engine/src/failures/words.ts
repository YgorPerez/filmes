import type { FailureLack } from './join.ts'

// A Falha in words, the same in the push and in Operações: it imports nothing, so a page can load it.

/** What a Falha lacks. */
export const LACK_WORDS: Readonly<Record<FailureLack, string>> = {
  file: 'o arquivo',
  browser: 'o navegador',
  app: 'o app',
  device: 'o aparelho',
  network: 'a rede',
  account: 'os dados da Conta',
  server: 'o servidor',
  steps: 'os passos',
  owner: 'a sua decisão',
}

/** The version of a fix, with how it went out when the app kept its version
 * code (`+update`, `+site`). */
export const fixedInWords = (version: string) =>
  version.replace('+update', ' (atualização)').replace('+site', ' (no site)')
