// "Baixar meus dados" (#605, map #459, ADR 0012; LGPD art. 18): a ZIP of
// everything a Conta can call hers. `account.json` has the Conta (id,
// e-mail, created date, Acesso rows; never the Google `sub` or a token,
// which live in the app's auth.sqlite); then each document of a kind in
// `kinds/` that is hers, at its `DataStore` path; `manifest.json`
// (versioned, for the restore of #642) lists them by kind, and `LEIAME.txt`
// says what each file is. The result is the bytes: the app streams them and
// keeps no copy.

import { Effect } from 'effect'
import {
  accessOf,
  accountById,
  readAccounts,
  type Account,
  type PersonAccess,
} from '../data/accounts.ts'
import { DataStore } from '../data/DataStore.ts'
import { readHouseholds } from '../households/Household.ts'
import { zipStored } from '../imports/zip-write.ts'
import { AccountAccess } from '../runtime/AccountAccess.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { listSessions } from '../sessions/open.ts'
import { MY_DATA_KINDS } from './kinds/index.ts'
import type { Mine } from './kinds/kind.ts'
import { commentPath, readPublicComments } from '../social/comment-file.ts'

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
        if (!owns(path, mine)) continue
        const content = yield* store.readBytes(path)
        if (content !== null) documents.push({ path, kind, content })
      }
    return documents
  })

const json = (value: unknown) =>
  new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`)

const readme = (documents: readonly Document[]) => {
  const present = new Set(documents.map((d) => d.kind))
  const lines = [
    'Seus dados no filmes (cinema.temestudo.cloud), como estavam ao baixar.',
    '',
    'account.json: a sua Conta (id, e-mail, data de criação) e as Pessoas a que ela tem acesso (self é você; keeper, uma Pessoa de que você cuida).',
    'manifest.json: a lista dos arquivos deste ZIP, com o tipo de cada um; a versão diz o formato.',
    ...MY_DATA_KINDS.filter((k) => present.has(k.kind)).map((k) => k.about),
    '',
  ]
  return new TextEncoder().encode(lines.join('\n'))
}

/** The ZIP of everything the Conta `account` can call hers. */
export const exportMyData = (
  input: MyDataInput,
): Effect.Effect<MyData, EngineError, EngineServices | Run> =>
  Effect.gen(function* () {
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
    const documents = yield* documentsOf(mine)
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
