// PROTOTYPE (#3158). Gate 1: whether the element with sound alone holds as the
// clock. The clip has its frame number in the pixels; what the canvas shows is
// compared with currentTime on every frame of the page.
// node clock.ts <clip> <gpu|soft> <rate|pause> <keep|stop> [today]
import { chrome, idle, median, serve, sleep, SOFTWARE } from './chrome.ts'

const [clip, mode, hold, hidden, variant = 'drawn'] = process.argv.slice(2)
const site = await serve()
const browser = await chrome(mode === 'soft' ? SOFTWARE : [])
type Sample = { at: number; time: number; n: number; held: boolean; paused: boolean; seeking: boolean }
const page = await browser.open(site.url)
const run = <T = any>(script: string) => page.run<T>(script)
const FPS = 24
const due = (time: number) => Math.floor(time * FPS + 0.05)
const take = () => run<Sample[]>('lab.samples.splice(0)')
const now = () => performance.timeOrigin + performance.now()

function say(name: string, list: Sample[], more: object = {}) {
  const live = list.filter((s) => s.n >= 0 && !s.seeking)
  // The number goes back to 0 every 1024 frames.
  const lap = (s: Sample) => s.n + 1024 * Math.round((due(s.time) - s.n) / 1024)
  const off = live.map((s) => due(s.time) - lap(s))
  const ms = live.map((s) => (s.time - lap(s) / FPS) * 1000).sort((a, b) => a - b)
  const at = (q: number) => Math.round(ms[Math.min(ms.length - 1, Math.floor(ms.length * q))]!)
  const share = (test: (n: number) => boolean) => `${Math.round((100 * off.filter(test).length) / (off.length || 1))}%`
  console.log(name, JSON.stringify({ samples: live.length, right: share((n) => n === 0), oneLate: share((n) => n === 1), moreLate: share((n) => n > 1), early: share((n) => n < 0), msMin: at(0), msMedian: at(0.5), ms95: at(0.95), msMax: at(1), ...more }))
}

try {
  console.log(`# ${clip} ${mode} hold=${hold} hidden=${hidden} ${variant} | idle load ${await idle(1000)}% | ${await run('lab.renderer()')}`)
  await run(`lab.start('${variant}', '${clip}', {hold: '${hold}', hidden: '${hidden}', alone: ${process.env.ALONE !== '0'}, cap: ${process.env.CAP ?? 24}, resume: ${process.env.RESUME ?? 4}})`)
  await run('lab.sample(true)')
  await sleep(200)
  await take()
  await sleep(5000)
  say('steady', await take())
  if (process.env.ONLY === 'seek') process.env.ONLY = ''
  if (variant === 'today' || process.env.ONLY === 'steady') throw 'done'

  const only = process.env.ONLY
  if (!only) {
  // Seeks while it plays: near, far ahead of what was read, and back.
  const seeks: { shown: number; ran: number }[] = []
  const after: Sample[] = []
  for (const to of [12.3, 13.1, 36.4, 2.2, 20.71, 20.2, 31.9, 5.5]) {
    await take()
    const from = await run<number>(`(lab.video.currentTime = ${to}, lab.now())`)
    await run('lab.settle()')
    await sleep(900)
    const list = await take()
    const events = (await run<any[]>('lab.film.events')).filter((e) => e.at >= from - 1)
    if (process.env.DEBUG) console.log(to, from, JSON.stringify(list.slice(0, 6)), JSON.stringify(events))
    const go = events.find((e) => e.type === 'go')
    const good = list.find((s) => s.at > from && Math.abs(due(s.time) - s.n) <= 1 && s.time >= to - 0.05)
    // How far the sound got before the picture was there.
    seeks.push({ shown: Math.round((good?.at ?? NaN) - from), ran: Math.round(((go?.time ?? NaN) - to) * 1000) })
    after.push(...list.filter((s) => go && s.at > go.at))
  }
  say('seek playing, once going', after, { shownMs: seeks.map((s) => s.shown).join(' '), soundAheadMs: seeks.map((s) => s.ran).join(' ') })

  await run('lab.video.pause()')
  await sleep(100)
  const paused: string[] = []
  const took: number[] = []
  let wrong = 0
  for (const to of [7.02, 7.5, 33.33, 33.0, 1.01, 18.9, 39.1, 25.26]) {
    await take()
    const from = await run<number>(`(lab.video.currentTime = ${to}, lab.now())`)
    await run(`(async () => { const until = lab.now() + 6000; while (lab.number() !== ${due(to)} && lab.now() < until) await new Promise((r) => setTimeout(r, 20)) })()`)
    await sleep(300)
    const list = await take()
    const last = list.at(-1)!
    if (last.n !== due(to) || Math.abs(last.time - to) > 0.001) wrong++
    paused.push(`${last.n}/${due(to)}`)
    took.push(Math.round((list.find((s) => s.at > from && s.n === due(to))?.at ?? NaN) - from))
  }
  console.log('seek paused', JSON.stringify({ wrong, 'shown/due': paused.join(' '), ms: took.join(' ') }))
  await take()
  await run('lab.video.currentTime = 6; lab.video.play().catch(() => {})')
  await run('lab.settle()')
  await sleep(500)
  await take()
  await sleep(1000)
  say('played again after paused seeks', await take())

  // No frame ready: the element waits, then goes on.
  for (const wait of [1500, 3000]) {
    await take()
    const from = await run<number>(`(lab.film.test({type: 'stall', on: true}), lab.now())`)
    await sleep(wait)
    const back = await run<number>(`(lab.film.test({type: 'stall', on: false}), lab.now())`)
    await sleep(1500)
    const list = await take()
    const events = (await run<any[]>('lab.film.events')).filter((e) => e.at >= from)
    const held = events.find((e) => e.type === 'hold')
    const go = events.find((e) => e.type === 'go' && e.at > (held?.at ?? 0))
    const still = list.filter((s) => held && s.at > held.at + 50 && s.at < back)
    say(`stall ${wait} ms, whole`, list, {
      heldAfterMs: Math.round(held?.at - from),
      latestFrameToSoundMs: Math.round(Math.max(...still.map((s) => (s.time - (s.n + 1) / FPS) * 1000))),
      crept: +(1000 * (Math.max(...still.map((s) => s.time)) - Math.min(...still.map((s) => s.time)))).toFixed(1),
      goAfterMs: Math.round(go?.at - back),
      jumpOnGoMs: +(1000 * (go?.time - (still.at(-1)?.time ?? NaN))).toFixed(1),
    })
    say('  once going', list.filter((s) => s.at > go?.at + 50))
  }

  for (const rate of hold === 'rate' ? [2, 0.5] : [2]) {
    await run(`lab.video.currentTime = 10; lab.video.playbackRate = ${rate}`)
    await run('lab.settle()')
    // The hold of the seek keeps the rate at 0; the viewer's comes after it.
    await run(`lab.video.playbackRate = ${rate}`)
    await sleep(300)
    await take()
    await sleep(2000)
    say(`speed ${rate}`, await take())
  }
  await run('lab.video.playbackRate = 1')

  // The page's own thread stands still for a second.
  await run('lab.video.currentTime = 4')
  await run('lab.settle()')
  await sleep(500)
  const frozen = await run<any>(`(async () => {
    const seen = []; const before = lab.film.heard
    lab.film.heard = (m) => m.type === 'shown' && seen.push(m)
    const from = lab.now(); const t = lab.video.currentTime
    while (lab.now() < from + 1000);
    const to = lab.now()
    await new Promise((r) => setTimeout(r, 50)); lab.film.heard = before
    const during = seen.filter((m) => m.at < to)
    return { framesDrawnWhileFrozen: during.length, worstMs: Math.round(Math.max(...during.map((m) => Math.abs((t + (m.at - from) / 1000 - m.ts) * 1000)))) }
  })()`)
  console.log('page thread frozen 1 s', JSON.stringify(frozen))

  }
  {
    const away = async (name: string, ms: number, leave: () => Promise<unknown>, back: () => Promise<unknown>, before = '0', during?: string) => {
      await run('lab.video.currentTime = 3; lab.video.play().catch(() => {})')
      await run('lab.settle()')
      await sleep(500)
      await run(before)
      await take()
      await leave()
      await sleep(500)
      const state = await run<string>('document.visibilityState')
      const a = await run<{ t: number; at: number }>('({t: lab.video.currentTime, at: lab.now()})')
      if (during) await run(during)
      await sleep(ms)
      const b = await run<{ t: number; at: number }>('({t: lab.video.currentTime, at: lab.now()})')
      const nap = await run<{ state: string }>('({state: document.visibilityState})')
      if (nap.state !== 'hidden') console.log('NOT HIDDEN: the numbers below prove nothing')
      await take()
      const from = now()
      await back()
      await sleep(1500)
      const list = await take()
      const events = (await run<any[]>('lab.film.events')).filter((e) => e.at > from - 5)
      const good = list.find((s) => Math.abs(due(s.time) - s.n) % 1024 <= 1)
      if (events.at(-1)?.type === 'hold') console.log('STILL HELD', JSON.stringify(await run('lab.stats()')), JSON.stringify(list.at(-1)))
      const seen = events.find((e) => e.type === 'visible')
      say(`${name}`, list.filter((s) => good && s.at >= good.at), {
        state,
        backState: await run('document.visibilityState'),
        hiddenPace: +(((b.t - a.t) * 1000) / (b.at - a.at)).toFixed(3),
        rightAfterMs: Math.round((good?.at ?? NaN) - (seen?.at ?? from)),
        soundRanMs: Math.round(((good?.time ?? NaN) - (seen?.time ?? NaN)) * 1000),
        events: events.map((e) => e.type).join(' '),
      })
    }
    let other = ''
    const leave = async () => (other = (await browser.send('Target.createTarget', { url: 'about:blank' })).targetId)
    const back = async () => {
      await page.on('Page.bringToFront')
      await browser.send('Target.closeTarget', { targetId: other })
    }
    // An 8 minute clip: past Chrome's stricter timers for a page hidden 5 min.
    if (only === 'long') {
      await away('hidden tab 6 min', 360_000, leave, back)
      throw 'done'
    }
    await away('hidden tab 8 s', 8000, leave, back)
    await away('hidden tab 25 s', 25_000, leave, back)
    await away('hidden while held by a stall', 3000, leave, back, `lab.film.test({type: 'stall', on: true}); new Promise((r) => setTimeout(r, 1500))`, `lab.film.test({type: 'stall', on: false})`)
    await away('seek while hidden', 3000, leave, back, '0', 'lab.video.currentTime = 22')
    const { windowId } = await browser.send('Browser.getWindowForTarget', { targetId: page.targetId })
    await away('window minimized 6 s', 6000,
      () => browser.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'minimized' } }),
      () => browser.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } }))
  }

  // Whether the held element is silent, by an analyser behind it.
  const quiet = await run<any>(`(async () => {
    const context = new AudioContext(); const node = context.createAnalyser(); node.fftSize = 1024
    context.createMediaElementSource(lab.video).connect(node); node.connect(context.destination); await context.resume()
    const bins = new Float32Array(1024); const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const loud = () => { node.getFloatTimeDomainData(bins); return +Math.sqrt(bins.reduce((s, b) => s + b * b, 0) / 1024).toFixed(4) }
    lab.video.currentTime = 5; await lab.settle(); await wait(600); const playing = loud()
    lab.film.test({type: 'stall', on: true}); await wait(2500); const held = loud()
    lab.film.test({type: 'stall', on: false}); await lab.settle(); await wait(500)
    return { playing, held, again: loud(), heldState: lab.film.held }
  })()`)
  console.log('sound level', JSON.stringify(quiet))
  await run(`lab.film.test({type: 'lose'})`)
  await sleep(300)
  console.log('graphics lost, heard:', (await run<any[]>('lab.film.events')).some((e) => e.type === 'lost'), '| stats', JSON.stringify(await run('lab.stats()')))
} catch (error) {
  if (error !== 'done') throw error
} finally {
  await browser.close()
  site.close()
}
