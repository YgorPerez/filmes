// Every document of a store, and a set of them into an empty users.sqlite
// (#1005, `pnpm anon:copy`): the fixture's documents read through one
// store come out the same through the other, and a store that already has
// documents refuses them.

import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  allDocuments,
  type StoredDocument,
  writeDocuments,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'

test('the documents of one store go into an empty users.sqlite as they are', async () => {
  const fixture = useFixture()
  const documents = await fixture.ok(allDocuments)
  expect(documents.map((d) => d.path)).toContain('people/bruno.md')

  const copy = {
    FILMES_DATA_STORE: 'sqlite',
    FILMES_USERS_DB: join(fixture.root, 'copy-users.sqlite'),
  }
  expect(await fixture.ok(writeDocuments(documents, 'a copy'), copy)).toBe(
    documents.length,
  )
  const copied: StoredDocument[] = await fixture.ok(allDocuments, copy)
  expect(copied.map((d) => [d.path, Buffer.from(d.body).toString()])).toEqual(
    documents.map((d) => [d.path, Buffer.from(d.body).toString()]),
  )

  const again = await fixture.run(writeDocuments(documents, 'again'), copy)
  expect(again.exitCode).toBe(2)
  const git = await fixture.run(writeDocuments(documents, 'git'), {
    FILMES_DATA_STORE: 'git',
  })
  expect(git.exitCode).toBe(2)
})
