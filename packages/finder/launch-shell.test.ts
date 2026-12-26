import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  friendsExpected,
  launchMemory,
  nextLaunch,
  phoneShell,
} from './launch-shell.ts'
import {
  authorizedPages,
  type PageStore,
  type SavedPage,
} from './page-cache.ts'

function files() {
  const pages = new Map<string, SavedPage>()
  return {
    pages,
    read: async (key) => pages.get(key) ?? null,
    write: async (key, page) => void pages.set(key, page),
    clear: async (prefix) => {
      for (const key of pages.keys())
        if (key.startsWith(prefix)) pages.delete(key)
    },
    forgetPerson: async () => undefined,
  } satisfies PageStore & { pages: typeof pages }
}

const start = { kind: 'start' }
const none = { screen: start, shell: false, tab: false }

void test('the shell stands still from the first frame of a launch like the last one, and lives once it is known whose it is', () => {
  assert.equal(phoneShell({ ...none, launching: {} }), 'still')
  assert.equal(
    phoneShell({ screen: start, shell: true, tab: true, launching: {} }),
    'live',
  )
})

void test('no shell is expected with nothing kept, on the login, on the picker nor on a change of profile', () => {
  assert.equal(phoneShell({ ...none, launching: null }), undefined)
  assert.equal(phoneShell({ ...none, launching: undefined }), undefined)
  for (const screen of [
    { kind: 'login' },
    { kind: 'profiles' },
    { kind: 'start', switching: true },
  ])
    assert.equal(phoneShell({ ...none, screen, launching: {} }), undefined)
})

void test('a launch expects Amigos only where the last one was as her own Conta (#3671)', () => {
  const tabs = (asOwn?: boolean, online = true) =>
    friendsExpected({
      screen: start,
      launching:
        asOwn === undefined ? {} : { viewer: { person: 'bruno', asOwn } },
      online,
    })
  assert.equal(tabs(true), true)
  assert.equal(tabs(false), false)
  assert.equal(tabs(), true)
  assert.equal(tabs(true, false), false)
})

void test('a launch in her shell is what the next one expects, until one opens elsewhere', async () => {
  const store = files()
  const first = launchMemory(store)
  assert.equal(await first.ready, null)
  first.keep({ face: { name: 'Bruno' } })
  const next = launchMemory(store)
  assert.equal(next.known(), undefined)
  await next.ready
  assert.deepEqual(next.known(), { face: { name: 'Bruno' } })
  next.keep(null)
  assert.equal(await launchMemory(store).ready, null)
})

void test('the first launch after the update reads what the app before it kept (#3671)', async () => {
  const viewer = { person: 'bruno', asOwn: true }
  const launchOf = async (page: unknown) => {
    const store = files()
    launchMemory(store).keep({})
    for (const key of store.pages.keys())
      store.pages.set(key, { page, savedAt: '2026-12-26T12:00:00.000Z' })
    return launchMemory(store).ready
  }
  const image = 'https://finder.temestudo.cloud/avatares/anime/amber.png'
  const shell = await launchOf({ image, viewer })
  assert.equal(shell?.face?.avatar?.id, 'anime/amber')
  assert.deepEqual(shell?.viewer, viewer)
  // Without an Avatar it kept no face: her place waits for it.
  assert.deepEqual(await launchOf({ viewer }), { viewer })
})

void test('signing out or leaving the Casa drops it; what she does with her Conta does not', async () => {
  for (const [body, left] of [
    [{ op: 'agir', path: 'seguir', body: {} }, true],
    [{ op: 'sair' }, false],
    [undefined, false],
  ] as const) {
    const store = files()
    const pages = authorizedPages(
      async () => ({ profile: { handle: 'ana' } }),
      store,
    )
    await pages.request('conta', { op: 'ler', path: 'perfil' })
    launchMemory(store).keep({})
    if (body) await pages.request('conta', body)
    else await pages.reset()
    assert.equal(!!(await launchMemory(store).ready), left)
  }
})

void test('files that cannot be read open the launch as before', async () => {
  const broken = {
    ...files(),
    read: () => Promise.reject(new Error('disk')),
  }
  assert.equal(await launchMemory(broken).ready, null)
})

void test('the next launch expects the face it will open on (#3672)', () => {
  const ana = {
    person: 'ana',
    name: 'Ana',
    avatar: { initial: 'A', color: 3 },
  }
  const teo = { person: 'teo', name: 'Teo' }
  const profiles = [ana, teo]
  const face = { name: 'Ana', avatar: ana.avatar }
  assert.deepEqual(nextLaunch(ana, profiles, 'ana'), {
    face,
    viewer: { person: 'ana', asOwn: true },
  })
  assert.deepEqual(nextLaunch(ana, profiles, undefined), {
    face,
    viewer: { person: 'ana', asOwn: false },
  })
  // Her Conta opens on her own profile, whoever is in now.
  assert.equal(nextLaunch(teo, profiles, 'ana'), undefined)
  // Behind a PIN it opens on the picker.
  assert.equal(nextLaunch(ana, [{ ...ana, locked: true }], 'ana'), null)
})
