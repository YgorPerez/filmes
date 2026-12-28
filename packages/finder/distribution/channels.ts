import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  existsSync,
  writeFileSync,
  readlinkSync,
  rmSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { strict as assert } from 'node:assert'

const [operation, root, previous, candidate, source] = process.argv.slice(2)
function inspect(file: string) {
  const tools = join(process.env.ANDROID_HOME!, 'build-tools/36.0.0')
  const certs = execFileSync(
    join(tools, 'apksigner'),
    ['verify', '--print-certs', file],
    { encoding: 'utf8' },
  )
  const certificates = [
    ...certs.matchAll(
      /^Signer #\d+ certificate SHA-256 digest: ([a-f0-9]+)$/gm,
    ),
  ]
  assert.equal(certificates.length, 1)
  const data = execFileSync(join(tools, 'aapt'), ['dump', 'badging', file], {
    encoding: 'utf8',
  })
  const info =
    /^package: name='cloud\.temestudo\.finder' versionCode='(\d+)' versionName='([\w.+-]+)'/m.exec(
      data,
    )
  assert(info, 'Expected Finder release package')
  return {
    code: Number(info[1]),
    name: info[2],
    signer: certificates[0][1],
    native: data.match(/^native-code: (.+)$/m)?.[1],
  }
}
function point(channel: string, code: number) {
  const link = join(root, channel)
  symlinkSync(String(code), link + '.next')
  renameSync(link + '.next', link)
}
type Release = {
  notes?: string
  code: number
  name: string
  sha256: string
  profiles?: Record<string, string>
  sourceSha256: string
}
function digest(file: string) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}
function history(channel: string): Release[] {
  const file = join(root, channel, 'versions.json')
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
}
/** The certificate the app checks its updates with (#2757): public, and the
 * build needs it, so the source archive carries it. */
const CERTIFICATE = /^([^/]+\/)?packages\/finder\/certs\/updates\.pem$/

/** Whether `path` in the archive is that certificate, byte for byte: any other
 * file under its name could be a key. */
function isCertificate(archive: string, path: string) {
  return (
    CERTIFICATE.test(path) &&
    execFileSync('tar', ['xzOf', archive, '--', path]).equals(
      readFileSync(new URL('../certs/updates.pem', import.meta.url)),
    )
  )
}
function stage() {
  const folder = join(lock, 'release')
  mkdirSync(folder)
  const apk = join(folder, 'Finder.apk')
  const archive = join(folder, 'source.tar.gz')
  copyFileSync(candidate, apk)
  copyFileSync(source, archive)
  const profiles: Record<string, string> = {}
  for (const name of ['Finder-28.dm', 'Finder-31.dm']) {
    const profile = join(folder, name)
    copyFileSync(join(dirname(candidate), name), profile)
    profiles[name] = digest(profile)
  }
  const old = inspect(previous)
  const next = inspect(apk)
  assert.equal(next.signer, old.signer)
  const releases = history('teste')
  if (releases.length) {
    const current = inspect(join(root, 'teste', 'Finder.apk'))
    assert.equal(next.signer, current.signer)
  }
  assert(next.code > Math.max(old.code, releases[0]?.code ?? 0))
  assert.deepEqual(next.native?.split(' ').sort(), [
    "'arm64-v8a'",
    "'armeabi-v7a'",
  ])
  const entries = execFileSync('tar', ['tzf', archive], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).split('\n')
  for (const file of ['LICENSE', 'NOTICE'])
    assert(
      entries.some((path) => path.split('/').at(-1) === file),
      'Missing license or attribution',
    )
  assert(
    !entries.some(
      (path) =>
        /(^|\/)(\.env(\..*)?|local\.properties|[^/]+\.(jks|keystore|p12|pem|key))$/i.test(
          path,
        ) && !isCertificate(archive, path),
    ),
    'Review private files in source archive',
  )
  releases.unshift({
    notes: process.env.FINDER_RELEASE_NOTES?.trim(),
    code: next.code,
    name: next.name,
    sha256: digest(apk),
    profiles,
    sourceSha256: digest(archive),
  })
  writeFileSync(join(folder, 'versions.json'), JSON.stringify(releases))
  // The server deletes old releases (`finder-release.ts`), and never the one
  // whose page a channel shows: only that one has links.
  const links = `
    <p><a href="/android/${next.code}/Finder.apk">Baixar APK</a> · <a href="/android/${next.code}/source.tar.gz">Código-fonte (GPLv3)</a></p>`
  const items = releases.map(
    ({
      code,
      name,
      sha256,
    }) => `<li><strong>${name} · ${code}</strong>${code === next.code ? links : ''}
    <small>SHA-256 · ${sha256}</small></li>`,
  )
  writeFileSync(
    join(folder, 'index.html'),
    `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Finder para Android</title>
<style>body{margin:3rem auto;max-width:40rem;padding:0 1rem;background:#170f15;color:white;font:18px/1.5 system-ui}a{color:#ffcb6b}ol{padding:0;list-style:none}li{margin:1rem 0;background:#2c1f28;padding:1rem;border-radius:12px}small{overflow-wrap:anywhere;color:#dbcdd5}</style>
<h1>Finder para Android</h1><p>Celular, Android TV e Fire TV · ARM 32 e 64 bits</p>
<h2>Histórico de versões</h2><p>Inclui versões de teste. As anteriores ficam só como registro, sem download. Para instalar a versão estável, use o <a href="/android/estavel/Finder.apk">APK estável</a> (<a href="/android/estavel/source.tar.gz">código-fonte</a>).</p><ol>${items.join('')}</ol></html>`,
  )
  renameSync(folder, join(root, String(next.code)))
  point('teste', next.code)
}
function promote() {
  assert.equal(readlinkSync(join(root, 'teste')), candidate)
  const releases = history('teste')
  const [release] = releases
  assert.equal(String(release.code), candidate)
  assert(release.code > (history('estavel')[0]?.code ?? 0))
  const apk = join(root, candidate, 'Finder.apk')
  const prior = inspect(previous)
  const next = inspect(apk)
  assert.equal(next.signer, prior.signer)
  assert.equal(next.code, release.code)
  assert(next.code > prior.code)
  assert.equal(digest(apk), release.sha256)
  assert.equal(
    digest(join(root, candidate, 'source.tar.gz')),
    release.sourceSha256,
  )
  for (const name of ['Finder-28.dm', 'Finder-31.dm']) {
    const file = join(root, candidate, name)
    if (release.profiles === undefined) assert(!existsSync(file))
    else assert.equal(digest(file), release.profiles[name])
  }
  point('estavel', release.code)
}
mkdirSync(root, { recursive: true })
const lock = join(root, '.lock')
mkdirSync(lock)
try {
  if (operation === 'promote') promote()
  else {
    assert.equal(operation, 'test')
    stage()
  }
} finally {
  rmSync(lock, { recursive: true })
}
