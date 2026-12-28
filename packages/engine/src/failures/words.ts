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

/** The step a player writes for a file it left before its picture (#5013). */
export const LEFT_FILE = 'left_file'

/** Why it was left, one of these and no other. The app's own list is
 * `LeftFile.kt`, and a test there reads this one. */
export const LEFT_FILE_WORDS = {
  no_answer: 'o link não respondeu',
  refused: 'o link foi recusado',
  data_stopped: 'os dados pararam de chegar',
  unplayable: 'o formato ou o decodificador falhou',
  nobody: 'ninguém compartilhava o torrent',
  late: 'o tempo acabou',
  another_file: 'outro arquivo abriu antes',
  wrong_file: 'não era o filme ou não tinha o idioma',
  closed: 'a busca por ele foi encerrada',
  unknown: 'motivo desconhecido',
} as const

/** What Operações calls that step. */
export const LEFT_FILE_LABEL = 'Arquivo deixado antes da imagem'

/** The words of `reason`, or its own code when it is none of them. */
export const leftFileWords = (reason: string | undefined) =>
  reason === undefined
    ? undefined
    : Object.hasOwn(LEFT_FILE_WORDS, reason)
      ? LEFT_FILE_WORDS[reason as keyof typeof LEFT_FILE_WORDS]
      : reason
