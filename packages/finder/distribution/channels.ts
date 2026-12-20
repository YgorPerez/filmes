import { execFileSync } from 'node:child_process'
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
  verify,
} from 'node:crypto'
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
import { join } from 'node:path'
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
function signBundle(folder: string, code: number, channel: string) {
  const key = process.env.FINDER_OTA_KEY
  if (!key) return undefined
  const asset = (name: string) =>
    execFileSync(
      'unzip',
      ['-p', join(folder, 'Finder.apk'), 'assets/' + name],
      {
        maxBuffer: 16 * 1024 * 1024,
      },
    )
  const runtime = asset('runtime.txt').toString()
  assert.match(runtime, /^[a-f0-9]{64}$/)
  const bundle = asset('index.android.bundle')
  assert(bundle.length)
  const sha256 = createHash('sha256').update(bundle).digest('hex')
  const message = Buffer.from(
    `finder-v1:${channel}:${code}:${runtime}:${sha256}`,
  )
  const privateKey = createPrivateKey(readFileSync(key))
  assert.equal(privateKey.asymmetricKeyType, 'rsa')
  assert((privateKey.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048)
  const signature = sign('sha256', message, privateKey)
  const publicKey = createPublicKey({
    key: Buffer.from(asset('ota.pub').toString(), 'base64'),
    type: 'spki',
    format: 'der',
  })
  assert(verify('sha256', message, publicKey, signature))
  const path = join(folder, 'index.android.bundle')
  if (channel === 'teste') writeFileSync(path, bundle)
  else assert.equal(digest(path), sha256)
  return { runtime, sha256, signature: signature.toString('base64') }
}
function point(channel: string, code: number) {
  const link = join(root, channel)
  symlinkSync(String(code), link + '.next')
  renameSync(link + '.next', link)
}
type Release = {
  notes?: string
  teste?: ReturnType<typeof signBundle>
  estavel?: ReturnType<typeof signBundle>
  code: number
  name: string
  sha256: string
  sourceSha256: string
}
function digest(file: string) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}
function history(channel: string): Release[] {
  const file = join(root, channel, 'versions.json')
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
}
function stage() {
  const folder = join(lock, 'release')
  mkdirSync(folder)
  const apk = join(folder, 'Finder.apk')
  const archive = join(folder, 'source.tar.gz')
  copyFileSync(candidate, apk)
  copyFileSync(source, archive)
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
    !entries.some((path) =>
      /(^|\/)(\.env(\..*)?|local\.properties|[^/]+\.(jks|keystore|p12|pem|key))$/i.test(
        path,
      ),
    ),
    'Review private files in source archive',
  )
  releases.unshift({
    notes: process.env.FINDER_RELEASE_NOTES?.trim(),
    teste: signBundle(folder, next.code, 'teste'),
    code: next.code,
    name: next.name,
    sha256: digest(apk),
    sourceSha256: digest(archive),
  })
  writeFileSync(join(folder, 'versions.json'), JSON.stringify(releases))
  const items = releases.map(
    ({ code, name, sha256 }) => `<li><strong>${name} · ${code}</strong>
    <p><a href="/android/${code}/Finder.apk">Baixar APK</a> · <a href="/android/${code}/source.tar.gz">Código-fonte (GPLv3)</a></p>
    <small>SHA-256 · ${sha256}</small></li>`,
  )
  writeFileSync(
    join(folder, 'index.html'),
    `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Finder para Android</title>
<style>body{margin:3rem auto;max-width:40rem;padding:0 1rem;background:#170f15;color:white;font:18px/1.5 system-ui}a{color:#ffcb6b}ol{padding:0;list-style:none}li{margin:1rem 0;background:#2c1f28;padding:1rem;border-radius:12px}small{overflow-wrap:anywhere;color:#dbcdd5}</style>
<h1>Finder para Android</h1><p>Celular, Android TV e Fire TV · ARM 32 e 64 bits</p>
<h2>Histórico de versões</h2><p>Inclui versões de teste. Para instalar a versão estável, use o <a href="/android/estavel/Finder.apk">APK estável</a>.</p><ol>${items.join('')}</ol></html>`,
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
  if (release.teste) {
    const folder = join(root, candidate)
    release.estavel = signBundle(folder, release.code, 'estavel')
    assert(release.estavel)
    const nextHistory = join(lock, 'versions.json')
    writeFileSync(nextHistory, JSON.stringify(releases))
    renameSync(nextHistory, join(folder, 'versions.json'))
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
