// Starts the fixture server of the devices on the data that an earlier one left, so that
// an app stays signed in with what it kept. In the folder `frontend` of the new bundle:
//   KEEP_DATA=<the folder `live` of the earlier server, which is stopped>
//   node --import <this file> .output/server/index.mjs
// It takes the place of `--import ./e2e/device-cases.ts`, which it starts itself. The
// earlier folder is only read. Test data only: made-up people and films.
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { isMainThread } from 'node:worker_threads'

const CASA = 'data/households/casa-do-bruno.md'
const from = join(process.env.KEEP_DATA ?? '', 'engine')
const WHERE = "WHERE household = 'casa-do-bruno'"
let to, password
if (isMainThread) {
  if (!process.env.KEEP_DATA || !fs.existsSync(join(from, CASA))) {
    console.error(`KEEP_DATA is not the data of a fixture server: ${process.env.KEEP_DATA}`)
    process.exit(1)
  }
  const make = fs.mkdtempSync
  fs.mkdtempSync = (prefix, ...rest) => {
    const folder = make(prefix, ...rest)
    if (/e2e-run-\d+-$/.test(String(prefix))) {
      // Where there is a copy already, the server makes none of the clean fixture.
      fs.cpSync(process.env.KEEP_DATA, join(folder, 'live'), { recursive: true })
      to = join(folder, 'live', 'engine')
      using db = new DatabaseSync(join(to, 'filmes-users.sqlite'))
      password = db.prepare(`SELECT * FROM household_passwords ${WHERE}`).get()
    }
    return folder
  }
  syncBuiltinESMExports()
}
await import(pathToFileURL(resolve('e2e/device-cases.ts')).href)
if (isMainThread) {
  // It set the login of the Casa anew, which ends every device's: the earlier login, its
  // password and its devices come back.
  fs.copyFileSync(join(from, CASA), join(to, CASA))
  using db = new DatabaseSync(join(to, 'filmes-users.sqlite'))
  const columns = Object.keys(password).map((one) => `${one} = ?`)
  db.prepare(`UPDATE household_passwords SET ${columns.join(', ')} ${WHERE}`).run(
    ...Object.values(password),
  )
  console.log('fixture: goes on with the data of an earlier server, and with ITS password')
}
