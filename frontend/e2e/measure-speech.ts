// Asks the measuring server with the speech of the films of #5465, as the app
// hears it: 75 s from the start and the parts it reads ahead, one by one. The
// levels of the same soundtracks come from the notes of #5438 (LEVELS).
import { readFileSync } from 'node:fs'
const SITE = process.env.MEASURE_SITE ?? 'http://127.0.0.1:25182'
const FILES = process.env.MEASURE_FILES ?? 'http://127.0.0.1:25181'
const MEDIA = process.env.MEASURE_MEDIA!
const truth = JSON.parse(readFileSync(`${MEDIA}/truth.json`, 'utf8'))
const PLACES = process.env.PLACES!.split(',').map(Number)
function heard(film: string, from: number, to: number) {
  const b = readFileSync(`${process.env.LEVELS}/${film}.levels`)
  const l = new Float32Array(
    b.buffer.slice(b.byteOffset, b.byteOffset + b.length),
  )
  const out: number[][] = []
  let floor = 0,
    started = false,
    inside = false,
    start = 0,
    last = 0
  for (let i = Math.floor(from / 20); i < Math.min(l.length, to / 20); i++) {
    const v = l[i]!
    if (!started || v < floor) {
      floor = v
      started = true
    } else floor += 0.02
    if (v > floor + 9 && v > -50) {
      if (!inside) {
        start = i
        inside = true
      }
      last = i
    } else if (inside && i - last >= 15) {
      if (last - start + 1 >= 10) out.push([start * 20, (last + 1) * 20])
      inside = false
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
for (const name of ['C', 'D', 'N', 'S'].filter((n) =>
  state.cases.some((c: { name: string }) => c.name === n),
)) {
  const { film } = state.cases.find((c: { name: string }) => c.name === name)
  const who = {
    household: 'casa-do-bruno',
    film,
    attendees: ['bruno'],
    language: 'pt-BR',
  }
  const { subtitles } = await post('legendas', who, deviceToken)
  const own = subtitles[0].raw ?? subtitles[0].url
  const text = await (await fetch(SITE + own)).text()
  const at = (s: string) =>
    s.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) * 1000
  const lines = [...text.matchAll(/([\d:.]+) --> [^\n]*\nL\d+ T([\d.]+)/g)].map(
    ([, from, right]) => [at(from!), Number(right) * 1000],
  )
  const span = truth.minutes * 60_000 - 60_000
  const parts = [[0, 75_000]]
  for (let n = 0; n <= PLACES.length; n++) {
    if (n) {
      const from = Math.trunc(PLACES[n - 1]! * span)
      parts.push([from, from + 60_000])
    }
    const sorted = [...parts].sort((a, b) => a[0]! - b[0]!)
    const speech = sorted.flatMap(([a, b]) =>
      heard(truth.cases[name].film, a!, b!),
    )
    const answer = await post(
      'legendas',
      {
        ...who,
        alignment: {
          subtitle: own.split('/').pop().replace('.vtt', ''),
          speech,
          heard: sorted,
        },
      },
      deviceToken,
    )
    const fit = answer.alignment
    const good =
      fit &&
      lines.filter(
        ([a, right]) => Math.abs(a! * fit.ratio + fit.offset - right!) < 500,
      ).length / lines.length
    console.log(
      name,
      'parts read',
      n,
      'spans',
      speech.length,
      'confirmed',
      answer.confirmed ?? false,
      fit
        ? `ratio ${fit.ratio.toFixed(5)} shift ${fit.offset} within ${(good * 100).toFixed(1)}%`
        : 'no fit',
      answer.error ?? '',
    )
    if (answer.confirmed) break
  }
}
