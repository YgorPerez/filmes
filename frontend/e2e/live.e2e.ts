import type {
  APIRequestContext,
  Page,
  TestInfo,
  Locator,
} from '@playwright/test'
import { finderClient } from '@filmes/finder/client'
import { writeFileSync, rmSync } from 'node:fs'
import { liveController, type RemoteFrame } from '@filmes/finder/live'
import {
  pairTv,
  revokeTv,
  removeHouseholdMember,
  setProfilePin,
} from '@filmes/engine'
import {
  engineRun,
  engineRoot,
  expect,
  test,
  loginAsBruno,
  snap,
  pastSignUpStep,
} from './support'

test.describe.configure({ mode: 'default' })
test.skip(
  ({ isMobile }) => Boolean(isMobile),
  'These device grants and the server clock belong to one fixture run',
)
const household = 'casa-do-bruno'
async function device(origin: string, target: boolean) {
  const { deviceToken, id } = await engineRun((engine) =>
    engine.run(pairTv(household, target), { owner: 'bruno' }),
  )
  return connectDevice(origin, deviceToken, id)
}
async function connectDevice(origin: string, deviceToken: string, id: string) {
  // Node supports upgrade headers. The DOM constructor types only describe browser protocols.
  const options = { headers: { Authorization: 'Bearer ' + deviceToken } }
  const socket = new WebSocket(
    origin.replace(/^http/, 'ws') + '/api/tv/ao-vivo',
    options as unknown as string[],
  )
  const messages: Record<string, unknown>[] = []
  socket.onmessage = (e) =>
    messages.push(JSON.parse(String(e.data)) as Record<string, unknown>)
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => resolve()
    socket.onerror = () => reject(new Error('Upgrade failed'))
  })
  return {
    socket,
    headers: options.headers,
    reconnect: () => connectDevice(origin, deviceToken, id),
    id,
    send: (message: object) => socket.send(JSON.stringify(message)),
    async next() {
      await expect.poll(() => messages.length).toBeGreaterThan(0)
      return messages.shift()!
    },
  }
}

test('only a paired TV can host a viewing', async ({ baseURL }) => {
  const phone = await device(baseURL!, false)
  const tv = await device(baseURL!, true)
  try {
    for (const peer of [phone, tv])
      peer.send({ type: 'host', household, attendees: ['bruno'] })
    await expect.poll(() => phone.socket.readyState).toBe(WebSocket.CLOSED)
    expect(await tv.next()).toMatchObject({ type: 'hosting' })
  } finally {
    phone.socket.close()
    tv.socket.close()
  }
})

test('a phone needs its own approval and sees only actual TV reports', async ({
  baseURL,
}) => {
  const tv = await device(baseURL!, true)
  const phone = await device(baseURL!, false)
  const other = await device(baseURL!, false)
  try {
    tv.send({ type: 'host', household, attendees: ['bruno'] })
    const { id } = await tv.next()
    const state = {
      type: 'state',
      film: 'tt9000102',
      playing: true,
      position: 3100,
      duration: 60000,
      generation: 1,
      sample: 1,
    }
    tv.send({ ...state, url: 'private' })
    for (const peer of [phone, other])
      peer.send({ type: 'request', household, id, person: 'bruno' })
    const pending = await phone.next()
    expect(pending).toEqual({ type: 'waiting', controller: expect.any(String) })
    expect(await other.next()).toMatchObject({ type: 'waiting' })
    const requests = [await tv.next(), await tv.next()]
    expect(requests).toContainEqual({
      type: 'request',
      controller: pending.controller,
      label: 'Celular · bruno',
    })
    tv.send({ type: 'approve', controller: pending.controller })
    const approved = await phone.next()
    expect(approved).toEqual({ ...state, nonce: expect.any(String) })
    const command = { type: 'pause', nonce: approved.nonce }
    phone.send(command)
    expect(await tv.next()).toEqual({ type: 'pause', generation: 1, sample: 1 })
    phone.send(command)
    tv.send({ ...state, playing: false, sample: 2 })
    expect(await phone.next()).toMatchObject({ playing: false, sample: 2 })
    other.send(command)
    await expect.poll(() => other.socket.readyState).toBe(WebSocket.CLOSED)
    expect(await tv.next()).toMatchObject({ type: 'left' })
    tv.send({ type: 'disconnect', controller: pending.controller })
    await expect.poll(() => phone.socket.readyState).toBe(WebSocket.CLOSED)
  } finally {
    tv.socket.close()
    phone.socket.close()
    other.socket.close()
  }
})

test('Casa controls ask this TV and follow its actual position', async ({
  page,
  baseURL,
}, info) => {
  const tv = await device(baseURL!, true)
  try {
    const { panel, controller } = await castFromBrowser(tv, page, info)
    const state = {
      type: 'state',
      film: 'tt9000102',
      playing: true,
      position: 3100,
      duration: 60000,
      generation: 1,
      sample: 1,
    }
    tv.send(state)
    await panel.getByRole('button', { name: 'Pausar' }).click()
    expect(await tv.next()).toMatchObject({ type: 'pause' })
    tv.send({ ...state, playing: false, sample: 2 })
    await panel.getByRole('button', { name: 'Avançar 10 s' }).click()
    expect(await tv.next()).toMatchObject({ type: 'seek', position: 13100 })
    tv.send({ ...state, playing: false, position: 12500, sample: 3, source: 3 })
    await expect(panel).toContainText('0:12')
    await snap(page, info, 'remote', panel)
    await expect(panel).toContainText('Fonte 3')
    await panel.getByRole('button', { name: 'Reproduzir' }).click()
    expect(await tv.next()).toMatchObject({ type: 'play' })
    await replaceFromBrowser(tv, panel, page, info, state)
    const episode = await episodeControls(tv, panel, state)

    await replaceDuringCountdown(tv, panel, page, info, episode, controller)
    await page.request.post('/auth/logout', { headers: { origin: baseURL! } })
    tv.send({ ...state, sample: 6 })
    expect(await tv.next()).toMatchObject({ type: 'left' })
  } finally {
    tv.socket.close()
  }
})

async function castFromBrowser(tv: Receiver, page: Page, info: TestInfo) {
  tv.send({ type: 'host', household, attendees: ['iara'] })
  const { id } = await tv.next()
  await loginAsBruno(page)
  await page.goto('/casas/casa-do-bruno?ajustes=tecnicos#tvs')
  const panel = page.getByRole('region', { name: 'Aparelhos' })
  await panel
    .getByRole('button', {
      name: 'Controlar TV ' + String(id).slice(-4).toUpperCase(),
    })
    .click()
  const request = await tv.next()
  expect(request.label).toBe('Navegador · bruno')
  await expect(panel).toContainText(
    String(request.controller).slice(-4).toUpperCase(),
  )
  await expect(panel).toContainText(
    'Transmitir como Bruno · TV ' + String(id).slice(-4).toUpperCase(),
  )
  await snap(page, info, 'request', panel)
  tv.send({ type: 'approve', controller: request.controller })
  tv.send({ type: 'ready', generation: 0, sample: 1 })
  await panel.getByRole('button', { name: 'Escolher título' }).click()
  await panel.getByRole('searchbox').fill('Maré Baixa')
  await panel
    .getByRole('button', { name: 'Assistir na TV · Maré Baixa', exact: true })
    .click()
  expect(await tv.next()).toEqual({
    type: 'start',
    chooser: 'bruno',
    controller: request.controller,
    generation: 0,
    sample: 1,
    film: 'tt9000102',
  })

  return { panel, controller: request.controller }
}

async function replaceDuringCountdown(
  tv: Receiver,
  panel: Locator,
  page: Page,
  info: TestInfo,
  episode: Awaited<ReturnType<typeof episodeControls>>,
  controller: unknown,
) {
  const ended = { ...episode, playing: false, position: 60000 }
  tv.send({ ...ended, countdown: true, sample: 4 })
  const cancel = panel.getByRole('button', {
    name: 'Cancelar contagem',
    exact: true,
  })
  await expect(cancel).toBeVisible()
  await snap(page, info, 'remote-countdown', panel)
  await cancel.click()
  expect(await tv.next()).toEqual({
    type: 'cancel',
    generation: 2,
    sample: 4,
  })
  tv.send({ ...ended, countdown: false, sample: 5 })
  await expect(cancel).toHaveCount(0)
  await panel.getByRole('button', { name: 'Próximo episódio' }).click()
  expect(await tv.next()).toEqual({ type: 'next', generation: 2, sample: 5 })
  tv.send({ ...episode, generation: 3, sample: 1 })
  await panel.getByRole('button', { name: 'Escolher título' }).click()
  await panel.getByRole('searchbox').fill('Maré Baixa')
  await panel
    .getByRole('button', { name: /Assistir na TV · Maré Baixa/ })
    .click()
  await expect(
    panel.getByRole('button', { name: 'Substituir na TV' }),
  ).toBeVisible()
  tv.send({ ...ended, generation: 3, countdown: true, sample: 2 })
  await expect(cancel).toBeVisible()
  await panel.getByRole('button', { name: 'Substituir na TV' }).click()
  expect(await tv.next()).toEqual({
    type: 'replace',
    chooser: 'bruno',
    controller,
    film: 'tt9000102',
    generation: 3,
    sample: 2,
  })
}

test('the Dono identifies a receiving TV when approving its pairing', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const response = await page.request.post('/api/tv/codigo', {
    headers: { 'X-Finder-Device': 'android-tv' },
  })
  const { url, pollToken } = (await response.json()) as {
    url: string
    pollToken: string
  }
  await page.goto(url)
  await page.getByRole('combobox', { name: 'Casa' }).selectOption(household)
  await page
    .getByRole('checkbox', { name: 'É uma Android TV ou Fire TV Stick' })
    .check()
  await snap(page, info, 'pair')
  await page.getByRole('button', { name: 'Conectar TV' }).click()
  await expect(page.getByText('TV conectada.')).toBeVisible()
  const grant = await page.request.post('/api/tv/token', {
    headers: { authorization: 'Bearer ' + pollToken },
  })
  const { deviceToken } = (await grant.json()) as { deviceToken: string }
  const profiles = await page.request.get('/api/tv/perfis', {
    headers: { authorization: 'Bearer ' + deviceToken },
  })
  expect(await profiles.json()).toMatchObject({ target: true })
})

test('a viewing survives a title change but never carries approval through expiry or revocation', async ({
  baseURL,
}) => {
  const tv = await device(baseURL!, true)
  const clock = engineRoot() + '/advance-clock'
  const state = {
    type: 'state',
    film: 'tt9000102',
    playing: false,
    position: 0,
    duration: 60000,
    generation: 1,
    sample: 1,
  }
  tv.send({ type: 'host', household, attendees: ['bruno'] })
  const { id } = await tv.next()
  async function approve() {
    const phone = await device(baseURL!, false)
    phone.send({ type: 'request', person: 'bruno', household, id })
    const { controller } = await tv.next()
    await phone.next()
    tv.send({ type: 'approve', controller })
    return phone
  }
  try {
    const phone = await approve()
    tv.send(state)
    expect(await phone.next()).toMatchObject(state)
    tv.send({ ...state, generation: 2, film: 'tt0000001' })
    expect(await phone.next()).toMatchObject({ film: 'tt0000001' })
    writeFileSync(clock, '')
    tv.send({ ...state, generation: 2, sample: 2 })
    await expect.poll(() => phone.socket.readyState).toBe(WebSocket.CLOSED)
    expect(await tv.next()).toMatchObject({ type: 'left' })
    rmSync(clock)
    const next = await approve()
    tv.send({ ...state, generation: 3 })
    await next.next()
    await engineRun((engine) =>
      engine.run(revokeTv(household, next.id), { owner: 'bruno' }),
    )
    tv.send({ ...state, generation: 3, sample: 2 })
    await expect.poll(() => next.socket.readyState).toBe(WebSocket.CLOSED)
  } finally {
    rmSync(clock, { force: true })
    tv.socket.close()
  }
})

async function expectFreshApproval(
  tv: Awaited<ReturnType<typeof device>>,
  phone: Awaited<ReturnType<typeof device>>,
  id: unknown,
) {
  const replacement = await tv.reconnect()
  try {
    replacement.send({
      type: 'host',
      household,
      attendees: ['bruno', 'iara'],
    })
    expect(await replacement.next()).toMatchObject({ type: 'hosting', id })
    await expect.poll(() => phone.socket.readyState).toBe(WebSocket.CLOSED)
    const returning = await phone.reconnect()
    try {
      returning.send({ type: 'request', person: 'bruno', household, id })
      const waiting = await returning.next()
      expect(waiting.type).toBe('waiting')
      expect(await replacement.next()).toMatchObject({
        type: 'request',
        controller: waiting.controller,
      })
      replacement.send({ type: 'ready', generation: 1, sample: 1 })
      replacement.send({ type: 'approve', controller: waiting.controller })
      expect(await returning.next()).toMatchObject({
        type: 'ready',
        nonce: expect.any(String),
      })
    } finally {
      returning.socket.close()
    }
  } finally {
    replacement.socket.close()
  }
}

test('direct requests cannot cross Casas or change viewers while approved', async ({
  baseURL,
  request,
}) => {
  const tv = await device(baseURL!, true)
  const phone = await device(baseURL!, false)
  const outsider = await device(baseURL!, false)
  try {
    tv.send({ type: 'host', household, attendees: ['bruno'] })
    const { id } = await tv.next()
    outsider.send({
      type: 'request',
      person: 'bruno',
      household: 'outra-casa',
      id,
    })
    await expect.poll(() => outsider.socket.readyState).toBe(WebSocket.CLOSED)
    phone.send({ type: 'request', person: 'bruno', household, id })
    const { controller } = await tv.next()
    await phone.next()
    tv.send({ type: 'ready', generation: 1, sample: 1 })
    tv.send({ type: 'approve', controller })
    const ready = await phone.next()
    expect(ready).toMatchObject({ type: 'ready', nonce: expect.any(String) })
    for (const { headers } of [phone, tv]) {
      const denied = await request.post(baseURL! + '/api/tv/administrar', {
        headers,
        data: { action: 'tirar', person: 'iara', proof: ready.nonce },
      })
      expect(denied.status()).toBe(403)
    }
    await expectFreshApproval(tv, phone, id)
  } finally {
    tv.socket.close()
    phone.socket.close()
    outsider.socket.close()
  }
})

// Chrome drives a real media element as the receiver on CI. Android's
// MediaPlayer and encrypted store have their own native tests.
test('the phone starts a shelf film, only the confirmed chooser resumes in Chrome', async ({
  baseURL,
  page,
}, info) => {
  const tv = await device(baseURL!, true)
  const phone = await device(baseURL!, false)
  const remote = liveController(phone.send)
  const client = finderClient(async (path, data) => {
    const result = await page.request.post('/api/tv/' + path, {
      headers: phone.headers,
      data,
    })
    return result.json()
  })
  const shelf = await client.shelf('bruno')
  const selected = shelf!.films[0]!
  const film = selected.id
  const receiver = await page.context().newPage()

  const context = { tv, phone, remote, page, info, receiver, film, client }
  try {
    const source = await startCast(context)
    const checkpoint = await chooserCheckpoint(context, source)
    const playback = chromePlayback(context)
    await controlReceiver(context, playback, source.url, checkpoint.position)
    await saveFromTv(
      context,
      playback,
      source.viewer,
      checkpoint.revisions,
      shelf!.title,
      selected.title,
    )
    await checkViewers(context, checkpoint.paused)
    const video = await resumeInChrome(page, info)
    await recoverOffline(page, video)
    await continueFromHome(context, video, selected.title)
  } finally {
    await receiver.close()
    tv.socket.close()
    phone.socket.close()
  }
})

type CastContext = {
  tv: Receiver
  phone: Receiver
  remote: ReturnType<typeof liveController>
  page: Page
  info: TestInfo
  receiver: Page
  film: string
  client: ReturnType<typeof finderClient>
}
function chromePlayback({ receiver, film, tv, remote, phone }: CastContext) {
  let sample = 0
  const report = async () => {
    const state = await receiver
      .locator('video')
      .evaluate((video: HTMLVideoElement) => ({
        position: Math.round(video.currentTime * 1000),
        duration: Math.round(video.duration * 1000),
        playing: !video.paused,
      }))
    tv.send({
      type: 'state',
      generation: 1,
      sample: ++sample,
      film,
      ...state,
    })
    remote.receive((await phone.next()) as RemoteFrame)
  }
  const execute = async () => {
    const command = await tv.next()
    await receiver
      .locator('video')
      .evaluate(async (video: HTMLVideoElement, frame) => {
        if (frame.type === 'play') await video.play()
        else if (frame.type === 'pause') video.pause()
        else if (frame.type === 'seek')
          await new Promise<void>((resolve) => {
            video.onseeked = () => resolve()
            video.currentTime = Number(frame.position) / 1000
          })
      }, command)
    await report()
  }

  return { report, execute }
}
async function startCast({ tv, phone, remote, film, page }: CastContext) {
  const attendees = ['iara']
  tv.send({ type: 'host', household, attendees })
  const { id } = await tv.next()
  phone.send({ type: 'list', household, person: 'bruno' })
  expect(await phone.next()).toMatchObject({ ids: [id] })
  phone.send({ type: 'request', household, id, person: 'bruno' })
  const { controller } = await tv.next()
  await phone.next()
  tv.send({ type: 'approve', controller })
  tv.send({ type: 'ready', generation: 0, sample: 1 })
  remote.receive((await phone.next()) as RemoteFrame)
  remote.cast({ film })
  const start = await tv.next()
  expect(start).toMatchObject({
    type: 'start',
    film,
    chooser: 'bruno',
    controller,
  })
  const viewer = [start.chooser]
  const source = await page.request.post('/api/tv/resolver', {
    headers: tv.headers,
    data: {
      household,
      attendees: [...attendees, ...viewer],
      film: start.film,
      chooser: start.chooser,
    },
  })
  expect(source.status()).toBe(200)
  const { url } = (await source.json()) as { url: string }

  return { attendees, viewer, chooser: start.chooser, url }
}
async function chooserCheckpoint(
  { page, info, film, phone, tv }: CastContext,
  { attendees, viewer, chooser, url }: Awaited<ReturnType<typeof startCast>>,
) {
  await loginAsBruno(page)
  await snap(page, info, 'before-continue')
  const phonePosition = await page.evaluate(async (src) => {
    const video = document.createElement('video')
    video.muted = true
    video.src = src
    await video.play()
    video.pause()
    await new Promise<void>((resolve) => {
      video.onseeked = () => resolve()
      video.currentTime = 7
    })
    return Math.round(video.currentTime * 1000)
  }, url)
  const paused = {
    attendees: ['bruno'],
    film,
    position: phonePosition,
    revisions: [0],
  }
  expect(
    (
      await page.request.post('/api/tv/posicao', {
        headers: phone.headers,
        data: paused,
      })
    ).ok(),
  ).toBe(true)
  const original = await page.request.post('/api/tv/posicao', {
    headers: tv.headers,
    data: { attendees, film, position: 3000, revisions: [0] },
  })
  expect(original.ok()).toBe(true)
  const checkpoint = await page.request.post('/api/tv/posicao', {
    headers: tv.headers,
    data: { attendees: viewer, film, chooser },
  })
  const { position, revisions } = (await checkpoint.json()) as {
    position: number
    revisions: number[]
  }
  expect(position).toBe(7000)
  expect(revisions).toEqual([1])
  const absent = await page.request.post('/api/tv/posicao', {
    headers: tv.headers,
    data: { attendees, film, chooser: 'teo' },
  })
  expect(absent.status()).toBe(400)

  return { paused, position, revisions }
}
async function controlReceiver(
  { receiver, remote }: CastContext,
  { execute, report }: ReturnType<typeof chromePlayback>,
  url: string,
  position: number,
) {
  await receiver.setContent('<video muted></video>')
  await receiver.locator('video').evaluate(
    async (video: HTMLVideoElement, { url, position }) => {
      video.src = url
      video.currentTime = position / 1000
      await video.play()
    },
    { url, position },
  )
  await report()
  expect(remote.state()?.position).toBeGreaterThanOrEqual(7000)
  expect(remote.state()?.playing).toBe(true)
  remote.command(remote.state(), 'pause')
  await execute()
  expect(remote.state()?.playing).toBe(false)
  remote.command(remote.state(), 'play')
  await execute()
  expect(remote.state()?.playing).toBe(true)
  remote.command(remote.state(), 'pause')
  await execute()
  expect(remote.state()?.playing).toBe(false)
  remote.command(remote.state(), 'seek', 15000)
  await execute()
  expect(remote.state()?.position).toBe(15000)
}
async function saveFromTv(
  { page, info, tv, film, phone, remote, receiver }: CastContext,
  { report, execute }: ReturnType<typeof chromePlayback>,
  viewer: unknown[],
  revisions: number[],
  shelfTitle: string,
  title: string,
) {
  const shelfPage = await page.goto('/prateleiras/para-voce')
  expect(await shelfPage!.text()).toContain('/filme/' + film)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    shelfTitle,
  )
  await snap(page, info, 'shelf')
  await page.goto('/filme/' + film)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(title)
  await snap(page, info, 'before-resume')
  // Navigation and screenshots may outlive a controller sample.
  await report()
  const saved = await page.request.post('/api/tv/posicao', {
    headers: tv.headers,
    data: {
      attendees: viewer,
      revisions,
      film,
      position: remote.state()?.position,
    },
  })
  expect(saved.status()).toBe(200)
  remote.command(remote.state(), 'play')
  await execute()
  phone.socket.close()
  expect(await tv.next()).toMatchObject({ type: 'left' })
  await receiver.close()
}
async function checkViewers(
  { page, phone, film, client }: CastContext,
  paused: object,
) {
  expect(
    (
      await page.request.post('/api/tv/posicao', {
        headers: phone.headers,
        data: paused,
      })
    ).ok(),
  ).toBe(false)
  const sender = await page.request.post('/api/tv/posicao', {
    headers: phone.headers,
    data: { attendees: ['teo'], film },
  })
  expect(await sender.json()).toMatchObject({ position: 0, revisions: [0] })
  expect((await client.shelf('iara'))?.unfinished).toMatchObject([
    { id: film, position: 3000 },
  ])
  expect((await client.shelf('bruno'))?.unfinished).toMatchObject([
    { id: film, position: 15000 },
  ])
}
async function resumeInChrome(page: Page, info: TestInfo) {
  await page.reload()
  await expect(
    page.getByRole('button', { name: 'Continuar de 0:15' }),
  ).toBeVisible()
  const resume = page.getByRole('button', { name: 'Continuar de 0:15' })
  await snap(page, info, 'after-resume')
  await resume.click()
  const video = page.locator('video[aria-label="Reprodução do filme"]')
  await expect
    .poll(() =>
      video.evaluate((v: HTMLVideoElement) => (v.paused ? 0 : v.currentTime)),
    )
    .toBeGreaterThanOrEqual(15)
  expect(
    await video.evaluate((v: HTMLVideoElement) => v.currentTime),
  ).toBeLessThan(20)
  await snap(page, info, 'resumed', video)

  return video
}
async function recoverOffline(page: Page, video: Locator) {
  const path = '/api/tv/posicao'
  await page.context().setOffline(true)
  const failed = page.waitForEvent('requestfailed', (req) =>
    req.url().endsWith(path),
  )
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await failed
  await page.context().setOffline(false)
  const recovered = page.waitForResponse((res) => res.url().endsWith(path))
  await video.evaluate((v: HTMLVideoElement) => {
    v.currentTime = 21
  })
  expect((await recovered).ok()).toBe(true)
  await video.evaluate(async (v: HTMLVideoElement) => {
    await v.play()
  })
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(22)
  await page.goto('/')
}
async function continueFromHome(
  { page, info, client, film }: CastContext,
  video: Locator,
  title: string,
) {
  const persisted = async () =>
    (await client.shelf('bruno'))?.unfinished?.find(
      (entry) => entry.id === film,
    )?.position
  await expect.poll(persisted).toBeGreaterThan(22000)
  const last = (await persisted())!
  await page.reload()
  await snap(page, info, 'after-continue')
  // The Finder's row (#2027): the card says the title and how much she saw.
  const link = page
    .getByRole('region', { name: 'Continuar assistindo' })
    .getByRole('link', { name: title })
  // The card resumes directly at the checkpoint saved on leaving the player.
  await expect(link).toHaveAttribute('href', '/filme/' + film + '#continuar')
  await link.click()
  await expect
    .poll(() =>
      video.evaluate((v: HTMLVideoElement) =>
        v.paused ? 0 : v.currentTime * 1000,
      ),
    )
    .toBeGreaterThan(last)
  await page
    .getByRole('navigation', { name: 'Principal' })
    .getByRole('link', { name: 'Início', exact: true })
    .click()
  await expect.poll(persisted).toBeGreaterThan(last)
}
test('reconnecting refreshes the actual state and cannot replay an old command', async ({
  baseURL,
}) => {
  const tv = await device(baseURL!, true)
  const phone = await device(baseURL!, false)
  const request = { type: 'request', household, id: tv.id, person: 'bruno' }
  const state = {
    type: 'state',
    film: 'tt9000102',
    playing: true,
    position: 2500,
    duration: 60000,
    generation: 1,
    sample: 1,
  }
  try {
    tv.send({ type: 'host', household, attendees: ['bruno'] })
    await tv.next()
    phone.send(request)
    const { controller } = await tv.next()
    await phone.next()
    tv.send({ type: 'approve', controller })
    tv.send(state)
    const old = await phone.next()
    phone.socket.close()
    expect(await tv.next()).toMatchObject({ type: 'left' })
    const fresh = await phone.reconnect()
    try {
      tv.send({ ...state, sample: 2, position: 4000 })
      fresh.send(request)
      const approval = await tv.next()
      expect(await fresh.next()).toMatchObject({ type: 'waiting' })
      tv.send({ type: 'approve', controller: approval.controller })
      const report = await fresh.next()
      expect(report.position).toBe(4000)
      fresh.send({ type: 'pause', nonce: old.nonce })
      fresh.send({ type: 'seek', position: 12000, nonce: report.nonce })
      expect(await tv.next()).toEqual({
        type: 'seek',
        position: 12000,
        generation: 1,
        sample: 2,
      })
    } finally {
      fresh.socket.close()
    }
  } finally {
    tv.socket.close()
    phone.socket.close()
  }
})

test('removing a controller profile from the Casa ends its access before the next command', async ({
  baseURL,
}) => {
  const tv = await device(baseURL!, true)
  const phone = await device(baseURL!, false)
  try {
    tv.send({ type: 'host', household, attendees: ['bruno'] })
    await tv.next()
    phone.send({ type: 'request', household, id: tv.id, person: 'teo' })
    const { controller } = await tv.next()
    await phone.next()
    tv.send({ type: 'approve', controller })
    tv.send({
      type: 'state',
      film: 'tt9000102',
      generation: 1,
      sample: 1,
      position: 0,
      duration: 60000,
      playing: true,
    })
    const { nonce } = await phone.next()
    await engineRun((engine) =>
      engine.run(removeHouseholdMember({ household, person: 'teo' }), {
        owner: 'bruno',
      }),
    )
    phone.send({ type: 'pause', nonce })
    expect(await tv.next()).toEqual({ type: 'left', controller })
  } finally {
    tv.socket.close()
    phone.socket.close()
  }
})

test('the approved phone starts a film with its verified chooser', async ({
  baseURL,
}) => {
  const tv = await device(baseURL!, true)
  const phone = await device(baseURL!, false)
  const remote = liveController(phone.send)
  try {
    tv.send({ type: 'host', household, attendees: ['bruno'] })
    const { id } = await tv.next()
    phone.send({ type: 'request', household, id, person: 'iara' })
    const { controller } = await tv.next()
    await phone.next()
    tv.send({ type: 'approve', controller })
    tv.send({ type: 'ready', generation: 0, sample: 1 })
    remote.receive((await phone.next()) as RemoteFrame)
    remote.cast({ film: 'tt9000102' })
    expect(await tv.next()).toEqual({
      type: 'start',
      chooser: 'iara',
      controller,
      film: 'tt9000102',
      generation: 0,
      sample: 1,
    })
    phone.socket.close()
    expect(await tv.next()).toEqual({ type: 'left', controller })
  } finally {
    tv.socket.close()
    phone.socket.close()
  }
})

test('a phone signs in with Google and chooses a Casa on the same device', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const response = await page.request.post('/api/tv/codigo', {
    headers: { 'X-Finder-Device': 'android-phone' },
  })
  const { url, code, pollToken } = (await response.json()) as {
    url: string
    code: string
    pollToken: string
  }
  await page.goto(url)
  await page.getByRole('link', { name: 'Entrar com Google' }).click()
  await page.getByLabel('E-mail').fill('bruno@example.org')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await pastSignUpStep(page)
  await page.getByRole('combobox', { name: 'Casa' }).selectOption(household)
  await snap(page, info, 'phone-casa')
  await expect(page.getByLabel('Código do celular')).toHaveValue(code)
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  await page.getByRole('button', { name: 'Conectar celular' }).click()
  await expect(page.getByText('Celular conectado.')).toBeVisible()
  await expect(page.getByText('Volte ao app Finder.')).toBeVisible()
  const grant = await page.request.post('/api/tv/token', {
    headers: { authorization: 'Bearer ' + pollToken },
  })
  const { deviceToken } = (await grant.json()) as { deviceToken: string }
  const headers = { authorization: 'Bearer ' + deviceToken }
  const profiles = await page.request.get('/api/tv/perfis', { headers })
  expect(await profiles.json()).toMatchObject({
    household,
    target: false,
    profiles: expect.arrayContaining([
      expect.objectContaining({ person: 'bruno' }),
    ]),
  })
  await expectPhonePlayback(page.request, headers)
})

async function expectPhonePlayback(
  request: APIRequestContext,
  headers: { authorization: string },
) {
  const client = finderClient(async (path, data) => {
    const result = await request.post('/api/tv/' + path, { headers, data })
    return result.json()
  })
  const shelf = await client.shelf('bruno')
  const film = shelf?.films[0]?.id
  expect(film).toBeDefined()
  const source = await request.post('/api/tv/resolver', {
    headers,
    data: {
      household,
      attendees: ['bruno'],
      film,
      qualities: true,
      sources: true,
      resolution: 96,
    },
  })
  expect(source.status()).toBe(200)
  const playback = (await source.json()) as { url: string }
  expect(playback).toMatchObject({
    qualities: [48, 96],
    sources: [1, 2],
    next: 2,
    resolution: 96,
  })
  const clip = await request.get(playback.url, {
    headers: { Range: 'bytes=0-99' },
  })
  expect(clip.status()).toBe(206)
}

test('a PIN blocks both hosting and controlling a viewing with a paired bearer', async ({
  page,
  baseURL,
}) => {
  await loginAsBruno(page)
  const protect = (pin: string | null) =>
    engineRun((engine) =>
      engine.run(setProfilePin('bruno', pin), { owner: 'bruno' }),
    )
  await protect('0042')
  const tv = await device(baseURL!, true)
  const phone = await device(baseURL!, false)
  const other = await device(baseURL!, true)
  try {
    tv.send({ type: 'host', household, attendees: ['bruno', 'iara'] })
    await expect.poll(() => tv.socket.readyState).toBe(WebSocket.CLOSED)
    other.send({ type: 'host', household, attendees: ['iara'] })
    const { id } = await other.next()
    phone.send({ type: 'request', household, id, person: 'bruno' })
    await expect.poll(() => phone.socket.readyState).toBe(WebSocket.CLOSED)
  } finally {
    tv.socket.close()
    phone.socket.close()
    other.socket.close()
    await protect(null)
  }
})

test('two approved senders share one decision per TV sample including the next episode offer', async ({
  baseURL,
}) => {
  const tv = await device(baseURL!, true)
  const phones = [await device(baseURL!, false), await device(baseURL!, false)]
  try {
    tv.send({ type: 'host', household, attendees: ['iara'] })
    const { id } = await tv.next()
    for (const phone of phones) {
      phone.send({ type: 'request', household, id, person: 'bruno' })
      const { controller } = await tv.next()
      await phone.next()
      tv.send({ type: 'approve', controller })
    }
    const state = {
      type: 'state',
      film: 'tt9050703',
      episodeId: 'tt9050732',
      season: 1,
      episode: 2,
      position: 60000,
      duration: 60000,
      generation: 3,
      playing: false,
      countdown: true,
    }
    tv.send({ ...state, sample: 1 })
    const first = await phones[0].next()
    const second = await phones[1].next()
    expect(first).toMatchObject({ ...state, sample: 1 })
    phones[0].send({ type: 'next', nonce: first.nonce })
    expect(await tv.next()).toEqual({ type: 'next', sample: 1, generation: 3 })
    phones[1].send({ type: 'next', nonce: second.nonce })
    tv.send({
      ...state,
      generation: 4,
      sample: 1,
      episodeId: 'tt9050733',
      season: 2,
      episode: 1,
    })
    const newer = await phones[1].next()
    phones[1].send({
      type: 'replace',
      film: 'tt9000102',
      nonce: newer.nonce,
      attendees: ['teo'],
      chooser: 'teo',
    })
    expect(await tv.next()).toEqual({
      type: 'replace',
      chooser: 'bruno',
      controller: expect.any(String),
      film: 'tt9000102',
      sample: 1,
      generation: 4,
    })
  } finally {
    tv.socket.close()
    for (const phone of phones) phone.socket.close()
  }
})

type Receiver = Awaited<ReturnType<typeof device>>
async function replaceFromBrowser(
  tv: Receiver,
  panel: Locator,
  page: Page,
  info: TestInfo,
  state: object,
) {
  tv.send({
    ...state,
    sample: 4,
    sources: [1, 2],
    source: 1,
    audio: [1, 2],
    selectedAudio: 1,
    subtitles: [1],
    selectedSubtitles: 0,
  })
  await panel.getByRole('button', { name: 'Escolher título' }).click()
  await panel.getByRole('searchbox').fill('Linha Nova')
  const cast = panel.getByRole('button', { name: /Estação Norte · T2E1/ })
  await snap(page, info, 'browse', panel)
  await cast.click()
  await snap(page, info, 'confirm', panel)
  await panel.getByRole('button', { name: 'Cancelar' }).click()
  await panel.getByRole('button', { name: 'Áudio 2' }).click()
  expect(await tv.next()).toEqual({
    type: 'audio',
    value: 2,
    generation: 1,
    sample: 4,
  })
  tv.send({ ...state, sample: 5, audio: [1, 2], selectedAudio: 2 })
  await cast.click()
  await panel.getByRole('button', { name: 'Substituir na TV' }).click()
  expect(await tv.next()).toEqual({
    type: 'replace',
    chooser: 'bruno',
    controller: expect.any(String),
    film: 'tt9050703',
    season: 2,
    episode: 1,
    episodeId: 'tt9050733',
    generation: 1,
    sample: 5,
  })
}
async function episodeControls(tv: Receiver, panel: Locator, state: object) {
  const episode = {
    ...state,
    film: 'tt9050703',
    generation: 2,
    season: 2,
    episode: 1,
    episodeId: 'tt9050733',
    source: 1,
    sources: [1, 2],
    subtitles: [1],
    selectedSubtitles: 0,
  }
  tv.send(episode)
  await panel.getByRole('button', { name: 'Legenda 1' }).click()
  expect(await tv.next()).toEqual({
    type: 'subtitles',
    generation: 2,
    sample: 1,
    value: 1,
  })
  tv.send({ ...episode, sample: 2, selectedSubtitles: 1 })
  await expect(panel).toContainText('Legenda 1 · atual')
  await panel.getByRole('button', { name: 'Fonte 2' }).click()
  expect(await tv.next()).toEqual({
    type: 'source',
    generation: 2,
    sample: 2,
    value: 2,
  })
  return episode
}
