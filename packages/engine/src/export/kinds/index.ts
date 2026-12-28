import { PEOPLE_FOLDER } from '../../people/people.ts'
import { SESSIONS_FOLDER } from '../../sessions/file.ts'
import { Effect } from 'effect'
import {
  accessOf,
  accountById,
  readAccounts,
  type Account,
  type PersonAccess,
  DataStore,
} from '../../data/DataStore.ts'
import {
  readHouseholds,
  withoutHouseholdLogin,
} from '../../households/Household.ts'
import { isMark } from '../../imports/service-lease.ts'
import { withoutAccount } from '../../imports/service-limits.ts'
import { zipStored } from '../../imports/zip.ts'
import { AccountAccess, ownSignIn, Run } from '../../runtime/Run.ts'
import type { EngineServices } from '../../runtime/Engine.ts'
import { engineError, type EngineError } from '../../runtime/EngineError.ts'
import type { SqliteError } from '../../sqlite/Sqlite.ts'
import { listSessions } from '../../sessions/directory.ts'
import { reportsOf } from '../../failures/reports.ts'
import { commentPath, readPublicComments } from '../../social/comments.ts'

// A kind of user data in "Baixar meus dados" (#605): the `DataStore` path prefix its codec writes under, which of
// those documents are the Conta's, and the line `LEIAME.txt` says about them. Register new kinds in `index.ts`.

/** What the Conta can call hers. */
interface Mine {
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

interface MyDataKind {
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
const byPerson =
  (prefix: string) =>
  (path: string, mine: Mine): boolean => {
    const person = personOf(prefix, path)
    return person !== null && mine.people.has(person)
  }

/** Documents filed by their author, always her own Pessoa (the social
 * kinds, ADR 0012: a keeper never writes for someone else). */
const byAuthor =
  (prefix: string) =>
  (path: string, mine: Mine): boolean =>
    personOf(prefix, path) === mine.self

// Every kind of user data "Baixar meus dados" takes (#605), in the order the ZIP lists them.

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

// The Casas she is a member of (#485) and their Coleções (#656), filed by the Casa, not by her. The restore leaves
// them out: a Casa is shared with its other members (#928). The offers each Casa last saw (`household-offers/`) are
// the TMDB's, a cache of the Chegou check, and stay out of the ZIP. So does a Não vi waiting for its due time
// (`unseen/`, #2029): it lives seconds, and what it holds is either back in her file or gone from it.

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

// The social kinds of map #459 (ADR 0012), each a `DataStore` codec under its own prefix, filed by the author's own Pessoa
// (`lists/<slug>/...`). The Diário's entries left with it (#1744): they are Já vistos of her file now, which the `people`
// kind takes. Their codecs come with their tickets; the export already takes them. A comment is filed under the item it is
// about, so its author decides.

const social = (kind: string, prefix: string, about: string): MyDataKind => ({
  kind,
  prefix,
  about: `${prefix}/: ${about}`,
  owns: byAuthor(prefix),
})

const SOCIAL_KINDS: readonly MyDataKind[] = [
  social('lists', 'lists', 'as suas Listas de filmes.'),
  social('follows', 'follows', 'quem você segue.'),
  social(
    'invites',
    'invites',
    'o seu convite de amizade, até quando vale e quem o aceitou.',
  ),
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

const MY_DATA_KINDS: readonly MyDataKind[] = [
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
  personal(
    'show-states',
    'as séries que cada Pessoa sua pausou ou largou, e desde quando.',
  ),
  personal(
    'connected-services',
    'o que veio das contas do Simkl, do AniList e do Kitsu e dos arquivos do MyAnimeList e do Kitsu, título por título, com o que você viu, a nota e o estado de lá, e o registro do que o Finder enviou a esses serviços, ao MyAnimeList e ao Trakt, com o que havia lá antes ou o que o seu último arquivo do MyAnimeList dizia.',
  ),
  personal(
    'unmatched',
    'os títulos desses serviços que o Finder ainda não achou no Catálogo.',
  ),
  personal(
    'part-ratings',
    'as Notas que cada Pessoa sua deu às partes de uma série, com os episódios de cada parte.',
  ),
  personal('favorites', 'os Favoritos de cada Pessoa sua, na ordem dela.'),
  personal(
    'push',
    'os aparelhos que recebem os Avisos de cada Pessoa sua, com os tipos que cada um aceita.',
  ),
  personal(
    'episode-notices',
    'os episódios de que cada Pessoa sua recebeu Aviso e em que dia.',
  ),
  personal(
    'release-notices',
    'os filmes recentes da lista de cada Pessoa sua, desde quando estão lá e o dia em que o Aviso da estreia saiu.',
  ),
  sessions,
  ...HOUSEHOLD_KINDS,
  ...SOCIAL_KINDS,
]

// "Baixar meus dados" (#605, map #459, ADR 0012; LGPD art. 18): a ZIP of everything a Conta can call hers.
// `account.json` has the Conta (id, e-mail, created date, Acesso rows; never the Google `sub` or a token, which
// live in the app's auth.sqlite); then each document of a kind in `kinds/` that is hers, at its `DataStore` path;
// `manifest.json` (versioned, for the restore of #642) lists them by kind, and `LEIAME.txt` says what each file is.
// The result is the bytes: the app streams them and keeps no copy.

/** The manifest's format; #642 reads it to restore. */
export const MY_DATA_VERSION = 1

export interface MyDataInput {
  /** The logged-in Conta's id. */
  readonly account: string
}

export interface MyData {
  readonly fileName: string
  /** The ZIP, a body a `Response` takes. */
  readonly content: Uint8Array<ArrayBuffer>
  /** How many documents of hers it carries. */
  readonly documents: number
}

interface Found {
  readonly account: Account
  readonly access: readonly PersonAccess[]
  /** Her own Pessoa and the ones no other Conta has Acesso to. */
  readonly people: ReadonlySet<string>
}

const findAccount = (id: string) =>
  readAccounts((db): Found | null => {
    const account = accountById(db, id)
    if (account === null) return null
    const access = accessOf(db, id)
    const alone = db.prepare(
      'SELECT COUNT(*) AS n FROM person_access WHERE person = ?',
    )
    const people = access
      .filter((a) => a.role === 'self' || alone.get(a.person)?.['n'] === 1)
      .map((a) => a.person)
    return { account, access, people: new Set(people) }
  })

/** The Sessions the Conta sees, as `listSessions` gives them to her. */
const visibleSessions = (found: Found) =>
  listSessions.pipe(
    Effect.provideService(AccountAccess, {
      account: found.account.id,
      self: found.account.person,
      people: new Set(found.access.map((a) => a.person)),
    }),
    Effect.map(({ sessions }) => new Set(sessions.map((s) => s.id))),
  )

interface Document {
  readonly path: string
  readonly kind: string
  readonly content: Uint8Array
}

/** Her documents of every kind, in the registry's order. */
const documentsOf = (mine: Mine) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const documents: Document[] = []
    for (const { kind, prefix, owns } of MY_DATA_KINDS)
      for (const path of yield* store.list(prefix)) {
        if (!owns(path, mine) || isMark(path)) continue
        let content = yield* store.readBytes(path)
        if (content && kind === 'households')
          content = yield* withoutHouseholdLogin(path, content)
        if (content && kind === 'connected-services')
          content = yield* withoutAccount(path, content)
        if (content !== null) documents.push({ path, kind, content })
      }
    return documents
  })

const json = (value: unknown) =>
  new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`)

/** Her Relatórios de falha (#2925), which are not in the `DataStore`. The
 * restore of #642 does not read them. */
const FAILURE_REPORTS = {
  kind: 'failure-reports',
  about:
    'failure-reports/: os Relatórios de falha enviados pela sua Conta nos últimos 30 dias, como o servidor os guarda, e a imagem que você juntou a um deles (.jpg).',
}

const reportDocuments = (account: string) =>
  Effect.map(reportsOf(account), (reports) =>
    reports.flatMap(({ image, ...report }): Document[] => {
      const { kind } = FAILURE_REPORTS
      const path = `${kind}/${report.id}`
      return [
        { path: `${path}.json`, kind, content: json(report) },
        ...(image ? [{ path: `${path}.jpg`, kind, content: image }] : []),
      ]
    }),
  )

const readme = (documents: readonly Document[]) => {
  const present = new Set(documents.map((d) => d.kind))
  const lines = [
    'Seus dados no Finder (finder.temestudo.cloud), como estavam ao baixar.',
    '',
    'account.json: a sua Conta (id, e-mail, data de criação) e as Pessoas a que ela tem acesso (self é você; keeper, uma Pessoa de que você cuida).',
    'manifest.json: a lista dos arquivos deste ZIP, com o tipo de cada um; a versão diz o formato.',
    ...[...MY_DATA_KINDS, FAILURE_REPORTS]
      .filter((k) => present.has(k.kind))
      .map((k) => k.about),
    '',
  ]
  return new TextEncoder().encode(lines.join('\n'))
}

/** The ZIP of everything the Conta `account` can call hers. */
export const exportMyData = (
  input: MyDataInput,
): Effect.Effect<MyData, EngineError | SqliteError, EngineServices | Run> =>
  Effect.gen(function* () {
    // The Conta is the input's: whoever opened her profile may not name it.
    yield* ownSignIn
    const found = yield* findAccount(input.account)
    if (found === null)
      return yield* engineError('invalid_usage', 'Conta desconhecida')
    const { today } = yield* Run
    const mine: Mine = {
      self: found.account.person,
      people: found.people,
      sessions: yield* visibleSessions(found),
      households: new Set(
        (yield* readHouseholds)
          .filter((h) => h.members.includes(found.account.person))
          .map((h) => h.slug),
      ),
      comments: new Set(
        (yield* readPublicComments)
          .filter((c) => c.author === found.account.person)
          .map((c) => commentPath(c.target, c.id)),
      ),
    }
    const documents = [
      ...(yield* documentsOf(mine)),
      ...(yield* reportDocuments(found.account.id)),
    ]
    const { id, email, createdOn } = found.account
    const content = zipStored([
      {
        name: 'manifest.json',
        content: json({
          version: MY_DATA_VERSION,
          exportedOn: today,
          files: documents.map(({ path, kind }) => ({ path, kind })),
        }),
      },
      {
        name: 'account.json',
        content: json({ id, email, createdOn, access: found.access }),
      },
      { name: 'LEIAME.txt', content: readme(documents) },
      ...documents.map(({ path, content }) => ({ name: path, content })),
    ])
    return {
      fileName: `filmes-meus-dados-${today}.zip`,
      content: new Uint8Array(content),
      documents: documents.length,
    }
  })
