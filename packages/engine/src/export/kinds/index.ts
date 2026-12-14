// Every kind of user data "Baixar meus dados" takes (#605), in the order
// the ZIP lists them.

import { PEOPLE_FOLDER } from '../../people/people.ts'
import { byPerson, type MyDataKind, type Mine, byAuthor } from './kind.ts'
import { SESSIONS_FOLDER } from '../../sessions/file.ts'

const personal = (prefix: string, about: string): MyDataKind => ({
  kind: prefix,
  prefix,
  about: `${prefix}/: ${about}`,
  owns: byPerson(prefix),
})

const FOLDER = `${SESSIONS_FOLDER}/`

const sessions: MyDataKind = {
  kind: 'sessions',
  prefix: SESSIONS_FOLDER,
  about:
    'sessions/: as Sessões que você vê, com o pedido, as listas de cada versão, os Votos e o que cada um achou.',
  owns: (path, mine) =>
    path.startsWith(FOLDER) &&
    path.endsWith('.md') &&
    mine.sessions.has(path.slice(FOLDER.length, -'.md'.length)),
}

// The Casas she is a member of (#485) and their Coleções (#656), filed by
// the Casa, not by her. The restore leaves them out: a Casa is shared with
// its other members (#928). The offers each Casa last saw
// (`household-offers/`) are the TMDB's, a cache of the Chegou check, and
// stay out of the ZIP.

const byHousehold =
  (prefix: string, extension: string) =>
  (path: string, mine: Mine): boolean =>
    path.startsWith(`${prefix}/`) &&
    path.endsWith(extension) &&
    mine.households.has(path.slice(prefix.length + 1, -extension.length))

const HOUSEHOLD_KINDS: readonly MyDataKind[] = [
  {
    kind: 'households',
    prefix: 'households',
    about:
      'households/: as Casas de que você é membro, com os membros, os Padrões, os Serviços, a Lista e onde pararam nas séries.',
    owns: byHousehold('households', '.md'),
  },
  {
    kind: 'household-collections',
    prefix: 'household-collections',
    about:
      'household-collections/: a Coleção de cada Casa sua, os filmes que ela tem em disco ou em arquivo.',
    owns: byHousehold('household-collections', '.json'),
  },
]

// The social kinds of map #459 (ADR 0012), each a `DataStore` codec under
// its own prefix, filed by the author's own Pessoa (`lists/<slug>/...`).
// The Diário's entries left with it (#1744): they are Já vistos of her
// file now, which the `people` kind takes.
// Their codecs come with their tickets; the export already takes them.
// A comment is filed under the item it is about, so its author decides.

const social = (kind: string, prefix: string, about: string): MyDataKind => ({
  kind,
  prefix,
  about: `${prefix}/: ${about}`,
  owns: byAuthor(prefix),
})

const SOCIAL_KINDS: readonly MyDataKind[] = [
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

export const MY_DATA_KINDS: readonly MyDataKind[] = [
  personal(
    PEOPLE_FOLDER,
    'o arquivo de cada Pessoa que é sua (a sua e as que só você cuida), com Notas, Vetos, Declarados, Relatos, Como o app escolhe e a lista do que já viu.',
  ),
  personal(
    'imports',
    'os arquivos originais que você importou (Letterboxd, Trakt, IMDb e outros) para essas Pessoas, como chegaram.',
  ),
  personal(
    'programs',
    'os Programas que você salvou, com os Climas e as Restrições de cada um, e os Programas do app que você excluiu.',
  ),
  personal(
    'episodes',
    'os episódios de série que cada Pessoa sua viu, com o dia, a Fonte e a nota de cada um.',
  ),
  personal('favorites', 'os Favoritos de cada Pessoa sua, na ordem dela.'),
  personal(
    'push',
    'os aparelhos que recebem os Avisos de cada Pessoa sua, com os tipos que cada um aceita.',
  ),
  personal(
    'stremio',
    'o add-on do Stremio de cada Pessoa sua (só o hash do link, que não abre nada) e os filmes abertos nele.',
  ),
  sessions,
  ...HOUSEHOLD_KINDS,
  ...SOCIAL_KINDS,
]
