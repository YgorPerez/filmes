// After the file of film K stops answering: which file does the server give
// next, and does it get a time of its own? As measure-check.ts, with no device.
import { readFileSync } from 'node:fs'
import { fileReferences } from '../../packages/finder/file-lines.ts'
import { shownAt } from '../../packages/finder/subtitle-fit.ts'
import { fileHash } from '../../packages/finder/subtitles.ts'

const SITE = process.env.MEASURE_SITE!
const FILES = process.env.MEASURE_FILES!
const post = async (action: string, body: object, token?: string) => {
  const reply = await fetch(`${SITE}/api/tv/${action}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-finder-device': 'android-tv',
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
  })
  return JSON.parse(await reply.text())
}
const here = (url: string) => url.replace(/^http:\/\/localhost:\d+/, FILES)
const state = await (await fetch(`${FILES}/medir`)).json()
const less =
  JSON.parse(readFileSync(`${process.env.MEASURE_MEDIA}/truth.json`, 'utf8'))
    .second.K * 1000
const { deviceToken: token } = await post('entrar', state.login)
await fetch(`${FILES}/medir/nova?caso=K`)
const film = state.cases.find((c: { name: string }) => c.name === 'K').film
const who = { household: 'casa-do-bruno', film, attendees: ['bruno'] }
const one = await post('resolver', { ...who, next: 0 }, token)
console.log('first', new URL(one.url).pathname)
const { sourceDetails } = await post(
  'resolver',
  { ...who, next: 0, list: true, sources: true },
  token,
)
await fetch(`${FILES}/medir/cair?caso=K`)
console.log('its file now answers', (await fetch(here(one.url))).status)
const two = await post(
  'resolver',
  { ...who, next: 0, failedFiles: [sourceDetails[0].fileId] },
  token,
)
console.log('then', two.url ? new URL(two.url).pathname : two)
const { hash, size } = (await fileHash(here(two.url), fetch))!
const { subtitles } = await post(
  'legendas',
  { ...who, hash, size, language: 'pt-BR' },
  token,
)
const [mine] = subtitles
const vtt = await (await fetch(SITE + (mine.raw ?? mine.url))).text()
const at = (v: string) =>
  v.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) * 1000
const lines = [...vtt.matchAll(/([\d:.]+) --> [\d:.]+[^\n]*\nL\d+ T([\d.]+)/g)]
  .map(([, from, right]) => ({ from: at(from!), right: Number(right) * 1000 }))
  .filter((l) => l.right > less)
const read = async (from: number, to: number) =>
  new Uint8Array(
    await (
      await fetch(here(two.url), {
        headers: { range: `bytes=${from}-${to - 1}` },
      })
    ).arrayBuffer(),
  )
const [reference] = (await fileReferences(read)).references
const { alignment, answer } = await post(
  'legendas',
  {
    ...who,
    hash,
    size,
    language: 'pt-BR',
    alignment: {
      subtitle: mine.url.split('/').pop().replace('.vtt', ''),
      reference: { starts: reference!.starts, whole: reference!.whole },
    },
  },
  token,
)
const right = lines.filter(
  (l) => Math.abs((shownAt(alignment, l.from) ?? 1e9) - (l.right - less)) < 500,
)
console.log(
  answer,
  JSON.stringify(alignment),
  `${right.length} of ${lines.length} lines within 0.5 s in the second file`,
)
await fetch(`${FILES}/medir/nova?caso=K`)
