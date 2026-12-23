// A Falha in words, the same in the push and in Operações: it imports nothing, so a page can load it.

/** What stopped a Falha from being repeated, or `owner`: it waits for her.
 * The row outlives the reports, so it takes these words and no others. */
export const LACK_WORDS = {
  file: 'o arquivo',
  browser: 'o navegador',
  app: 'o app',
  device: 'o aparelho',
  network: 'a rede',
  account: 'os dados da Conta',
  server: 'o servidor',
  steps: 'os passos',
  owner: 'a sua decisão',
} as const
export type FailureLack = keyof typeof LACK_WORDS
export const FAILURE_LACKS = Object.keys(LACK_WORDS) as [
  FailureLack,
  ...FailureLack[],
]

/** The version of a fix, with how it went out when the app kept its version
 * code (`+update`, `+site`). */
export const fixedInWords = (version: string) =>
  version.replace('+update', ' (atualização)').replace('+site', ' (no site)')
