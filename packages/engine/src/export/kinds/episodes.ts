import { byPerson, type MyDataKind } from './kind.ts'

const PREFIX = 'episodes'

/** Her episode history (#513), which the restore brings back (#928). */
export const episodes: MyDataKind = {
  kind: 'episodes',
  prefix: PREFIX,
  about:
    'episodes/: os episódios de série que cada Pessoa sua viu, com o dia, a Fonte e a nota de cada um.',
  owns: byPerson(PREFIX),
}
