import assert from 'node:assert/strict'
import { test } from 'node:test'
import { finderClient } from './client.ts'
import {
  faceLabel,
  menuTitle,
  pageTitle,
  profileMenu,
  pressedFace,
} from './profile-menu.ts'

const ana = { person: 'ana', name: 'Ana' }
const iara = { person: 'iara', name: 'Iara' }
const teo = { person: 'teo', name: 'Teo', locked: true }
const CASA = [ana, iara, teo]

const shown = (menu: ReturnType<typeof profileMenu>) => ({
  title: menu.title,
  faces: menu.faces.map(
    ({ profile, inUse }) => profile.name + (inUse ? ' ✓' : ''),
  ),
  rows: menu.rows.map((row) => row.label),
})

void test('the menu marks whose profile is open among the faces of the Casa (#3672)', () => {
  assert.deepEqual(
    shown(profileMenu({ profiles: CASA, viewers: [iara], casa: true })),
    {
      title: 'Iara está assistindo',
      faces: ['Ana', 'Iara ✓', 'Teo'],
      rows: ['Assistir em grupo'],
    },
  )
})

void test('a group has all its faces marked', () => {
  assert.deepEqual(
    shown(profileMenu({ profiles: CASA, viewers: [teo, ana], casa: true })),
    {
      title: 'Teo e Ana estão assistindo',
      faces: ['Ana ✓', 'Iara', 'Teo ✓'],
      rows: ['Assistir em grupo'],
    },
  )
})

void test('alone in the Casa it offers who else is there, and in none a Casa', () => {
  assert.deepEqual(
    shown(profileMenu({ profiles: [ana], viewers: [ana], casa: true })),
    {
      title: 'Ana está assistindo',
      faces: ['Ana ✓'],
      rows: ['Adicionar alguém à Casa'],
    },
  )
  assert.deepEqual(
    shown(profileMenu({ profiles: [ana], viewers: [ana], casa: false })),
    {
      title: 'Ana',
      faces: ['Ana ✓'],
      rows: ['Criar uma Casa', 'Conectar este celular a uma Casa'],
    },
  )
})

void test('Você says who is watching, and Sua Conta its name while hers has not come (#3686)', () => {
  assert.equal(pageTitle([ana]), 'Quem está assistindo')
  assert.equal(pageTitle([ana], false), 'Quem está assistindo')
  assert.equal(pageTitle([], false), 'Sua Conta')
})

void test('a tap changes profile, asks the PIN first, or stays on the one in use', () => {
  assert.equal(pressedFace(iara, [ana]), 'change')
  assert.equal(pressedFace(teo, [ana]), 'pin')
  assert.equal(pressedFace(ana, [ana]), 'stay')
  // Hers was typed when she came in: the Casa's list still says it has one.
  assert.equal(pressedFace(teo, [teo]), 'stay')
})

void test('from a group, a tap on one of them goes on alone, with her PIN', () => {
  assert.equal(pressedFace(ana, [ana, teo]), 'change')
  assert.equal(pressedFace(teo, [ana, teo]), 'pin')
})

void test('the face says who is watching', () => {
  assert.equal(faceLabel([ana]), 'Perfil de Ana, trocar perfil')
  assert.equal(
    faceLabel([ana, iara, teo]),
    'Perfil de Ana, Iara e Teo, trocar perfil',
  )
})

/** What the device asks, and whose PIN it holds open. */
function device() {
  const open = new Set(['ana'])
  const asked: string[] = []
  const client = finderClient(async (action, body) => {
    asked.push(action)
    if (action === 'downloads') open.clear()
    if (action === 'desbloquear') open.add(String(body?.person))
    return []
  })
  return { asked, client, open }
}

void test('changing profile closes the PIN of who leaves and keeps the one just typed (#3672)', async () => {
  const locked = [{ ...ana, locked: true }, iara, teo]
  const toTeo = device()
  await toTeo.client.closeOthers(locked, 'teo', '1234')
  assert.deepEqual([...toTeo.open], ['teo'])

  const toIara = device()
  await toIara.client.closeOthers(locked, 'iara')
  assert.deepEqual([...toIara.open], [])
  // Never by reading the profiles, which waits for the site.
  assert.ok(!toIara.asked.includes('perfis'))
})

void test('with no other PIN in the Casa the change asks the device for nothing', async () => {
  const { asked, client } = device()
  await client.closeOthers(CASA, 'teo', '1234')
  assert.deepEqual(asked, [])
})

void test('with nobody in, the face and its menu ask who watches (#3674)', () => {
  assert.equal(faceLabel([]), 'Escolher perfil')
  assert.equal(menuTitle([]), 'Quem vai assistir?')
})
