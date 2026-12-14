// The social kinds of map #459 (ADR 0012), each a `DataStore` codec under
// its own prefix, filed by the author's own Pessoa (`lists/<slug>/...`).
// The Diário's entries left with it (#1744): they are Já vistos of her
// file now, which the `people` kind takes.
// Their codecs come with their tickets; the export already takes them.
// A comment is filed under the item it is about, so its author decides.

import { byAuthor, type MyDataKind } from './kind.ts'

const social = (kind: string, prefix: string, about: string): MyDataKind => ({
  kind,
  prefix,
  about: `${prefix}/: ${about}`,
  owns: byAuthor(prefix),
})

export const SOCIAL_KINDS: readonly MyDataKind[] = [
  social('lists', 'lists', 'as suas Listas de filmes.'),
  social('follows', 'follows', 'quem você segue.'),
  social('hearts', 'hearts', 'as suas Curtidas.'),
  {
    kind: 'comments',
    prefix: 'comments',
    about: 'comments/: os seus Comentários públicos.',
    owns: (path, mine) => mine.comments.has(path),
  },
  social('blocks', 'blocks', 'quem você bloqueou.'),
  social('flags', 'moderation/flags', 'as Denúncias que você fez.'),
]
