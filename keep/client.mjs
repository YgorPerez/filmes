import { readFileSync, writeFileSync } from 'node:fs'
const [, , phase, sitePort = '15182', casesPort = '15181', name = 'state'] = process.argv
const G = 'http://127.0.0.1:' + casesPort, A = 'http://127.0.0.1:' + sitePort, state = new URL(name + '.json', import.meta.url)
const call = async (a, t, b, method = 'POST') => { const r = await fetch(A + '/api/tv/' + a, { method, headers: { 'content-type': 'application/json', origin: 'http://localhost:' + sitePort, ...(t && { authorization: 'Bearer ' + t }) }, ...(method === 'POST' && { body: JSON.stringify(b ?? {}) }) }); const x = await r.text(); let j; try { j = JSON.parse(x) } catch { j = { text: x.slice(0, 100) } } return { s: r.status, ...j } }
const who = { household: 'casa-do-bruno', person: 'bruno' }, film = 'tt9000201'
const profileOf = (x) => { if (!x || typeof x !== 'object') return; if ([x.slug, x.id, x.person].includes('bruno') && x.playbackProfile) return x.playbackProfile; for (const y of Object.values(x)) { const f = profileOf(y); if (f) return f } }
if (phase === 'writes') {
  // The app saves its place while the copy is made.
  const { t } = JSON.parse(readFileSync(state, 'utf8')); let n = 0
  for (const end = Date.now() + 15_000; Date.now() < end; n++) { const read = await call('posicao', t, { ...who, film: 'tt9000302' }); await call('posicao', t, { ...who, film: 'tt9000302', position: 6000 + n, duration: 60000, revisions: read.revisions }) }
  console.log('writes meanwhile', n); process.exit(0)
}
const { login } = await (await fetch(G + '/casos')).json()
const play = (t, more) => call('resolver', t, { ...who, attendees: ['bruno'], chooser: 'bruno', film, play: crypto.randomUUID(), from: 0, step: true, waits: true, pressed: true, details: true, sources: true, torrents: true, check: true, pickedQuality: false, failedFiles: [], blocked: [], links: [], capabilities: { video: ['H.264'], audio: [] }, context: { client: 'app', device: 'phone' }, ...more })
let t
if (phase === 'old') {
  const signed = await call('entrar', undefined, login); t = signed.deviceToken
  console.log('signed in', signed.s, Boolean(t))
  console.log('terms', (await call('termos-reproducao', t, { ...who, version: 1 })).s)
  const read = await call('posicao', t, { ...who, film }); console.log('place before', JSON.stringify(read).slice(0, 200))
  const saved = await call('posicao', t, { ...who, film, position: 5000, duration: 60000, revisions: read.revisions, resolution: 480 })
  console.log('saved at 480p', JSON.stringify(saved).slice(0, 200))
  writeFileSync(state, JSON.stringify({ t, login }))
} else {
  const kept = JSON.parse(readFileSync(state, 'utf8')); t = kept.t
  console.log('same password as before:', login.password === kept.login.password)
}
const people = await call('perfis', t, undefined, 'GET'); console.log('profiles with the sign-in of before', people.s, 'audio', String(profileOf(people)?.audioLanguages))
const place = await call('posicao', t, { ...who, film }); console.log('place', JSON.stringify(place).slice(0, 260))
const page = await call('titulo', t, { ...who, film }); console.log('title', page.s, 'minutes', page.header?.runtimeMinutes, 'progress', JSON.stringify(page.you?.progress ?? page.playback ?? null)?.slice(0, 200))
const shelf = JSON.stringify((await call('prateleiras', t, { ...who, attendees: ['bruno'] })).unfinished ?? null); console.log('Continuar', shelf.slice(0, 60), shelf.match(/"(position|resolution|playback)"[^,}]*/g)?.join(' '))
const last = (await play(t, {})).sourceDetails?.find((d) => d.resolution === 480)?.fileId
console.log('the 480p is listed', Boolean(last))
const audio = profileOf(people)?.audioLanguages?.[0]
for (const [name, more] of [['no height', {}], ['height 480', { resolution: 480 }], ['height 480 and its file', { resolution: 480, preferredFile: last }]]) { const r = await play(t, { audio, ...more }); console.log('play,', name, r.s, r.url ?? r.error ?? JSON.stringify({ reason: r.advance?.reason }), 'opened', r.sourceDetails?.find((d) => d.fileId === r.fileId)?.resolution, r.details?.duration) }
if (phase !== 'old') console.log('sign in again', (await call('entrar', undefined, login)).s, 'with the new password;', (await call('entrar', undefined, JSON.parse(readFileSync(state)).login)).s, 'with the old one')
