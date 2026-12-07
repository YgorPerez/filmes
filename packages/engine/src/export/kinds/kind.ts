// A kind of user data in "Baixar meus dados" (#605): the `DataStore` path
// prefix its codec writes under, which of those documents are the Conta's,
// and the line `LEIAME.txt` says about them. A new kind (another map's) is a
// new file here, listed in `index.ts`; the export itself does not change.

/** What the Conta can call hers. */
export interface Mine {
  /** Her own Pessoa (`self`). */
  readonly self: string
  /** Her own Pessoa and the ones only she keeps. */
  readonly people: ReadonlySet<string>
  /** The ids of the Sessions she can see. */
  readonly sessions: ReadonlySet<string>
  /** The slugs of the Casas her own Pessoa is a member of. */
  readonly households: ReadonlySet<string>
  /** The paths of the Comentários públicos she wrote, which live under
   * the item they are about, not under her (#601). */
  readonly comments: ReadonlySet<string>
}

export interface MyDataKind {
  /** The manifest's name for it. */
  readonly kind: string
  /** The `DataStore` folder its documents live under. */
  readonly prefix: string
  /** What `LEIAME.txt` says about it, in pt-BR. */
  readonly about: string
  /** Whether the document at `path` (under `prefix`) is hers. */
  readonly owns: (path: string, mine: Mine) => boolean
}

/** The Pessoa a document under `prefix` belongs to: the folder right under
 * it (`imports/ana/x.zip`), or the file's name without its extension
 * (`people/ana.md`). */
const personOf = (prefix: string, path: string): string | null => {
  if (!path.startsWith(`${prefix}/`)) return null
  const rest = path.slice(prefix.length + 1)
  const slash = rest.indexOf('/')
  if (slash >= 0) return rest.slice(0, slash)
  const dot = rest.lastIndexOf('.')
  return dot > 0 ? rest.slice(0, dot) : rest
}

/** Documents filed by Pessoa, any of her Pessoas. */
export const byPerson =
  (prefix: string) =>
  (path: string, mine: Mine): boolean => {
    const person = personOf(prefix, path)
    return person !== null && mine.people.has(person)
  }

/** Documents filed by their author, always her own Pessoa (the social
 * kinds, ADR 0012: a keeper never writes for someone else). */
export const byAuthor =
  (prefix: string) =>
  (path: string, mine: Mine): boolean =>
    personOf(prefix, path) === mine.self
