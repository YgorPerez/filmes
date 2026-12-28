// The data of a fixture server of the devices (made-up people and films only), carried
// over to the next one, so that an app stays signed in with what it kept.
//   node keep-data.mjs copy <folder `live` of a server> <new folder>    and checks the copy
//   node keep-data.mjs compare <copy> <another copy>
// And in the folder `frontend` of a bundle, in the place of `--import ./e2e/device-cases.ts`:
//   KEEP_DATA=<a copy>  node --import ./keep-data.mjs .output/server/index.mjs
// The folder it reads is never changed.
import { createHash } from 'node:crypto'
import { subscribe } from 'node:diagnostics_channel'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { isMainThread } from 'node:worker_threads'

const CASA = join('engine', 'data', 'households', 'casa-do-bruno.md')
const USERS = join('engine', 'filmes-users.sqlite')
const isData = (folder) => fs.existsSync(join(folder, CASA)) && fs.existsSync(join(folder, USERS))
const hashOf = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16)
const stop = (why) => {
  console.error(`PARE: ${why}`)
  process.exit(1)
}

/** Every file, without the two that SQLite keeps beside an open database, and without the
 * half-written one that takes a file's name once it is whole. */
const filesOf = (folder) =>
  fs
    .readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((one) => one.isFile() && !/(-(wal|shm)|\.tmp)$/.test(one.name))
    .map((one) => relative(folder, join(one.parentPath, one.name)))
    .sort()

/** What a database says, table by table. */
function tablesOf(path) {
  using db = new DatabaseSync(path, { readOnly: true })
  const names = db
    .prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%' ORDER BY name")
    .all()
  return new Map(
    names.map(({ name }) => {
      const rows = db.prepare(`SELECT * FROM "${name}"`).all().map((row) => JSON.stringify(row, (_, v) => (v instanceof Uint8Array ? hashOf(v) : v)))
      return [name, hashOf(rows.sort().join('\n'))]
    }),
  )
}

/** How many entries `key` has in the head of a document. */
function entriesOf(text, key) {
  const lines = text.split(/\r?\n/)
  const first = lines.findIndex((line) => line.startsWith(`${key}:`))
  if (first < 0) return 0
  const after = lines.slice(first + 1)
  const end = after.findIndex((line) => !/^(\s|- )/.test(line))
  const listed = after.slice(0, end < 0 ? after.length : end).filter((line) => /^\s*- /.test(line)).length
  return listed || (lines[first].match(/\{/g) ?? []).length
}

/** How much of what an app needs is there: numbers only, never a name or a value. */
function countsOf(folder) {
  const people = join(folder, 'engine', 'data', 'people')
  const casa = fs.readFileSync(join(folder, CASA), 'utf8')
  return {
    logins: /^household_login:/m.test(casa) ? 1 : 0,
    // Each device of the Casa has the day it signed in.
    devices: (casa.match(/\bpaired_on:/g) ?? []).length,
    places: fs
      .readdirSync(people)
      .filter((name) => name.endsWith('.md'))
      .reduce((sum, name) => sum + entriesOf(fs.readFileSync(join(people, name), 'utf8'), 'playback_positions'), 0),
  }
}

/** SQLite's own backup of a database in use, read only at its source, with what is only
 * in its -wal yet. It is whole once each table says the same in both. */
async function backUp(source, target) {
  for (let attempt = 1; ; attempt++) {
    fs.rmSync(target, { force: true })
    {
      using db = new DatabaseSync(source, { readOnly: true })
      await backup(db, target)
    }
    {
      using copied = new DatabaseSync(target)
      const { integrity_check: said } = copied.prepare('PRAGMA integrity_check').get()
      if (said !== 'ok') stop(`um banco da cópia não está íntegro: ${basename(source)}`)
    }
    const [one, other] = [tablesOf(source), tablesOf(target)]
    if (one.size === other.size && [...one].every(([name, rows]) => other.get(name) === rows)) return
    if (attempt === 10) stop(`o servidor muda ${basename(source)} sem parar: saia do filme no aparelho e repita`)
  }
}

async function copy(from, whole) {
  if (!isData(from)) stop('a origem não é a pasta de dados de um servidor de teste')
  if (fs.existsSync(whole)) stop(`a pasta ${basename(whole)} já existe: a cópia nunca escreve por cima`)
  // It takes its name once it is whole, so a copy that failed is never used.
  const to = `${whole}-incompleta`
  fs.rmSync(to, { recursive: true, force: true })
  const files = filesOf(from)
  const databases = files.filter((file) => file.endsWith('.sqlite'))
  for (const file of files) {
    const [source, target] = [join(from, file), join(to, file)]
    fs.mkdirSync(dirname(target), { recursive: true })
    if (databases.includes(file)) {
      await backUp(source, target)
      continue
    }
    // A file the server writes meanwhile is read again until two readings agree.
    let text = fs.readFileSync(source)
    for (let again; !(again = fs.readFileSync(source)).equals(text); text = again);
    fs.writeFileSync(target, text)
  }
  if (!isData(to)) stop('a cópia está incompleta')
  if (!fs.readFileSync(join(from, CASA)).equals(fs.readFileSync(join(to, CASA)))) stop('o login ou os aparelhos mudaram durante a cópia: repita')
  const [there, here] = [countsOf(from), countsOf(to)]
  if (JSON.stringify(there) !== JSON.stringify(here)) stop('a cópia não tem os mesmos aparelhos e lugares guardados: repita')
  if (!here.logins || !here.devices) stop('nenhum aparelho entrou nesta conta: não há o que levar')
  fs.renameSync(to, whole)
  console.log(
    `A cópia está inteira: ${files.length} arquivos, ${databases.length} bancos íntegros e iguais, ` +
      `${here.logins} login, ${here.devices} aparelhos, ${here.places} lugares guardados, como na origem`,
  )
}

function compare(a, b) {
  const [one, other] = [new Set(filesOf(a)), new Set(filesOf(b))]
  const differ = [...new Set([...one, ...other])].flatMap((file) => {
    if (!one.has(file) || !other.has(file)) return [`${file} só está em uma`]
    if (!file.endsWith('.sqlite'))
      return fs.readFileSync(join(a, file)).equals(fs.readFileSync(join(b, file))) ? [] : [file]
    const [before, after] = [tablesOf(join(a, file)), tablesOf(join(b, file))]
    return [...new Set([...before.keys(), ...after.keys()])]
      .filter((name) => before.get(name) !== after.get(name))
      .map((name) => `${file}, tabela ${name}`)
  })
  console.log(differ.length ? `As duas diferem em:\n  ${differ.join('\n  ')}` : 'As duas cópias são iguais')
}

/** Each play the app asks for, in the log, with the height it still remembers. Reads only. */
function tellPlays() {
  subscribe('http.server.request.start', ({ request }) => {
    if (request.method !== 'POST' || !request.url.startsWith('/api/tv/resolver')) return
    const [push, parts] = [request.push, []]
    request.push = function (chunk, ...rest) {
      if (chunk) parts.push(Buffer.from(chunk))
      else
        try {
          const ask = JSON.parse(Buffer.concat(parts).toString('utf8'))
          console.log(
            `fixture: play asked: ${ask.film}, remembered height ${ask.resolution ?? 'none'}, ` +
              `kept file ${ask.preferredFile ? 'yes' : 'no'}, device ${ask.context?.device ?? '-'}`,
          )
        } catch {
          console.log('fixture: play asked: the request could not be read')
        }
      return push.call(this, chunk, ...rest)
    }
  })
}

async function serve() {
  const from = process.env.KEEP_DATA ?? ''
  const where = "WHERE household = 'casa-do-bruno'"
  let to, password
  if (isMainThread) {
    if (!from || !isData(from)) stop('KEEP_DATA não é a pasta de dados de um servidor de teste')
    const make = fs.mkdtempSync
    fs.mkdtempSync = (prefix, ...rest) => {
      const folder = make(prefix, ...rest)
      if (/e2e-run-\d+-$/.test(String(prefix))) {
        // Where there is a copy already, the server makes none of the clean fixture.
        to = join(folder, 'live')
        fs.cpSync(from, to, { recursive: true })
        using db = new DatabaseSync(join(to, USERS))
        password = db.prepare(`SELECT * FROM household_passwords ${where}`).get()
      }
      return folder
    }
    syncBuiltinESMExports()
    tellPlays()
  }
  await import(pathToFileURL(resolve('e2e/device-cases.ts')).href)
  if (!isMainThread) return
  // It set the login of the Casa anew, which ends every device's: the earlier login, its
  // password and its devices come back.
  fs.copyFileSync(join(from, CASA), join(to, CASA))
  using db = new DatabaseSync(join(to, USERS))
  const columns = Object.keys(password).map((one) => `${one} = ?`)
  db.prepare(`UPDATE household_passwords SET ${columns.join(', ')} ${where}`).run(...Object.values(password))
  console.log('fixture: goes on with the data of an earlier server, and with ITS password')
}

if (basename(process.argv[1] ?? '') !== 'keep-data.mjs') await serve()
else {
  const [, , what, a, b] = process.argv
  if (what === 'copy' && b) await copy(resolve(a), resolve(b))
  else if (what === 'compare' && b) compare(resolve(a), resolve(b))
  else stop('use: copy <pasta live> <pasta nova>, ou compare <cópia> <cópia>')
}
