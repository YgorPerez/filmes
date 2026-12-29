// Asks the measuring server (`measure-films.ts`) what the app asks, with no
// device: does each file have the right answer known, and does the server find
// it? node e2e/measure-check.ts [cases] ; ports by MEASURE_SITE, MEASURE_FILES.
import { readFileSync } from 'node:fs'
import { fileReferences } from '../../packages/finder/file-lines.ts'
import {
  shownAt,
  type SubtitleFit,
} from '../../packages/finder/subtitle-fit.ts'
import { fileHash } from '../../packages/finder/subtitles.ts'

const SITE = process.env.MEASURE_SITE ?? 'http://127.0.0.1:25182'
const FILES = process.env.MEASURE_FILES ?? 'http://127.0.0.1:25181'
const truth = JSON.parse(
  readFileSync(`${process.env.MEASURE_MEDIA}/truth.json`, 'utf8'),
)
type State = { login: object; cases: { name: string; film: string }[] }
const state = (await (await fetch(`${FILES}/medir`)).json()) as State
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
  const text = await reply.text()
  if (!reply.ok)
    throw new Error(`${action} ${reply.status} ${text.slice(0, 200)}`)
  return JSON.parse(text)
}
const here = (url: string) => url.replace(/^http:\/\/localhost:\d+/, FILES)
const { deviceToken: token } = await post('entrar', state.login)
/** Each line of the served VTT: when it starts there, and when it should. */
async function linesOf(url: string) {
  const text = await (await fetch(SITE + url)).text()
  const at = (s: string) =>
    s.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) * 1000
  return [
    ...text.matchAll(/([\d:.]+) --> [\d:.]+[^\n]*\n(L\d+ T([\d.]+)|X\d+)/g),
  ].map(([, from, , right]) => ({
    from: at(from!),
    right: right ? Number(right) * 1000 : null,
  }))
}
const wanted = process.argv[2]?.split(',') ?? state.cases.map((c) => c.name)
for (const { name, film } of state.cases.filter((c) =>
  wanted.includes(c.name),
)) {
  await fetch(`${FILES}/medir/nova?caso=${name}`)
  const who = { household: 'casa-do-bruno', film, attendees: ['bruno'] }
  const played = await post('resolver', { ...who, next: 0 }, token)
  const { hash, size } = (await fileHash(here(played.url), fetch))!
  const file = {
    hash,
    size,
    language: 'pt-BR',
    release: 'Film.2024.1080p.AMZN.WEB-DL.DDP5.1.H.264-GRP',
  }
  const { subtitles } = await post('legendas', { ...who, ...file }, token)
  const [mine] = subtitles
  const say = (
    label: string,
    lines: { from: number; right: number | null }[],
    fit: SubtitleFit = { ratio: 1, offset: 0 },
  ) => {
    const errors = lines
      .filter((l) => l.right !== null)
      .map((l) => {
        const at = shownAt(fit, l.from)
        return at === null ? Infinity : Math.abs(at - l.right!)
      })
    const extra = lines.filter(
      (l) => l.right === null && shownAt(fit, l.from) !== null,
    ).length
    const sorted = [...errors].sort((a, b) => a - b)
    console.log(
      `${name} ${label}: ${((100 * errors.filter((e) => e < 500).length) / errors.length).toFixed(1)}% of ${errors.length} lines within 0.5 s, median ${Math.round(sorted[sorted.length >> 1]!)} ms, 95th ${Math.round(sorted[Math.floor(sorted.length * 0.95)]!)} ms, lines of the missing scene shown ${extra}`,
    )
  }
  const lines = await linesOf(mine.url)
  console.log(
    `${name} ${played.url.split('/').pop()} match ${mine.match} synced ${mine.synced ?? '-'} raw ${mine.raw ? 'yes' : '-'} kept ${mine.kept ?? '-'} length ${truth.minutes} min`,
  )
  say('as it comes', lines)
  const read = async (from: number, to: number) =>
    new Uint8Array(
      await (
        await fetch(here(played.url), {
          headers: { range: `bytes=${from}-${to - 1}` },
        })
      ).arrayBuffer(),
    )
  const found = await fileReferences(read)
  const [reference] = found.references
  if (!reference) {
    console.log(`${name} no reference in the file: ${found.why}`)
    continue
  }
  const from = performance.now()
  const answer = await post(
    'legendas',
    {
      ...who,
      ...file,
      alignment: {
        subtitle: mine.url.split('/').pop().replace('.vtt', ''),
        reference: { starts: reference.starts, whole: reference.whole },
      },
    },
    token,
  )
  const { alignment, ...rest } = answer
  console.log(
    `${name} by ${reference.kind}, ${reference.starts.length} starts, ${Math.round(performance.now() - from)} ms:`,
    JSON.stringify(rest),
    JSON.stringify(alignment),
  )
  if (alignment) say('fitted', lines, alignment)
  const again = (await post('legendas', { ...who, ...file }, token))
    .subtitles[0]
  console.log(
    `${name} second opening: synced ${again.synced ?? '-'} kept ${again.kept ?? '-'}`,
  )
  say('second opening', await linesOf(again.url))
}
