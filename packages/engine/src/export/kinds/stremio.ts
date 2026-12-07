import { byPerson, type MyDataKind } from './kind.ts'

const PREFIX = 'stremio'

/** Her Stremio add-on (#698): the hash of its token, never the token, and
 * the Aberturas. The restore leaves it out: the link is made again (#928). */
export const stremio: MyDataKind = {
  kind: 'stremio',
  prefix: PREFIX,
  about:
    'stremio/: o add-on do Stremio de cada Pessoa sua (só o hash do link, que não abre nada) e os filmes abertos nele.',
  owns: byPerson(PREFIX),
}
