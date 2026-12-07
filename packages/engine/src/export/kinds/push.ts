import { byPerson, type MyDataKind } from './kind.ts'

const PREFIX = 'push'

/** The browsers that get her Avisos (#578). The restore leaves them out:
 * a subscription is one browser's, made again on it (#928). */
export const push: MyDataKind = {
  kind: 'push',
  prefix: PREFIX,
  about:
    'push/: os aparelhos que recebem os Avisos de cada Pessoa sua, com os tipos que cada um aceita.',
  owns: byPerson(PREFIX),
}
