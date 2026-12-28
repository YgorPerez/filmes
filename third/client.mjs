// The app's place in the Windows test. It prints no sign-in.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
const [, , phase, site, cases, name] = process.argv
const A = `http://127.0.0.1:${site}`, G = `http://127.0.0.1:${cases}`, state = new URL(`${name}.json`, import.meta.url)
const call = async (a, t, b, method = 'POST') => { const r = await fetch(`${A}/api/tv/${a}`, { method, headers: { 'content-type': 'application/json', origin: `http://localhost:${site}`, ...(t && { authorization: `Bearer ${t}` }) }, ...(method === 'POST' && { body: JSON.stringify(b ?? {}) }) }); return { s: r.status, ...(await r.json().catch(() => ({}))) } }
const who = { household: 'casa-do-bruno', person: 'bruno' }, film = 'tt9000201'
const caso = (o) => fetch(`${G}/casos/${o}`).then((r) => r.text())
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const height = (r) => r.sourceDetails?.find((d) => d.fileId === r.fileId)?.resolution
const say = (r) => `${r.s} ${r.url ? `plays ${height(r)}p` : (r.advance?.reason ?? r.error)}`
const ok = (what, right, said) => { console.log(right ? 'OK  ' : 'BAD ', what, said ?? ''); if (!right) process.exitCode = 1 }
const ask = (t, more) => call('resolver', t, { ...who, attendees: ['bruno'], chooser: 'bruno', film, play: crypto.randomUUID(), from: 0, step: true, waits: true, pressed: true, details: true, sources: true, torrents: true, check: true, pickedQuality: false, failedFiles: [], blocked: [], links: [], audio: 'pt-BR', capabilities: { video: ['H.264'], audio: [] }, context: { client: 'app', device: 'phone' }, ...more })
/** The bytes of every file of the data of process `pid`. */
const dataOf = (pid) => {
  const folder = readdirSync(tmpdir()).filter((one) => one.startsWith(`e2e-run-${pid}-`)); if (folder.length !== 1) return {}
  const root = join(tmpdir(), folder[0])
  return Object.fromEntries(readdirSync(root, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => { const path = join(one.parentPath, one.name); return [relative(root, path), createHash('sha256').update(readFileSync(path)).digest('hex')] }))
}
if (phase === 'signin') {
  const { login } = await (await fetch(`${G}/casos`)).json()
  const signed = await call('entrar', undefined, login), t = signed.deviceToken
  ok('signs in', signed.s === 200 && Boolean(t))
  await call('termos-reproducao', t, { ...who, version: 1 })
  const page = await call('titulo', t, { ...who, film }); console.log('     minutes', page.header?.runtimeMinutes)
  writeFileSync(state, JSON.stringify({ t }))
} else if (phase === 'keep') {
  const { t } = JSON.parse(readFileSync(state, 'utf8')), pid = process.argv[6]
  const read = await call('posicao', t, { ...who, film })
  await call('posicao', t, { ...who, film, position: 5000, duration: 60_000, revisions: read.revisions, resolution: 480 })
  await call('perfis', t, undefined, 'GET'); await pause(3000)
  const data = dataOf(pid); ok('its data is read', Object.keys(data).length > 20, `${Object.keys(data).length} files`)
  writeFileSync(state, JSON.stringify({ t, data }))
} else if (phase === 'same') {
  const { t, data } = JSON.parse(readFileSync(state, 'utf8')), now = dataOf(process.argv[6])
  const differ = [...new Set([...Object.keys(data), ...Object.keys(now)])].filter((one) => data[one] !== now[one])
  ok('every file of its data is the same', differ.length === 0, differ.join(', '))
  ok('its sign-in still works', (await call('perfis', t, undefined, 'GET')).s === 200)
  ok('its place is still there', (await call('posicao', t, { ...who, film })).position === 5000)
} else {
  const kept = JSON.parse(readFileSync(state, 'utf8')), { t } = kept
  if (phase === 'stranger') ok('the sign-in of the old server is refused', (await call('perfis', t, undefined, 'GET')).s === 401)
  if (phase === 'a4') {
    // One play, as the app: the server counts the times of each play apart.
    const play = crypto.randomUUID()
    const first = await ask(t, { play }); ok('waits for the Portuguese one', first.s === 202, say(first))
    await caso('parado'); const began = Date.now(); let r
    const look = { play, pressed: first.advance.fileId }
    do { await pause(10_000); r = await ask(t, look) } while (r.s === 202 && r.advance?.remaining === 0 && Date.now() - began < 280_000)
    if (!r.url && r.advance?.fileId) r = await ask(t, { play, failedFiles: [r.advance.fileId], from: r.advance.next })
    const after = (Date.now() - began) / 1000
    ok('English plays by itself, after some 3 minutes', height(r) === 480 && after > 170 && after < 230, `${say(r)} after ${Math.round((Date.now() - began) / 1000)} s`)
    const read = await call('posicao', t, { ...who, film })
    ok('leaves at 0:10', (await call('posicao', t, { ...who, film, position: 10_000, duration: 60_000, revisions: read.revisions, resolution: 480 })).s === 200)
    writeFileSync(state, JSON.stringify({ t, file: r.fileId }))
  }
  if (phase === 'again') {
    const back = await ask(t, { resolution: 480, preferredFile: kept.file })
    ok('"Começar do início" with the height 480 waits', back.s === 202 && back.advance?.reason === 'preparing', say(back))
  }
  if (phase === 'ready') {
    await caso('preparado'); await pause(2000)
    const there = await ask(t, { resolution: 480, preferredFile: kept.file })
    ok('the Portuguese 1080p plays', height(there) === 1080, say(there))
    const clip = await fetch(there.url.replace('5181', cases)); ok('its clip comes whole', (await clip.arrayBuffer()).byteLength === 1_236_615)
  }
}
