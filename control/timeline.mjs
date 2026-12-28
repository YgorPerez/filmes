// timeline.mjs <one|new>: A4 look by look. "one": the play keeps its name, as in the app; "new": each look has another.
const [, , mode] = process.argv
const A = 'http://127.0.0.1:5182', G = 'http://127.0.0.1:5181', film = 'tt9000201', who = { household: 'casa-do-bruno', person: 'bruno' }
const call = async (a, t, b) => { const r = await fetch(`${A}/api/tv/${a}`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:5182', ...(t && { authorization: `Bearer ${t}` }) }, body: JSON.stringify(b) }); return { s: r.status, ...(await r.json().catch(() => ({}))) } }
const caso = (o) => fetch(`${G}/casos/${o}`).then((r) => r.text()), pause = (ms) => new Promise((done) => setTimeout(done, ms))
const { login } = await (await fetch(`${G}/casos`)).json(), t = (await call('entrar', undefined, login)).deviceToken
await call('termos-reproducao', t, { ...who, version: 1 })
const name = crypto.randomUUID()
const ask = (more) => call('resolver', t, { ...who, attendees: ['bruno'], chooser: 'bruno', film, play: mode === 'one' ? name : crypto.randomUUID(), from: 0, step: true, waits: true, pressed: true, details: true, sources: true, torrents: true, check: true, pickedQuality: false, failedFiles: [], blocked: [], links: [], audio: 'pt-BR', capabilities: { video: ['H.264'], audio: [] }, context: { client: 'app', device: 'phone' }, ...more })
let zero = Date.now()
const at = () => `${((Date.now() - zero) / 1000).toFixed(1).padStart(6)} s`
const say = (what, r) => console.log(`LINE ${at()}  ${what}: ${r.s} ${r.url ? 'plays ' + r.sourceDetails?.find((d) => d.fileId === r.fileId)?.resolution + 'p' : `${r.advance?.reason ?? r.error} remaining=${r.advance?.remaining} unsure=${r.advance?.unsure ?? '-'} unknown=${r.advance?.unknown ?? '-'}`}`)
let r = await ask({}); const pressed = r.advance.fileId; say('first look, the download starts', r)
await pause(3000); await caso('parado'); zero = Date.now(); console.log('LINE      0 s  caso parado: speed 0, same percentage from here')
do { await pause(10_000); r = await ask({ pressed }); say('look', r) } while (r.s === 202 && r.advance?.remaining === 0 && Date.now() - zero < 330_000)
if (!r.url && r.advance) say('next file', await ask({ failedFiles: [r.advance.fileId], from: r.advance.next }))
