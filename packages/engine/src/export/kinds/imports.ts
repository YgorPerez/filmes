import { byPerson, type MyDataKind } from './kind.ts'

const PREFIX = 'imports'

export const imports: MyDataKind = {
  kind: 'imports',
  prefix: PREFIX,
  about:
    'imports/: os arquivos originais que você importou (Letterboxd, Trakt, IMDb e outros) para essas Pessoas, como chegaram.',
  owns: byPerson(PREFIX),
}
