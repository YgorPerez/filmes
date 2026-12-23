// The phones a TV remembers (#3035), over raw sockets: one scan connects, and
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
import { rmSync, writeFileSync } from 'node:fs'
import {
  connectDevice,
  device,
  household,
  type LiveDevice,
} from './live-device'
import { endOwnServers, startServer } from './own-server'
import {
  engineRoot,
  engineRun,
  expect,
  loginAsBruno,
  snap,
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
async function openTv(tv: LiveDevice) {
  tv.send({ type: 'open', household })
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
  /** What the TV hears next, besides its list of phones. */
  const heard = async () => {
    for (;;) {
      const frame = await tv.next()
      if (frame.type !== 'remotes') return frame
    }
  }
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
    expect(await heard()).toEqual(sent)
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

test('leaving the Casa and disconnecting the TV end the connections with nothing sent', async ({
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
  // The server checks what is open every 15 s.
  await expect.poll(phone.closeCode, { timeout: 25_000 }).toBeDefined()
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
  await page.goto('/controle?codigo=outra-coisa')
  await expect(page.getByRole('link', { name: 'Abrir no Finder' })).toHaveCount(
    0,
  )
})
