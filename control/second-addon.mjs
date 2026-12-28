// A1 with a second addon that is slow, fails or says nothing: her language is waited for all the
// same, and English does not start. The server is started anew for each, with FINDER_FIXTURE_ADDONS=2.
//   node second-addon.mjs <addon-rapido|addon-lento|addon-falha|addon-mudo> [site port] [cases port]
const [, , how, site = '5182', cases = '5181'] = process.argv
const A = `http://127.0.0.1:${site}`, G = `http://127.0.0.1:${cases}`, film = 'tt9000201', who = { household: 'casa-do-bruno', person: 'bruno' }
const call = async (a, t, b) => { const r = await fetch(`${A}/api/tv/${a}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: `http://localhost:${site}`, ...(t && { authorization: `Bearer ${t}` }) }, body: JSON.stringify(b) }); return { s: r.status, ...(await r.json().catch(() => ({}))) } }
const told = await (await fetch(`${G}/casos/${how}`)).json()
let bad = 0
const check = (what, right, more = '') => { console.log(right ? 'ok  ' : 'FAIL', `${how}: ${what}`, more); if (!right) bad = 1 }
const t = (await call('entrar', undefined, told.login)).deviceToken
await call('termos-reproducao', t, { ...who, version: 1 })
const heightOf = (r, id) => r.sourceDetails?.find((d) => d.fileId === id)?.resolution
const play = crypto.randomUUID(), began = Date.now(), failedFiles = []
let from = 0, links = [], preparing = false, last, waits = false
const ask = (more) => call('resolver', t, { ...who, attendees: ['bruno'], chooser: 'bruno', film, play, from, links, failedFiles, blocked: [], step: true, waits: true, pressed: true, details: true, sources: true, torrents: true, check: true, pickedQuality: false, audio: 'pt-BR', capabilities: { video: ['H.264'], audio: [] }, context: { client: 'app', device: 'phone' }, ...more })
const tell = () => console.log(`  ${((Date.now() - began) / 1000).toFixed(1)} s  ${last.s} ${last.url ? `plays ${heightOf(last, last.fileId)}p` : `${last.advance?.reason ?? last.error}, ${last.advance?.remaining} left`}`)
// As the players: they wait only once nothing is left to come, and else go on to the next file.
for (let i = 0; i < 12; i++) {
  last = await ask(preparing && failedFiles.length === 1 && { preparingOnly: true })
  tell()
  const { advance } = last
  if (last.url || !advance?.fileId) break
  if (advance.reason === 'preparing' && advance.remaining === 0) { waits = true; break }
  failedFiles.push(advance.fileId); preparing ||= advance.reason === 'preparing'
  from = advance.next ?? from; links = advance.links ?? links
  if (!advance.remaining) break
}
check('the server has the second addon', told.second !== undefined)
check('the Portuguese 1080p is waited for', waits && heightOf(last, last.advance.fileId) === 1080)
// Then a look every 10 s, for the same file.
const waited = last.advance?.fileId
for (let look = 0; waits && look < 3; look++) {
  await new Promise((done) => setTimeout(done, 10_000))
  last = await ask({ pressed: waited })
  tell()
  waits = !last.url && last.advance?.reason === 'preparing' && last.advance.fileId === waited && last.advance.remaining === 0
}
check('and goes on being waited for, look after look', waits)
check('English does not start', !last.url, last.url ? `${heightOf(last, last.fileId)}p after ${((Date.now() - began) / 1000).toFixed(1)} s` : '')
process.exit(bad)
