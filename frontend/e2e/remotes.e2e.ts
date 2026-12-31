// The phones a TV remembers (#3035), over raw sockets, and the site's remote
// (#3040) in Chrome: one scan connects, and
// the TV accepts the phone again until someone removes it.
import {
  addHouseholdMember,
  createHousehold,
  pairTv,
  removeHouseholdMember,
  revokeTv,
  setHouseholdLogin,
  setProfilePin,
} from '@filmes/engine'
import type { Locator, Page, TestInfo } from '@playwright/test'
import { rmSync, writeFileSync } from 'node:fs'
import {
  connectDevice,
  device,
  household,
  type LiveDevice,
} from './live-device'
import { endOwnServers, startServer } from './own-server'
import { filmPage, openOptions, START, startFilm } from './playback-steps'
import {
  holdResolver,
  keepPositionsInPage,
  serveWholeEpisode,
} from './playback-support'
import {
  engineRoot,
  engineRun,
  expect,
  loginAsBruno,
  reactHydrated,
  snap,
  snapSizes,
  test,
} from './support'

test.describe.configure({ mode: 'default' })
test.skip(
  ({ isMobile }) => Boolean(isMobile),
  'These device grants and the server clock belong to one fixture run',
)

const open: LiveDevice[] = []
test.afterEach(() => {
  for (const { socket } of open.splice(0)) socket.close()
  endOwnServers()
})
async function connect(origin: string, target: boolean) {
  const peer = await device(origin, target)
  open.push(peer)
  return peer
}
async function again(peer: LiveDevice, origin?: string) {
  const next = await (origin
    ? connectDevice(origin, peer.deviceToken, peer.id)
    : peer.reconnect())
  open.push(next)
  return next
}

/** Reads on to the first frame of the type. */
async function until(peer: LiveDevice, type: string) {
  for (;;) {
    const frame = await peer.next()
    if (frame.type === type) return frame
  }
}
/** What the TV hears next, besides who connects to it. */
async function heard(tv: LiveDevice) {
  for (;;) {
    const frame = await tv.next()
    if (frame.type !== 'remotes' && frame.type !== 'claimed') return frame
  }
}
async function openTv(tv: LiveDevice, accepts?: string[]) {
  tv.send({ type: 'open', household, accepts })
  return until(tv, 'opened')
}
async function invite(tv: LiveDevice) {
  tv.send({ type: 'invite' })
  return (await until(tv, 'invite')) as {
    code: string
    url: string
    expiresIn: number
  }
}
const claim = (phone: LiveDevice, code: string, person = 'iara') =>
  phone.send({ type: 'claim', household, person, code })
async function scanned(tv: LiveDevice, phone: LiveDevice, person?: string) {
  const { code } = await invite(tv)
  claim(phone, code, person)
  return until(phone, 'connected')
}
const as = { owner: 'bruno' }
const film = {
  type: 'state',
  film: 'tt9000102',
  playing: true,
  position: 3100,
  duration: 60000,
  generation: 1,
  sample: 1,
}

test('one scan connects a phone with no approval, and the code works once', async ({
  baseURL,
}) => {
  const tv = await connect(baseURL!, true)
  const phone = await connect(baseURL!, false)
  const other = await connect(baseURL!, false)
  expect(await openTv(tv)).toEqual({ type: 'opened', id: tv.id, remotes: [] })
  const { code, url, expiresIn } = await invite(tv)
  expect(url).toBe(baseURL! + '/controle?codigo=' + code)
  expect(expiresIn).toBe(300)
  claim(phone, code)
  expect(await phone.next()).toMatchObject({ type: 'connected', tv: tv.id })
  expect(await until(tv, 'remotes')).toMatchObject({
    remotes: [{ id: phone.id, name: 'Celular de Iara' }],
  })
  expect(await until(phone, 'tvs')).toMatchObject({ tvs: [{ id: tv.id }] })
  claim(other, code)
  expect(await other.next()).toEqual({ type: 'refused', reason: 'used' })
  expect(await until(other, 'tvs')).toEqual({ type: 'tvs', tvs: [] })
  claim(other, 'AAAAAAAA')
  expect(await until(other, 'refused')).toMatchObject({ reason: 'invalid' })
})

test('an expired code, a replaced one and one of another Casa are refused', async ({
  baseURL,
}) => {
  const tv = await connect(baseURL!, true)
  const phone = await connect(baseURL!, false)
  await openTv(tv)
  const replaced = await invite(tv)
  const { code } = await invite(tv)
  claim(phone, replaced.code)
  expect(await until(phone, 'refused')).toMatchObject({ reason: 'expired' })

  const { household: casa } = await engineRun((engine) =>
    engine.run(createHousehold({ name: 'Sala da visita' }), as),
  )
  const { deviceToken, id } = await engineRun((engine) =>
    engine.run(pairTv(casa), as),
  )
  const visitor = await connectDevice(baseURL!, deviceToken, id)
  open.push(visitor)
  visitor.send({ type: 'claim', household: casa, person: 'bruno', code })
  expect(await until(visitor, 'refused')).toMatchObject({ reason: 'household' })
  // Saying the TV's Casa does not make the phone one of it.
  const liar = await again(visitor)
  liar.send({ type: 'claim', household, person: 'bruno', code })
  await expect.poll(liar.closeCode).toBe(1008)

  const clock = engineRoot() + '/advance-clock'
  writeFileSync(clock, '')
  try {
    claim(phone, code)
    expect(await until(phone, 'refused')).toMatchObject({ reason: 'expired' })
  } finally {
    rmSync(clock)
  }
})

test('a remembered phone takes the TV again after both reconnect and after the server restarts', async ({
  baseURL,
}) => {
  const tv = await connect(baseURL!, true)
  const phone = await connect(baseURL!, false)
  await openTv(tv)
  await scanned(tv, phone)
  tv.socket.close()
  await expect.poll(async () => (await until(phone, 'tvs')).tvs).toEqual([])

  const back = await again(tv)
  expect(await openTv(back)).toMatchObject({
    remotes: [{ id: phone.id, connected: false }],
  })
  expect(await until(phone, 'tvs')).toMatchObject({ tvs: [{ id: tv.id }] })
  phone.send({ type: 'control', id: tv.id })
  expect(await until(phone, 'connected')).toMatchObject({ tv: tv.id })
  expect(await until(back, 'remotes')).toMatchObject({
    remotes: [{ id: phone.id, connected: true }],
  })

  const { port } = await startServer('remotes.e2e.ts')
  const restarted = `http://localhost:${port}`
  const tvAfter = await again(tv, restarted)
  await openTv(tvAfter)
  const phoneAfter = await again(phone, restarted)
  phoneAfter.send({ type: 'watch', household, person: 'iara' })
  expect(await phoneAfter.next()).toMatchObject({ tvs: [{ id: tv.id }] })
  phoneAfter.send({ type: 'control', id: tv.id })
  expect(await until(phoneAfter, 'connected')).toMatchObject({ tv: tv.id })
})

test('several phones control one TV, on the reports of its player', async ({
  baseURL,
}) => {
  const tv = await connect(baseURL!, true)
  const [first, second] = [
    await connect(baseURL!, false),
    await connect(baseURL!, false),
  ]
  await openTv(tv)
  await scanned(tv, first)
  await scanned(tv, second, 'bruno')
  await expect
    .poll(async () => (await until(tv, 'remotes')).remotes)
    .toMatchObject([{ connected: true }, { connected: true }])
  // Nothing plays: a report before the player opened reaches nobody.
  tv.send(film)
  tv.send({ type: 'viewing', attendees: ['iara'] })
  tv.send({ ...film, sample: 2, url: 'private' })
  const seen = await until(first, 'state')
  expect(seen).toEqual({ ...film, sample: 2, nonce: expect.any(String) })
  const { nonce } = await until(second, 'state')
  second.send({ type: 'replace', film: 'tt9000101', nonce })
  expect(await until(tv, 'replace')).toEqual({
    type: 'replace',
    film: 'tt9000101',
    chooser: 'bruno',
    controller: second.id,
    generation: 1,
    sample: 2,
  })
  // The sample is spent for both.
  first.send({ type: 'pause', nonce: seen.nonce })
  tv.send({ ...film, sample: 3 })
  first.send({ type: 'pause', nonce: (await until(first, 'state')).nonce })
  expect(await tv.next()).toEqual({ type: 'pause', generation: 1, sample: 3 })
  tv.send({ type: 'viewing', attendees: [] })
  expect(await until(first, 'idle')).toEqual({ type: 'idle' })
  // The phone that left is still remembered.
  second.socket.close()
  expect(await until(tv, 'remotes')).toMatchObject({
    remotes: [
      { id: first.id, connected: true },
      { id: second.id, connected: false },
    ],
  })
})

test('a remembered phone presses keys, changes the volume and types, with nothing playing', async ({
  baseURL,
}) => {
  const tv = await connect(baseURL!, true)
  const phone = await connect(baseURL!, false)
  const stranger = await connect(baseURL!, false)
  await openTv(tv)
  await scanned(tv, phone)
  const screen = {
    type: 'screen',
    at: 'app',
    field: { secret: true, numeric: true, label: 'PIN' },
  }
  tv.send(screen)
  expect(await until(phone, 'screen')).toEqual(screen)
  // A phone of the Casa that read no QR reaches nothing.
  stranger.send({ type: 'watch', household, person: 'bruno' })
  await until(stranger, 'tvs')
  stranger.send({ type: 'key', key: 'home', action: 'down' })
  for (const sent of [
    { type: 'key', key: 'left', action: 'down' },
    { type: 'key', key: 'left', action: 'up' },
    { type: 'volume', do: 'up' },
    { type: 'text', value: '0000' },
    { type: 'submit' },
  ]) {
    phone.send(sent)
    expect(await heard(tv)).toEqual(sent)
  }
})

test('a phone sends an episode to a TV with nothing playing, and only it hears the answer (#3037)', async ({
  baseURL,
}) => {
  const tv = await connect(baseURL!, true)
  const phone = await connect(baseURL!, false)
  const other = await connect(baseURL!, false)
  await openTv(tv)
  await scanned(tv, phone)
  await scanned(tv, other, 'bruno')
  const episode = {
    film: 'tt9000201',
    episodeId: 'tt9000211',
    season: 1,
    episode: 1,
  }
  // Whoever it says it is, the TV hears who the connection is.
  phone.send({ type: 'title', ...episode, chooser: 'bruno', url: 'private' })
  expect(await until(tv, 'title')).toEqual({
    type: 'title',
    ...episode,
    chooser: 'iara',
    controller: phone.id,
  })
  tv.send({ type: 'title', controller: phone.id, answer: 'opening' })
  expect(await until(phone, 'title')).toEqual({
    type: 'title',
    answer: 'opening',
  })
  other.send({ type: 'title', film: 'tt9000102' })
  expect(await until(tv, 'title')).toMatchObject({ controller: other.id })
  tv.send({ type: 'title', controller: other.id, answer: 'nobody' })
  // Its first answer: the one to the other phone never came here.
  expect(await until(other, 'title')).toMatchObject({ answer: 'nobody' })
})

test('removing the phone ends its connection, and only another scan brings it back', async ({
  baseURL,
}) => {
  const tv = await connect(baseURL!, true)
  const phone = await connect(baseURL!, false)
  await openTv(tv)
  await scanned(tv, phone)
  tv.send({ type: 'forget', remote: phone.id })
  await expect.poll(phone.closeCode).toBe(4001)
  await expect
    .poll(async () => (await until(tv, 'remotes')).remotes)
    .toEqual([])
  const back = await again(phone)
  back.send({ type: 'watch', household, person: 'iara' })
  expect(await until(back, 'tvs')).toEqual({ type: 'tvs', tvs: [] })
  back.send({ type: 'control', id: tv.id })
  expect(await until(back, 'tvs')).toEqual({ type: 'tvs', tvs: [] })
  await scanned(tv, back)
})

test('leaving the Casa and disconnecting the TV end the connections at their next word', async ({
  baseURL,
}) => {
  const tv = await connect(baseURL!, true)
  const phone = await connect(baseURL!, false)
  const other = await connect(baseURL!, false)
  await openTv(tv)
  await scanned(tv, phone, 'teo')
  await scanned(tv, other)
  await engineRun((engine) =>
    engine.run(removeHouseholdMember({ household, person: 'teo' }), as),
  )
  // With nothing said, the server's own check ends it (`live.test.ts`).
  phone.send({ type: 'watch', household, person: 'teo' })
  await expect.poll(phone.closeCode).toBeDefined()
  tv.send({ type: 'screen', at: 'app' })
  await expect
    .poll(async () => (await until(tv, 'remotes')).remotes)
    .toMatchObject([{ id: other.id }])
  await engineRun((engine) =>
    engine.run(addHouseholdMember({ household, person: 'teo' }), as),
  )
  await engineRun((engine) => engine.run(revokeTv(household, tv.id), as))
  tv.send({ type: 'invite' })
  await expect.poll(tv.closeCode).toBe(1008)
  await expect.poll(async () => (await until(other, 'tvs')).tvs).toEqual([])
})

test('a TV that signed in with the Casa password opens to the phones of its Casa', async ({
  baseURL,
  request,
}) => {
  await engineRun((engine) =>
    engine.run(setHouseholdLogin(household, 'sala-bruno', 'uma senha'), as),
  )
  const reply = await request.post('/api/tv/entrar', {
    headers: { 'X-Finder-Device': 'android-tv' },
    data: { identifier: 'sala-bruno', password: 'uma senha' },
  })
  const { deviceToken, id } = (await reply.json()) as {
    deviceToken: string
    id: string
  }
  const tv = await connectDevice(baseURL!, deviceToken, id)
  open.push(tv)
  const phone = await connect(baseURL!, false)
  await openTv(tv)
  expect(await scanned(tv, phone)).toMatchObject({ tv: id })
})

test('a PIN does not stop the phone, which only acts as the remote of the TV', async ({
  page,
  baseURL,
}) => {
  await loginAsBruno(page)
  const protect = (pin: string | null) =>
    engineRun((engine) => engine.run(setProfilePin('bruno', pin), as))
  const tv = await connect(baseURL!, true)
  const phone = await connect(baseURL!, false)
  await openTv(tv)
  await protect('0042')
  try {
    await scanned(tv, phone, 'bruno')
    tv.send({ type: 'viewing', attendees: ['bruno'] })
    tv.send(film)
    expect(await until(phone, 'state')).toMatchObject({ film: film.film })
  } finally {
    await protect(null)
  }
})

async function openRemote(inside: Page | Locator) {
  const button = inside.getByRole('button', { name: 'Controlar TV' })
  await reactHydrated(button)
  await button.click()
}
/** The Casa's page with the remote open, connected by the TV's code. */
async function controlledFromSite(tv: LiveDevice, page: Page) {
  await loginAsBruno(page)
  await page.goto('/casas/casa-do-bruno?ajustes=tecnicos#tvs')
  const panel = page.getByRole('region', { name: 'Aparelhos' })
  await openRemote(panel)
  const { code } = await invite(tv)
  await panel.getByLabel('Código da TV').fill(code)
  await panel.getByRole('button', { name: 'Conectar', exact: true }).click()
  const pad = panel.getByRole('application', { name: 'Setas e OK da TV' })
  await expect(pad).toBeFocused()
  return { panel, pad }
}
test('a computer connects by the code and its keyboard is the remote of the TV (#3040)', async ({
  page,
  baseURL,
}, info) => {
  const tv = await connect(baseURL!, true)
  await openTv(tv)
  tv.send({ type: 'screen', at: 'app' })
  const { panel, pad } = await controlledFromSite(tv, page)
  await snap(page, info, 'controlar-tv', panel)
  const pressed = async (key: string) => {
    for (const action of ['down', 'up'])
      expect(await heard(tv)).toEqual({ type: 'key', key, action })
  }
  for (const [name, key] of [
    ['ArrowLeft', 'left'],
    ['Enter', 'ok'],
    ['Escape', 'back'],
  ] as const) {
    await page.keyboard.press(name)
    await pressed(key)
  }
  await panel.getByRole('button', { name: 'Início, na TV' }).click()
  await pressed('home')
  await panel.getByRole('button', { name: 'Aumentar o volume da TV' }).click()
  expect(await heard(tv)).toEqual({ type: 'volume', do: 'up' })

  const field = { secret: true, numeric: true, label: 'PIN' }
  tv.send({ type: 'screen', at: 'app', field })
  await panel.getByLabel('PIN, na TV').fill('0000')
  expect(await heard(tv)).toEqual({ type: 'text', value: '0000' })
  await page.keyboard.press('Enter')
  expect(await heard(tv)).toEqual({ type: 'submit' })
  // The field she typed in is gone, and the keys go on.
  tv.send({ type: 'screen', at: 'app' })
  await expect(pad).toBeFocused()

  // Out of the remote the keyboard is the page's again.
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(panel.getByRole('group', { name: /^TV / })).toBeVisible()
  expect(
    await page.evaluate(
      () => !!document.activeElement?.closest('[data-casting]'),
    ),
  ).toBe(false)
  await page.keyboard.press('ArrowDown')
  await pad.focus()
  await page.keyboard.press('ArrowUp')
  await pressed('up')
})

test('the list of the open TVs arrives under a click on Conectar and does not lose it (#3394)', async ({
  page,
  baseURL,
}) => {
  const tv = await connect(baseURL!, true)
  await openTv(tv)
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.routeWebSocket('**/api/tv/ao-vivo', (socket) => {
    const server = socket.connectToServer()
    server.onMessage(async (message) => {
      await held
      socket.send(message)
    })
  })
  await loginAsBruno(page)
  await page.goto('/casas/casa-do-bruno?ajustes=tecnicos#tvs')
  const panel = page.getByRole('region', { name: 'Aparelhos' })
  await openRemote(panel)
  const { code } = await invite(tv)
  await panel.getByLabel('Código da TV').fill(code)
  await panel.getByRole('button', { name: 'Conectar', exact: true }).hover()
  await page.mouse.down()
  const searching = panel.getByText('Procurando as TVs abertas…')
  await expect(searching).toBeVisible()
  release()
  await expect(searching).toBeHidden()
  await page.mouse.up()
  await expect(
    panel.getByRole('application', { name: 'Setas e OK da TV' }),
  ).toBeFocused()
})

test('the site controls what the TV plays, and another tab takes the TV over', async ({
  page,
  baseURL,
}, info) => {
  let tv = await connect(baseURL!, true)
  await openTv(tv)
  const { panel, pad } = await controlledFromSite(tv, page)
  tv.send({ type: 'viewing', attendees: ['iara'] })
  tv.send({ type: 'screen', at: 'player' })
  const state = { ...film, hasNext: true, audio: [1, 2], selectedAudio: 1 }
  tv.send({ ...state, audioNames: ['Inglês', 'Português'] })
  // The TV says only the id: the browser reads the title itself.
  const player = panel.getByRole('region', { name: 'Player da TV' })
  await expect(player.getByRole('heading')).toHaveText('Maré Baixa')
  for (const [width, height] of [
    [390, 844],
    [844, 390],
    [1280, 800],
  ] as const) {
    await page.setViewportSize({ width, height })
    await expect(pad).toBeVisible({ visible: width === 1280 })
    await snap(page, info, `controlar-tv-player-${width}`, panel)
  }
  await panel.getByRole('button', { name: 'Pausar' }).click()
  expect(await heard(tv)).toEqual({ type: 'pause', generation: 1, sample: 1 })
  tv.send({ ...state, playing: false, sample: 2 })
  // Each command spends the TV's last report, so the next waits for a new one.
  await expect(panel.getByRole('button', { name: 'Reproduzir' })).toBeVisible()
  await panel.getByRole('slider', { name: 'Posição' }).press('ArrowRight')
  expect(await heard(tv)).toMatchObject({ type: 'seek', position: 10_000 })
  tv.send({ ...state, audioNames: ['Inglês', 'Português'], sample: 3 })
  await panel.getByRole('button', { name: 'Voz' }).click()
  await panel
    .getByRole('dialog', { name: 'Voz' })
    .getByRole('button', { name: 'Português' })
    .click()
  expect(await heard(tv)).toMatchObject({ type: 'audio', value: 2 })

  // Updated, it opens its player's panels here (#3765): asked by name, and
  // answered with the row she took.
  tv = await again(tv)
  await openTv(tv, ['voice', 'subtitles', 'details'])
  tv.send({ type: 'viewing', attendees: ['iara'] })
  tv.send({ type: 'screen', at: 'player' })
  tv.send({ ...state, sample: 4 })
  await panel.getByRole('button', { name: 'Legenda' }).click()
  const asked = await heard(tv)
  expect(asked).toMatchObject({ type: 'panel', name: 'subtitles', do: 'open' })
  const { controller } = asked as { controller: string }
  const rows = Array.from({ length: 61 }, (_, row) => ({
    row,
    label: row ? `Português ${row}` : 'Desligada',
    selected: row === 1,
  }))
  const sheet = {
    type: 'panel',
    controller,
    name: 'subtitles',
    title: 'Legenda',
    sample: 7,
  }
  tv.send({ ...sheet, sections: [{ title: 'Legenda', rows }] })
  const list = panel.getByRole('dialog', { name: 'Legenda' })
  await expect(list.getByRole('button', { name: /^Português/ })).toHaveCount(60)
  await list.getByRole('button', { name: 'Português 60' }).click()
  expect(await heard(tv)).toMatchObject({ do: 'take', sample: 7, row: 60 })
  tv.send({ ...sheet, closed: true })
  await expect(list).toBeHidden()

  // Pular abertura, and Detalhes with the way to the title's page (#3766).
  tv.send({
    ...state,
    skip: { label: 'Pular abertura', to: 30_000 },
    sample: 8,
  })
  await panel.getByRole('button', { name: 'Pular abertura' }).click()
  expect(await heard(tv)).toMatchObject({ type: 'seek', position: 30_000 })
  await panel.getByRole('button', { name: 'Detalhes' }).click()
  // The sheet the TV closed is let go as another opens.
  expect(await heard(tv)).toMatchObject({ name: 'subtitles', do: 'close' })
  expect(await heard(tv)).toMatchObject({ name: 'details', do: 'open' })
  tv.send({
    ...sheet,
    name: 'details',
    title: 'Detalhes',
    sections: [
      {
        title: 'Detalhes',
        facts: [{ value: '2015', kind: 'quiet', seal: '14' }],
      },
    ],
  })
  const details = panel.getByRole('dialog', { name: 'Detalhes' })
  await expect(details.getByRole('img', { name: /14/ })).toBeVisible()
  await expect(
    details.getByRole('link', { name: 'Ver mais detalhes' }),
  ).toHaveAttribute('href', '/filme/' + state.film)
  await details.getByRole('button', { name: 'Fechar' }).click()
  await expect(details).toBeHidden()
  expect(await heard(tv)).toMatchObject({ name: 'details', do: 'close' })

  tv.send({ ...state, playing: false, countdown: true, sample: 9 })
  await panel.getByRole('button', { name: 'Cancelar contagem' }).click()
  expect(await heard(tv)).toMatchObject({ type: 'cancel', sample: 9 })

  // The TV is remembered: no code in the second tab.
  const tab = await page.context().newPage()
  await tab.goto('/casas/casa-do-bruno?ajustes=tecnicos#tvs')
  await openRemote(tab)
  await expect(
    tab.getByRole('application', { name: 'Setas e OK da TV' }),
  ).toBeVisible()
  await expect(panel.getByRole('alert')).toContainText('Outra aba')
})

/** Ver na TV from Opções: says what the TV heard, and answers it. */
function sendsToTv(page: Page, video: Locator, tv: LiveDevice, info: TestInfo) {
  let times = 0
  const paused = () => video.evaluate((v: HTMLVideoElement) => v.paused)
  const send = async () => {
    const options = await openOptions(page)
    await expect(
      options.getByRole('button', { name: 'Ver na TV' }),
    ).toBeVisible()
    // The guide of the TVs is for when none is open (#4027).
    await expect(
      options.getByRole('link', { name: 'Finder na sua TV' }),
    ).toHaveCount(0)
    await snap(page, info, `ver-na-tv-opcoes-${++times}`)
    await options.getByRole('button', { name: 'Ver na TV' }).click()
    const title = await heard(tv)
    // Nothing moves here while the TV decides, so the place is one.
    expect(await paused()).toBe(true)
    const at = await video.evaluate((v: HTMLVideoElement) => v.currentTime)
    expect(title).toEqual({
      type: 'title',
      film: 'tt9000101',
      position: Math.round(at * 1000),
      chooser: 'bruno',
      controller: title.controller,
    })
    return (answer: string) =>
      tv.send({ type: 'title', controller: title.controller, answer })
  }
  return { paused, send }
}

test('the film goes on on the TV from here, and this player closes only once the TV has it (#3768)', async ({
  page,
  baseURL,
}, info) => {
  const tv = await connect(baseURL!, true)
  await openTv(tv, ['place'])
  tv.send({ type: 'screen', at: 'app' })
  // One code, and the TV remembers this browser.
  await controlledFromSite(tv, page)
  await keepPositionsInPage(page)
  const video = await startFilm(page, await filmPage(page))
  const { paused, send } = sendsToTv(page, video, tv, info)

  const refuse = await send()
  await expect(page.getByRole('dialog', { name: /^Esperando / })).toBeVisible()
  await snap(page, info, 'ver-na-tv-esperando')
  refuse('nobody')
  await expect(
    page.getByText('Na TV, escolha quem vai assistir e tente de novo.'),
  ).toBeVisible()
  await snap(page, info, 'ver-na-tv-recusado')
  await expect.poll(paused).toBe(false)

  // She gives up while the TV asks for the PIN there.
  const ask = await send()
  ask('asking')
  const asking = page.getByRole('dialog', { name: /Confirme na TV/ })
  await expect(asking).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(asking).toHaveCount(0)
  await expect.poll(paused).toBe(false)
  expect(await heard(tv)).toMatchObject({ type: 'left' })

  const accept = await send()
  accept('opening')
  await expect(video).toHaveCount(0)
  const pad = page.getByRole('application', { name: 'Setas e OK da TV' })
  await expect(pad).toBeFocused()
  tv.send({ type: 'viewing', attendees: ['bruno'] })
  tv.send({ type: 'screen', at: 'player' })
  tv.send({ ...film, film: 'tt9000101' })
  await expect(
    page.getByRole('button', { name: 'Fechar', exact: true }),
  ).toBeInViewport()
  await page.getByRole('button', { name: 'Pausar' }).click()
  expect(await heard(tv)).toMatchObject({ type: 'pause' })
  await snap(page, info, 'ver-na-tv-controle')
  await page.getByRole('button', { name: 'Fechar', exact: true }).click()
  // Fechar left the page: the focus is not lost with it.
  await expect(page.getByRole('button', { name: START })).toBeFocused()
  // The page let the TV go without giving it up: the film goes on there.
  const after: unknown[] = []
  for (;;) {
    const frame = await tv.next()
    after.push(frame.type)
    const remotes = frame.remotes as { connected: boolean }[] | undefined
    if (remotes?.every(({ connected }) => !connected)) break
  }
  expect(after).not.toContain('left')
})

test('an older TV starts where the server knows, and one that closes leaves the film here (#3768)', async ({
  page,
  baseURL,
}) => {
  const tv = await connect(baseURL!, true)
  await openTv(tv)
  await controlledFromSite(tv, page)
  await keepPositionsInPage(page)
  const video = await startFilm(page, await filmPage(page))
  tv.send({ type: 'viewing', attendees: ['bruno'] })
  tv.send({ type: 'screen', at: 'player' })
  tv.send(film)
  const options = await openOptions(page)
  await options.getByRole('button', { name: 'Ver na TV' }).click()
  await page.getByRole('button', { name: 'Substituir na TV' }).click()
  const replace = await heard(tv)
  expect(replace).toMatchObject({ type: 'replace', film: 'tt9000101' })
  expect(replace).not.toHaveProperty('position')
  tv.socket.close()
  await expect(page.getByText(/não respondeu/)).toBeVisible()
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.paused))
    .toBe(false)
  // No TV is open now.
  const now = await openOptions(page)
  await expect(now.getByRole('button', { name: 'Ver na TV' })).toHaveCount(0)
})

test('a title takes the place of one the TV still opens, and the tab that sent that one says so (#4921)', async ({
  page,
  baseURL,
}, info) => {
  const tv = await connect(baseURL!, true)
  await openTv(tv, ['place', 'replace'])
  tv.send({ type: 'screen', at: 'app' })
  await controlledFromSite(tv, page)
  tv.send({ type: 'idle' })
  await page.goto('/filme/tt9000102')
  await page.getByRole('button', { name: 'Assistir na TV' }).click()
  const first = await heard(tv)
  expect(first).toMatchObject({ type: 'title', film: 'tt9000102' })
  expect(first).not.toHaveProperty('replace')
  tv.send({ type: 'title', controller: first.controller, answer: 'opening' })
  await expect(
    page.getByRole('application', { name: 'Setas e OK da TV' }),
  ).toBeVisible()
  tv.send({ type: 'viewing', attendees: ['bruno'] })
  tv.send({ type: 'screen', at: 'player' })
  const opening = { type: 'idle', loading: { film: 'tt9000102' } }
  tv.send(opening)

  const tab = await page.context().newPage()
  await tab.goto('/filme/tt9000101')
  await tab.getByRole('button', { name: 'Assistir na TV' }).click()
  const replace = tab.getByRole('dialog', { name: /^Substituir o que/ })
  await expect(replace).toContainText('entra no lugar')
  await snapSizes(tab, info, 'substituir-abrindo')
  // The TV heard nothing of it yet.
  await replace.getByRole('button', { name: 'Substituir na TV' }).click()
  const second = await heard(tv)
  expect(second).toMatchObject({
    type: 'title',
    replace: true,
    film: 'tt9000101',
  })
  tv.send({
    type: 'replaced',
    controller: first.controller,
    film: 'tt9000102',
  })
  tv.send({ type: 'title', controller: second.controller, answer: 'opening' })
  await expect(
    page.getByText(/^O título que você mandou para a TV foi substituído/),
  ).toBeVisible()
  await snapSizes(page, info, 'substituido')
  await expect(tab.getByText(/foi substituído por outro/)).toHaveCount(0)
})

/** The remote of a TV that plays `title` for `attendees`, with Ver aqui. */
async function watchesOnTv(
  page: Page,
  tv: LiveDevice,
  title: object,
  attendees: string[],
) {
  await openTv(tv, ['here', 'options'])
  const { panel } = await controlledFromSite(tv, page)
  tv.send({ type: 'viewing', attendees })
  tv.send({ type: 'screen', at: 'player' })
  // It reports as it plays, and each report is good for one touch.
  let sample = 0
  const report = () => tv.send({ ...film, ...title, sample: ++sample })
  report()
  return {
    report,
    options: async (remote: Page | Locator = panel) => {
      await remote.getByRole('button', { name: 'Opções', exact: true }).click()
      const { controller } = await until(tv, 'panel')
      tv.send({
        type: 'panel',
        controller,
        name: 'options',
        title: 'Opções',
        sample: 1,
        sections: [
          { title: 'Opções', rows: [{ row: 0, label: 'Velocidade' }] },
        ],
      })
      const dialog = page.getByRole('dialog', { name: 'Opções' })
      await expect(
        dialog.getByRole('button', { name: 'Velocidade' }),
      ).toBeVisible()
      return dialog
    },
  }
}
/** The places this page asked the server to save. */
function savedPlaces(page: Page) {
  const places: Record<string, unknown>[] = []
  page.on('request', (request) => {
    if (!request.url().endsWith('/api/tv/posicao')) return
    const body = request.postDataJSON() as Record<string, unknown>
    if (body.position !== undefined) places.push(body)
  })
  return places
}
const at = (video: Locator) =>
  video.evaluate((v: HTMLVideoElement) => v.currentTime)
const stop = (video: Locator) =>
  video.evaluate((v: HTMLVideoElement) => v.pause())

test('the film comes from the TV to here, which closes it only once the picture is here (#3767)', async ({
  page,
  baseURL,
}, info) => {
  const tv = await connect(baseURL!, true)
  const places = savedPlaces(page)
  const { options } = await watchesOnTv(
    page,
    tv,
    { film: 'tt9000101', position: 21_000 },
    ['iara', 'bruno'],
  )
  // Nothing opens yet: the TV hears nothing, and goes on.
  const answer = await holdResolver(page)
  const dialog = await options()
  await snap(page, info, 'ver-aqui-opcoes')
  await dialog.getByRole('button', { name: 'Ver aqui' }).click()
  await expect(page).toHaveURL(/\/filme\/tt9000101/)
  const video = page.getByLabel('Reprodução do filme')
  await expect(page.locator('[data-playing]')).toBeVisible()
  await snap(page, info, 'ver-aqui-abrindo')
  expect(await heard(tv)).toMatchObject({ type: 'panel', do: 'close' })
  answer()

  const here = await heard(tv)
  expect(here).toEqual({
    type: 'here',
    film: 'tt9000101',
    controller: expect.any(String),
  })
  expect(await at(video)).toBeGreaterThanOrEqual(21)
  // The place is still the TV's: a pause here writes nothing.
  await stop(video)
  await expect
    .poll(() => video.evaluate((v) => (v as HTMLVideoElement).paused))
    .toBe(true)
  expect(places).toEqual([])
  const read = page.waitForResponse((r) => r.url().endsWith('/api/tv/posicao'))
  tv.send({ type: 'viewing', attendees: [] })
  tv.send({ type: 'here', controller: here.controller })
  await read
  await snap(page, info, 'ver-aqui-tocando')
  const saved = page.waitForRequest(
    (r) =>
      r.url().endsWith('/api/tv/posicao') &&
      r.postDataJSON().position !== undefined,
  )
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await stop(video)
  const place = (await saved).postDataJSON() as Record<string, unknown>
  expect(place).toMatchObject({ film: 'tt9000101', person: 'bruno' })
  // Hers alone: the others who watched keep the place of the TV.
  expect(place.attendees).toBeUndefined()
})

test('a film that does not open here stays on the TV, whose remote is in its place (#3767)', async ({
  page,
  baseURL,
}, info) => {
  const tv = await connect(baseURL!, true)
  const { options, report } = await watchesOnTv(
    page,
    tv,
    { film: 'tt9000101', position: 21_000 },
    ['iara'],
  )
  await page.route('**/api/tv/resolver', (route) =>
    route.fulfill({ status: 404, json: { error: 'no_source' } }),
  )
  const dialog = await options()
  await dialog.getByRole('button', { name: 'Ver aqui' }).click()
  // Iara watches there, and this is Bruno's profile.
  await expect(dialog.getByRole('status')).toContainText('fica no seu perfil')
  await snap(page, info, 'ver-aqui-pergunta')
  await dialog.getByRole('button', { name: 'Ver aqui no meu perfil' }).click()
  await expect(page).toHaveURL(/\/filme\/tt9000101/)
  const failed = page.getByRole('alert').first()
  await expect(failed).toBeVisible()
  expect(await heard(tv)).toMatchObject({ type: 'panel', do: 'close' })
  report()
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible()
  // The remote under it does not push what failed off the screen.
  await expect(failed).toBeInViewport()
  await page.getByRole('button', { name: 'Pausar' }).click()
  // The next thing the TV hears is the remote: never that the film is here.
  expect(await heard(tv)).toMatchObject({ type: 'pause' })
  await snap(page, info, 'ver-aqui-nao-abriu')
})

test('an episode comes from the TV into its place in the series page (#3767)', async ({
  page,
  baseURL,
}, info) => {
  const tv = await connect(baseURL!, true)
  // The TV hears of it at the second picture, which long.webm has at 10 s.
  await serveWholeEpisode(page, '720-episode.mkv')
  await keepPositionsInPage(page)
  const episode = { episodeId: 'tt9050733', season: 2, episode: 1 }
  const { options } = await watchesOnTv(
    page,
    tv,
    { film: 'tt9050703', ...episode, position: 12_000 },
    ['bruno'],
  )
  const dialog = await options()
  await dialog.getByRole('button', { name: 'Ver aqui' }).click()
  await expect(page).toHaveURL(/\/serie\/tt9050703#tt9050733$/)
  expect(await heard(tv)).toMatchObject({ type: 'panel', do: 'close' })
  expect(await heard(tv)).toMatchObject({
    type: 'here',
    film: 'tt9050703',
    ...episode,
  })
  const video = page.locator('video')
  expect(await at(video)).toBeGreaterThanOrEqual(12)
  await expect(video).toBeInViewport()
  await snap(page, info, 'ver-aqui-episodio')
})

test('a film goes to the TV from its page, which plays nothing here (#4023)', async ({
  page,
  baseURL,
}, info) => {
  let tv = await connect(baseURL!, true)
  await openTv(tv, ['place'])
  tv.send({ type: 'screen', at: 'app' })
  await controlledFromSite(tv, page)
  // With the TV closed, the pages are as they were.
  tv.socket.close()
  const send = page.getByRole('button', { name: 'Assistir na TV' })
  await page.goto('/serie/tt9050703')
  await page.getByRole('button', { name: 'Ir para a Temporada 2' }).click()
  await page.getByRole('button', { name: /^Mais sobre T2E1/ }).click()
  await expect(
    page.getByRole('dialog', { name: 'T2E1 · Linha Nova' }),
  ).toBeVisible()
  await expect(send).toHaveCount(0)
  await snapSizes(page, info, 'assistir-na-tv-serie-sem-tv')
  await filmPage(page)
  await expect(page.getByRole('button', { name: START })).toBeVisible()
  await expect(send).toHaveCount(0)
  await snapSizes(page, info, 'assistir-na-tv-sem-tv')

  tv = await again(tv)
  await openTv(tv, ['place'])
  tv.send({ type: 'screen', at: 'app' })
  await expect(send).toBeVisible()
  await snapSizes(page, info, 'assistir-na-tv-filme')
  await send.click()
  const title = await heard(tv)
  expect(title).toEqual({
    type: 'title',
    film: 'tt9000101',
    chooser: 'bruno',
    controller: title.controller,
  })
  const answer = (said: string) =>
    tv.send({ type: 'title', controller: title.controller, answer: said })
  answer('nobody')
  const refused = page.getByRole('dialog', { name: /escolha quem vai/ })
  await expect(refused).toBeVisible()
  await snapSizes(page, info, 'assistir-na-tv-recusado')
  await refused.getByRole('button', { name: 'Fechar' }).click()

  await send.click()
  expect(await heard(tv)).toMatchObject({ type: 'title', film: 'tt9000101' })
  answer('opening')
  tv.send({ type: 'viewing', attendees: ['bruno'] })
  tv.send({ type: 'screen', at: 'player' })
  tv.send({ ...film, film: 'tt9000101' })
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeInViewport()
  await expect(page.locator('video')).toHaveCount(0)
  await snapSizes(page, info, 'assistir-na-tv-controle')
  await page.getByRole('button', { name: 'Pausar' }).click()
  expect(await heard(tv)).toMatchObject({ type: 'pause' })
})

test('an episode goes to the TV from its menu, over what plays there, and comes back to its card (#4023)', async ({
  page,
  baseURL,
}, info) => {
  const tv = await connect(baseURL!, true)
  // The TV hears of it at the second picture, which long.webm has at 10 s.
  await serveWholeEpisode(page, '720-episode.mkv')
  await keepPositionsInPage(page)
  const { options, report } = await watchesOnTv(
    page,
    tv,
    { film: 'tt9000102' },
    ['bruno'],
  )
  await page.goto('/serie/tt9050703')
  const episode = {
    film: 'tt9050703',
    episodeId: 'tt9050733',
    season: 2,
    episode: 1,
  }
  const card = page.locator(`li[id="${episode.episodeId}"]`)
  // Not the next one, which the page's own button sends.
  await page.getByRole('button', { name: 'Ir para a Temporada 2' }).click()
  await card.getByRole('button', { name: /^Mais sobre/ }).click()
  const sheet = page.getByRole('dialog').filter({ hasText: 'Assistir na TV' })
  await expect(sheet).toBeVisible()
  await snapSizes(page, info, 'assistir-na-tv-episodio')
  report()
  await sheet.getByRole('button', { name: 'Assistir na TV' }).click()
  const replace = page.getByRole('dialog', { name: /^Substituir o que/ })
  await expect(replace).toContainText('entra no lugar')
  await snapSizes(page, info, 'assistir-na-tv-substituir')
  await replace.getByRole('button', { name: 'Substituir na TV' }).click()
  expect(await heard(tv)).toMatchObject({
    type: 'replace',
    ...episode,
  })
  let sample = 100
  const plays = () =>
    tv.send({ ...film, ...episode, generation: 2, sample: ++sample })
  plays()
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeInViewport()
  await snapSizes(page, info, 'assistir-na-tv-serie-controle')

  const dialog = await options(page)
  await dialog.getByRole('button', { name: 'Ver aqui' }).click()
  await expect(card.locator('[data-playing]')).toBeVisible()
  expect(await heard(tv)).toMatchObject({ type: 'panel', do: 'close' })
  expect(await heard(tv)).toMatchObject({ type: 'here', ...episode })
})

test('a browser is removed on the TV, and signing out of the site forgets it', async ({
  page,
  baseURL,
}) => {
  const tv = await connect(baseURL!, true)
  await openTv(tv)
  const { panel, pad } = await controlledFromSite(tv, page)
  const controls = (peer: LiveDevice) =>
    expect
      .poll(async () => (await until(peer, 'remotes')).remotes)
      .toMatchObject([{ name: 'Navegador de Bruno', connected: true }])
  await controls(tv)
  const reopened = await again(tv)
  const { remotes } = (await openTv(reopened)) as unknown as {
    remotes: { id: string }[]
  }
  // The TV that came back is taken again by itself.
  await controls(reopened)
  await expect(pad).toBeFocused()
  reopened.send({ type: 'forget', remote: remotes[0]!.id })
  await expect(panel.getByRole('alert')).toContainText('removeu')

  const { code } = await invite(reopened)
  await panel.getByLabel('Código da TV').fill(code)
  await page.keyboard.press('Enter')
  await expect(pad).toBeFocused()
  await page.request.post('/auth/logout', { headers: { origin: baseURL! } })
  await page.keyboard.press('ArrowUp')
  await expect(panel.getByRole('alert')).toContainText('não tem mais acesso')
  const last = await again(reopened)
  expect(await openTv(last)).toMatchObject({ remotes: [] })
})

test('the QR read by the camera of a phone offers the app, and connects nothing by itself', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const reply = await page.goto('/controle?codigo=ABCDEFGH')
  expect(reply!.headers()['referrer-policy']).toBe('no-referrer')
  await expect(
    page.getByRole('link', { name: 'Abrir no Finder' }),
  ).toHaveAttribute('href', 'finder://controle?codigo=ABCDEFGH')
  await snap(page, info, 'controle')
  await expect(page.getByText('ABCDEFGH')).toBeHidden()
  await page.getByText('Não consigo abrir o Finder').click()
  await expect(page.getByText('ABCDEFGH')).toBeVisible()
  await snap(page, info, 'controle-codigo')
  await page.goto('/controle?codigo=outra-coisa')
  await expect(page.getByRole('link', { name: 'Abrir no Finder' })).toHaveCount(
    0,
  )
})

test('with no TV open, the player leads to the guide and keeps the film at its place (#4027)', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await keepPositionsInPage(page)
  const video = await startFilm(page, await filmPage(page))
  const options = await openOptions(page)
  const way = options.getByRole('link', { name: 'Finder na sua TV' })
  await expect(way).toBeVisible()
  await expect(options.getByRole('button', { name: 'Ver na TV' })).toHaveCount(
    0,
  )
  await snap(page, info, 'player-guia')
  const opened = page.waitForEvent('popup')
  await way.click()
  const guide = await opened
  await expect(
    guide.getByRole('heading', { name: 'Finder na sua TV' }),
  ).toBeVisible()
  await expect(guide).toHaveURL(/\/na-tv$/)
  const place = () =>
    video.evaluate((v: HTMLVideoElement) => [v.paused, v.currentTime] as const)
  const [paused, at] = await place()
  expect(paused).toBe(true)
  expect(at).toBeGreaterThan(0)
  await guide.close()
  await expect(video).toBeVisible()
  expect(await place()).toEqual([true, at])
})
