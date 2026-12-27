// Automatic schema migrations on deploy and blue-green rollback on the fake VPS
// (`fake-vps.ts`, #1834).
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vite-plus/test'
import { databasePublishPlan } from './deploy-plan.ts'
import { followThePlan } from './vps.ts'
import { aVps, NO_BASH, SHA_1, SHA_2 } from './vps-test-kit.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'

function aDatabase(content: string) {
  const folder = tempFolder('vps-mig-db')
  const file = join(folder, 'filmes.sqlite')
  writeFileSync(file, `SQLite format 3\0${content}`)
  return file
}

function setupLiveWithDb(
  version = 'v1',
  firstImageSpec: { target: number; legacy?: boolean } = { target: 1 },
) {
  const vps = aVps()
  vps.setImageSchema(SHA_1, firstImageSpec)
  vps.publish(SHA_1)
  const dbFile = aDatabase(version)
  vps.setDatabaseSchema(`${version}.sqlite`, 1)
  followThePlan({
    steps: databasePublishPlan({
      file: dbFile,
      size: `SQLite format 3\0${version}`.length,
      version,
      paths: vps.paths,
    }),
    vps: vps.vps,
    say: (line) => vps.log.push(line),
  })
  vps.calls()
  vps.log.length = 0
  return {
    ...vps,
    dbDir: join(vps.paths.data, 'db'),
    dbVersions: () => readdirSync(join(vps.paths.data, 'db')).sort(),
    liveDb: () => vps.read(join(vps.paths.folder, 'db-live'))?.trim() ?? null,
    previousDb: () =>
      vps.read(join(vps.paths.folder, 'db-previous'))?.trim() ?? null,
  }
}

it.skipIf(NO_BASH)(
  'migrates a copy of the live DB, swaps blue-green, preserves the old DB untouched, and rolls back cleanly',
  () => {
    const vps = setupLiveWithDb('v1')
    writeFileSync(join(vps.dbDir, 'v0.sqlite'), 'SQLite format 3\0v0')
    writeFileSync(join(vps.dbDir, 'v1.sqlite-wal'), 'wal-pages')
    // The migrated copy came from the same dumps (`catalog-store-plan.ts`).
    const manifests = join(vps.paths.catalog, 'manifests')
    mkdirSync(manifests, { recursive: true })
    writeFileSync(join(manifests, 'v1'), 'the dumps of v1')

    vps.setImageSchema(SHA_2, { target: 2, from: 1 })
    vps.publish(SHA_2)

    const migrated = vps.liveDb()
    expect(vps.read(join(manifests, String(migrated)))).toBe('the dumps of v1')
    expect(migrated).toMatch(/^migrated-bbbbbbb-/)
    expect(vps.previousDb()).toBe('v1')
    expect(vps.live().app?.image).toBe(`filmes-app:sha-${SHA_2}`)
    expect(vps.variables('filmes-app')).toContain(
      `FILMES_DATABASE=/data/db/${migrated}.sqlite`,
    )
    expect(vps.read(join(vps.dbDir, 'v1.sqlite'))).toBe('SQLite format 3\0v1')
    expect(vps.read(join(vps.dbDir, 'v1.sqlite-wal'))).toBe('wal-pages')
    expect(vps.read(join(vps.dbDir, `${migrated}.sqlite`))).toBe(
      'SQLite format 3\0v1-migrated-to-2',
    )
    expect(vps.dbVersions()).toEqual([
      `${migrated}.sqlite`,
      'v1.sqlite',
      'v1.sqlite-wal',
    ])

    // Blue-green rollback back to SHA_1 switches cleanly back to db-previous (v1).
    vps.rollback()
    expect(vps.live().app?.image).toBe(`filmes-app:sha-${SHA_1}`)
    expect(vps.liveDb()).toBe('v1')
    expect(vps.previousDb()).toBe(migrated)
    expect(vps.variables('filmes-app')).toContain(
      'FILMES_DATABASE=/data/db/v1.sqlite',
    )
  },
)

it.skipIf(NO_BASH)(
  'fails closed on missing migration, check errors, low disk, failed migration, or nginx refusal without touching the live DB',
  () => {
    const vps = setupLiveWithDb('v1')
    const before = vps.live()

    // No migration registered for schema 1 -> 2.
    vps.setImageSchema(SHA_2, { target: 2 })
    expect(() => vps.publish(SHA_2)).toThrow(
      `The image sha-${SHA_2} was built for another schema than the database v1; what was live stays. Build and publish its database: pnpm db:publish --build --sha ${SHA_2}.`,
    )
    expect(vps.live()).toEqual(before)
    expect(vps.images()).toContain(`filmes-app:sha-${SHA_2}`)

    // Migration exists, but migrate-check fails or prints garbage.
    vps.setImageSchema(SHA_2, { target: 2, from: 1 })
    vps.breakWith('migration-check-fails')
    expect(() => vps.publish(SHA_2)).toThrow(
      /Could not check the schema of database v1/,
    )
    vps.heal('migration-check-fails')

    vps.breakWith('migration-check-garbage')
    expect(() => vps.publish(SHA_2)).toThrow(/Unexpected schema check answer/)
    vps.heal('migration-check-garbage')

    // Not enough free disk space for the copy + 1 GB margin.
    vps.freeBytes(1024 ** 3)
    expect(() => vps.publish(SHA_2)).toThrow(
      /migrating v1 needs \d+, with 1 GB left/,
    )
    vps.freeBytes(107374182400)

    // Migration command fails midway and leaves a .part file.
    vps.breakWith('migration-fails')
    expect(() => vps.publish(SHA_2)).toThrow(
      /Migration of v1 failed; what was live stays/,
    )
    vps.heal('migration-fails')

    // Migration succeeds, then nginx -t refuses: migrated copy is cleaned up.
    vps.breakWith('nginx-refuses')
    expect(() => vps.publish(SHA_2)).toThrow(/nginx -t refused/)
    vps.heal('nginx-refuses')

    expect(vps.live()).toEqual(before)
    expect(vps.liveDb()).toBe('v1')
    expect(vps.dbVersions()).toEqual(['v1.sqlite'])
    expect(vps.read(join(vps.dbDir, 'v1.sqlite'))).toBe('SQLite format 3\0v1')
  },
)

it.skipIf(NO_BASH)(
  'rollback to a pre-#1834 image falls back to db-previous, and fails closed if neither DB matches',
  () => {
    const legacyVps = setupLiveWithDb('v1', { target: 1, legacy: true })
    legacyVps.setImageSchema(SHA_2, { target: 2, from: 1 })
    legacyVps.publish(SHA_2)
    expect(legacyVps.live().app?.image).toBe(`filmes-app:sha-${SHA_2}`)

    legacyVps.rollback()
    expect(legacyVps.live().app?.image).toBe(`filmes-app:sha-${SHA_1}`)
    expect(legacyVps.liveDb()).toBe('v1')

    // When neither db-live nor db-previous matches the rollback image, refuse.
    const mismatchVps = setupLiveWithDb('v1')
    mismatchVps.setImageSchema(SHA_2, { target: 2, from: 1 })
    mismatchVps.publish(SHA_2)
    const v2b = aDatabase('v2b')
    mismatchVps.setDatabaseSchema('v2b.sqlite', 2)
    followThePlan({
      steps: databasePublishPlan({
        file: v2b,
        size: 'SQLite format 3\0v2b'.length,
        version: 'v2b',
        paths: mismatchVps.paths,
      }),
      vps: mismatchVps.vps,
      say: (line) => mismatchVps.log.push(line),
    })
    const before = mismatchVps.live()

    expect(() => mismatchVps.rollback()).toThrow(
      /Neither live database .* nor previous database .* matches sha-aaaaaaa's schema/,
    )
    expect(mismatchVps.live()).toEqual(before)
  },
)
