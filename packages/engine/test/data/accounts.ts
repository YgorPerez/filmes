// The Contas the limits' tests sign up, and the fixture's `limits.toml`
// changed for one test (#527).

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readAccounts, writeAccounts } from '../../src/data/DataStore.ts'
import { signIn, type RunOptions } from '../../src/index.ts'
import type { Fixture } from '../fixture.ts'

export const AUTHOR = { name: 'Teste', email: 'teste@example.org' }

/** A new Conta and her own Pessoa, as the app passes them. */
export const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  return {
    account: result.account,
    person: result.login.person,
    as: { account: result.account, owner: result.login.person } as RunOptions,
  }
}

/** The fixture's `limits.toml` with these quotas. */
export const quotas = (
  fixture: Fixture,
  numbers: {
    people?: number
    open_sessions?: number
    imports_per_day?: number
  },
) => {
  const file = join(fixture.config, 'limits.toml')
  let text = readFileSync(file, 'utf8')
  for (const [key, value] of Object.entries(numbers))
    text = text.replace(new RegExp(`^${key} = \\d+`, 'm'), `${key} = ${value}`)
  writeFileSync(file, text)
}

/** Her Pessoa made an admin. */
export const makeAdmin = (fixture: Fixture, person: string) => {
  const path = `people/${person}.md`
  fixture.docs.write(
    path,
    fixture.docs.read(path).replace('---\n', '---\nadmin: true\n'),
  )
}

/** A new Conta whose Pessoa is an admin: how she runs. */
export const asAdmin = async (fixture: Fixture, sub = 'admin-sub') => {
  const { person, as } = await signUp(fixture, sub, 'Ana Admin')
  makeAdmin(fixture, person)
  return as
}

/** A row of users.sqlite set as no operation sets it (an acceptance of an
 * older version, a Conta of before a step), through the DataStore. */
export const setAccountRow = (
  fixture: Fixture,
  sql: string,
  ...params: (string | number | null)[]
) => fixture.ok(writeAccounts((db) => void db.prepare(sql).run(...params)))

/** A read of users.sqlite, through the DataStore. */
export const accountRow = (
  fixture: Fixture,
  sql: string,
  ...params: (string | number)[]
) => fixture.ok(readAccounts((db) => db.prepare(sql).get(...params)))
