import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  openedOnce,
  readHandoff,
  targetViewing,
  tvLinkInApp,
  tvTitle,
} from './handoff.ts'
import { tvOpener } from './open-tv.ts'
import { remoteLink } from './remote-link.ts'
import { titleSender } from './send-title.ts'
import { watchOnTv } from './watch-on-tv.ts'

const sala = { id: 'aabbccdd', name: 'TV da sala' }
const near = { service: 'TV da sala', near: '0011223344556677' }
const title = { film: 'tt9000101', position: 754_000 }

/** `chrome`: whether Chrome is on the phone. */
function app(chrome = true) {
  const pages: string[] = []
  const sent: object[] = []
  const native: object[] = []
  const accepted: boolean[] = []
  const timers: (() => void)[] = []
  const link = remoteLink(
    { open: () => {}, send: (f) => void sent.push(f), close: () => {} },
    () => () => undefined,
  )
  const play = watchOnTv(link, { ask: () => assert.fail(), say: assert.fail })
  const opener = tvOpener(
    link,
    (action, body) => void native.push({ action, ...body }),
  )
  const sender = titleSender(link, play, opener, {
    list: () => void native.push({ action: 'list' }),
    accepted: (direct) => void accepted.push(direct),
    chrome: async (path) => {
      pages.push(path)
      return chrome
    },
    after(run) {
      timers.push(run)
      return () => void timers.splice(timers.indexOf(run), 1)
    },
  })
  link.follow({ household: 'casa-do-bruno', person: 'iara' })
  return {
    link,
    pages,
    sender,
    accepted,
    timers,
    native: () => native.splice(0),
    sent: () => sent.splice(0),
    nearby: (...tvs: object[]) =>
      opener.receive({ type: 'nearby', tvs: [], near: tvs as never }),
  }
}

void test("a title's page lists the open TVs and the closed ones, and waits for her", () => {
  const { link, sender, native, sent, nearby } = app()
  link.receive({ type: 'tvs', tvs: [] })
  sender.open(title, 'Maré Baixa')
  assert.deepEqual(native(), [{ action: 'list' }, { action: 'search' }])
  sender.receive({ type: 'setups', tvs: [sala] })
  nearby({ ...near, tv: sala.id, name: sala.name })
  const step = sender.shown()
  assert.ok(step?.step === 'list')
  assert.deepEqual(
    step.choices.map(({ label }) => label),
    ['TV da sala · abrir o Finder', 'Finder na sua TV'],
  )
  sent()
  sender.pick({ service: near.service })
  assert.deepEqual(sent(), [{ type: 'call', tv: sala.id }])
  sender.close()
  assert.equal(sender.shown(), undefined)
})

void test('the only TV she has takes what the site sent, with no other tap', () => {
  const { link, sender, native, sent, nearby, accepted } = app()
  link.receive({ type: 'tvs', tvs: [] })
  sender.open(title, 'Maré Baixa', true)
  nearby({ ...near, tv: sala.id, name: sala.name })
  // Nobody said yet which TVs this phone knows.
  assert.equal(sender.shown()?.step, 'list')
  sent()
  native()
  sender.receive({ type: 'setups', tvs: [sala] })
  assert.deepEqual(sent(), [{ type: 'call', tv: sala.id }])
  link.receive({ type: 'call', code: 'uma-vez', expiresIn: 60 })
  link.receive({ type: 'called', tv: sala.id, name: sala.name })
  link.receive({
    type: 'connected',
    tv: sala.id,
    name: sala.name,
    accepts: ['place'],
  })
  link.receive({ type: 'idle' })
  assert.deepEqual(sent().at(-1), { type: 'title', ...title })
  link.receive({ type: 'title', answer: 'opening' })
  assert.deepEqual(accepted, [true])
  assert.equal(sender.shown(), undefined)
})

void test('with another TV known, she chooses, whatever is open now', () => {
  const { link, sender, sent } = app()
  link.receive({ type: 'tvs', tvs: [sala] })
  sent()
  sender.open(title, 'Maré Baixa', true)
  sender.receive({
    type: 'setups',
    tvs: [{ id: 'eeff0011', name: 'TV do quarto' }],
  })
  assert.equal(sender.shown()?.step, 'list')
  assert.deepEqual(sent(), [])
})

void test('a TV that never opens says so once its time is over', () => {
  const { link, sender, nearby, timers } = app()
  link.receive({ type: 'tvs', tvs: [] })
  sender.open(title, 'Maré Baixa')
  nearby({ ...near, tv: sala.id, name: sala.name })
  sender.pick({ service: near.service })
  timers.at(-1)?.()
  const step = sender.shown()
  assert.ok(step?.step === 'refused')
  assert.match(step.words, /O Finder não abriu em TV da sala/)
  assert.deepEqual(timers, [])
})

void test('when a TV does not open, Chrome casts the title from its place, as from the player', async () => {
  for (const there of [true, false]) {
    const { link, sender, nearby, timers, pages, accepted } = app(there)
    link.receive({ type: 'tvs', tvs: [], cast: true })
    sender.open(title, 'Maré Baixa')
    nearby({ ...near, tv: sala.id, name: sala.name })
    sender.pick({ service: near.service })
    timers.at(-1)?.()
    const step = sender.shown()
    assert.ok(step?.step === 'ask')
    assert.match(step.text ?? '', /O Finder não abriu em TV da sala/)
    assert.deepEqual(step.answers, ['Chromecast pelo Chrome'])
    sender.answer(0)
    await new Promise(setImmediate)
    assert.deepEqual(pages, ['/transmitir?titulo=tt9000101&ponto=754'])
    assert.deepEqual(accepted, [])
    const after = sender.shown()
    if (there) assert.equal(after, undefined)
    else {
      assert.ok(after?.step === 'refused')
      assert.match(after.words, /Chrome/)
    }
  }
})

const held = 'h'.repeat(32)

void test('a link for a TV needs a place the server holds', () => {
  assert.deepEqual(
    readHandoff(`finder://play/tt9000102/2/7?continuar=${held}&tv`),
    { film: 'tt9000102', season: 2, episode: 7, handoff: held, tv: true },
  )
  for (const link of ['?tv', '&tv', '?continuar=&tv', '?continuar=x&tv'])
    assert.equal(readHandoff('finder://play/tt9000102' + link), null)
  const intent = tvLinkInApp(
    { film: 'tt9000102' },
    held,
    'https://finder.temestudo.cloud/filme/tt9000102#player',
  )
  assert.match(
    intent,
    /^intent:\/\/play\/tt9000102\?continuar=h{32}&tv#Intent;scheme=finder;package=cloud\.temestudo\.finder;/,
  )
  assert.match(intent, /%23sem-o-app;end$/)
})

void test('for another profile, or expired, it says why and starts nothing', async () => {
  const iara = { person: 'iara', name: 'Iara', playbackProfile: {} } as never
  const target = { film: 'tt9000102', handoff: held, tv: true as const }
  const open = (taken: object) =>
    targetViewing(target, 'casa-1', [iara], {
      takeHandoff: async () => taken,
    } as never)
  const other = await open({ refused: 'other_profile' })
  assert.equal(other.viewing, null)
  assert.equal(other.keep, true)
  assert.match(other.notice ?? '', /outro perfil/)
  const expired = await open({ refused: 'expired' })
  assert.equal(expired.viewing, null)
  assert.match(expired.notice ?? '', /expirou/)
  const taken = await open({ position: 9000, paused: false, subtitles: null })
  assert.equal(taken.tv, true)
  assert.deepEqual(tvTitle(taken.viewing!), {
    title: { film: 'tt9000102', position: 9000 },
  })
})

void test('a page read again takes the place once and sends the title once', async () => {
  const profile = (person: string) =>
    ({ person, name: person, playbackProfile: {} }) as never
  const target = { film: 'tt9000102', handoff: held, tv: true as const }
  // The server holds it for Bruno, and gives it once.
  let place: object | undefined = {
    position: 9000,
    paused: false,
    subtitles: null,
  }
  let offline = true
  const client = {
    async takeHandoff(person: string) {
      if (person !== 'bruno') return { refused: 'other_profile' }
      const given = place ?? { refused: 'expired' }
      place = undefined
      return given
    },
  }
  type Opened = Awaited<ReturnType<typeof targetViewing>>
  function choose(person: string) {
    const shown: Opened[] = []
    const follow = openedOnce(
      async () => {
        if (offline) throw new Error('offline')
        return targetViewing(
          target,
          'casa-1',
          [profile(person)],
          client as never,
        )
      },
      (opened) => shown.push(opened),
    )
    return { shown, follow }
  }
  const now = () => true
  const iara = choose('iara')
  await assert.rejects(iara.follow(now), /offline/)
  offline = false
  await iara.follow(now)
  assert.equal(iara.shown[0]?.keep, true)
  assert.equal(iara.shown[0]?.viewing, null)
  const bruno = choose('bruno')
  // The page she left meanwhile shows nothing, and spends no answer.
  await bruno.follow(() => false)
  assert.equal(bruno.shown.length, 0)
  const [first, again] = [await bruno.follow(now), await bruno.follow(now)]
  assert.equal(first, again)
  assert.equal(bruno.shown.length, 1)
  assert.equal(bruno.shown[0]?.notice, undefined)
  assert.equal(tvTitle(bruno.shown[0]!.viewing!).title.position, 9000)
  // Opened again later, the same link is spent.
  const later = choose('bruno')
  await later.follow(now)
  assert.match(later.shown[0]?.notice ?? '', /expirou/)
})
