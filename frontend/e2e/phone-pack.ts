// The data of a file's server, taken to another machine for a phone's timings
// (`scripts/phone-timing`, #4418): a copy of the fixture as the test left it,
// the logins in it, and the pictures of its titles, drawn beforehand.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type Page } from '@playwright/test'
import { serverOf } from './servers'
import { paint } from './shelf-posters'

/** The widths a phone asks for: a card's, a sheet's and the vote card's. */
const WIDTHS = { flows: [342, 500, 780], lists: [342, 500] }

export async function writePack(
  folder: string,
  name: keyof typeof WIDTHS,
  page: Page,
  accounts: object,
) {
  const { engine, authDatabase } = serverOf(test.info().file)
  const pictures = join(folder, 'pictures')
  mkdirSync(pictures, { recursive: true })
  using db = new DatabaseSync(join(engine, 'filmes.sqlite'), { readOnly: true })
  for (const { id } of db.prepare('SELECT id FROM filmes').all())
    for (const width of WIDTHS[name]) {
      const url = await page.evaluate(paint, { id: String(id), width })
      writeFileSync(
        join(pictures, `${String(id)}-${width}.jpg`),
        Buffer.from(url.split(',')[1]!, 'base64'),
      )
    }
  // At rest: the server wrote the last of it a while ago.
  await page.waitForTimeout(3000)
  const data = join(folder, 'data', name)
  mkdirSync(data, { recursive: true })
  cpSync(engine, join(data, 'engine'), { recursive: true })
  for (const end of ['', '-wal', '-shm'])
    if (existsSync(authDatabase + end))
      cpSync(authDatabase + end, join(data, `auth.sqlite${end}`))
  writeFileSync(
    join(folder, `accounts-${name}.json`),
    JSON.stringify(accounts, null, 1),
  )
}
