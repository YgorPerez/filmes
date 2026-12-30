// What the server answers when the app looks for another subtitle, as the
// speech of film J comes in: which of the two wins, and after how many parts.
// Needs what measure-speech.ts does. PARTS_AT: when each part came on a device.
import { readFileSync } from 'node:fs'
const SITE = process.env.MEASURE_SITE ?? 'http://127.0.0.1:25182'
const FILES = process.env.MEASURE_FILES ?? 'http://127.0.0.1:25181'
const NAME = process.argv[2] ?? 'J'
const truth = JSON.parse(
  readFileSync(`${process.env.MEASURE_MEDIA}/truth.json`, 'utf8'),
)
const PLACES = process.env.PLACES!.split(',').map(Number)
const PARTS_AT = (process.env.PARTS_AT ?? '73,112,146,169,190')
  .split(',')
  .map(Number)
/** As measure-speech.ts hears it. */
function heard(film: string, from: number, to: number) {
  const b = readFileSync(`${process.env.LEVELS}/${film}.levels`)
  const l = new Float32Array(
    b.buffer.slice(b.byteOffset, b.byteOffset + b.length),
  )
  const out: number[][] = []
  let floor = l[Math.floor(from / 20)]!
  let start = -1
  let last = 0
  for (let i = Math.floor(from / 20); i < Math.min(l.length, to / 20); i++) {
    const v = l[i]!
    floor = v < floor ? v : floor + 0.02
    if (v > floor + 9 && v > -50) {
      if (start < 0) start = i
      last = i
    } else if (start >= 0 && i - last >= 15) {
      if (last - start + 1 >= 10) out.push([start * 20, (last + 1) * 20])
      start = -1
    }
  }
  return out
}
const post = async (action: string, body: object, token?: string) =>
  (
    await fetch(`${SITE}/api/tv/${action}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-finder-device': 'android-tv',
        ...(token && { authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify(body),
    })
  ).json()
const state = await (await fetch(`${FILES}/medir`)).json()
const { deviceToken } = await post('entrar', state.login)
const { film } = state.cases.find((c: { name: string }) => c.name === NAME)
const who = {
  household: 'casa-do-bruno',
  film,
  attendees: ['bruno'],
  language: 'pt-BR',
}
const { subtitles } = await post('legendas', who, deviceToken)
const idOf = (url: string) => url.split('/').pop()!.replace('.vtt', '')
type Listed = { url: string; raw?: string; release?: string; match: string }
const listed = await Promise.all(
  (subtitles as Listed[]).map(async (s) => {
    const url = s.raw ?? s.url
    const text = await (await fetch(SITE + url)).text()
    return { id: idOf(url), first: /L\d+/.exec(text)?.[0], ...s }
  }),
)
for (const s of listed) console.log('listed', s.first, s.match, s.release)
const [shown, ...others] = listed
const span = truth.minutes * 60_000 - 60_000
for (const at of [123, 183, 243]) {
  const read = PARTS_AT.filter((t) => t <= at).length
  const parts = [
    [0, at * 1000],
    ...PLACES.slice(0, read).map((p) => [
      Math.trunc(p * span),
      Math.trunc(p * span) + 60_000,
    ]),
  ].toSorted((a, b) => a[0]! - b[0]!)
  const speech = parts.flatMap(([a, b]) =>
    heard(truth.cases[NAME].film, a!, b!),
  )
  const told = { speech, heard: parts }
  const answers = await Promise.all([
    post(
      'legendas',
      {
        ...who,
        alignment: {
          subtitle: shown!.id,
          others: others.map((o) => o.id),
          ...told,
        },
      },
      deviceToken,
    ),
    post(
      'legendas',
      { ...who, alignment: { subtitle: shown!.id, ...told } },
      deviceToken,
    ),
  ])
  const [another, own] = answers
  console.log(
    `at ${at} s, ${read} parts, ${speech.length} spans: other subtitle:`,
    another.answer ?? another.error,
    listed.find((s) => s.id === another.subtitle)?.first ?? '',
    another.sure ?? '',
    '| time of the one shown:',
    own.alignment ? JSON.stringify(own.alignment) : 'no fit',
    own.confirmed ?? '',
  )
}
