import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  appendHistory,
  listDetails,
  memberSince,
  personalClient,
  profileCounts,
  watchDetails,
  type PersonalHistory,
  type PersonalWatch,
} from './personal.ts'

const watch: PersonalWatch = {
  film: 'tt0000001',
  title: 'Filme',
  year: 2020,
  kind: 'film',
  day: '2026-11-20',
  rating: 8,
  text: null,
  spoiler: false,
  rewatch: true,
  private: true,
  source: 'app',
}

await test('a watch says its day, Nota, Reprise, Fonte and "só você" in the site words (#2102)', () => {
  assert.equal(
    watchDetails(watch),
    '20/11/2026 · Nota 8 · Reprise · Finder · Só você',
  )
  assert.equal(
    watchDetails({
      ...watch,
      day: null,
      rating: null,
      rewatch: false,
      private: false,
      source: 'letterboxd',
    }),
    'Não lembro o dia · Letterboxd',
  )
})

await test('her Perfil header says since when and her counts', () => {
  assert.equal(memberSince('2026-11-02'), 'No filmes desde novembro de 2026')
  assert.deepEqual(
    profileCounts({
      counts: { history: 1, lists: 2, followers: 1, following: 0, watched: 0 },
    }),
    ['1 vez no Histórico', '2 Listas', '1 seguidor', 'seguindo 0'],
  )
})

await test('the next history page appends to the ones read', () => {
  const first: PersonalHistory = { items: [watch], total: 2, next: 'a' }
  const second: PersonalHistory = {
    items: [{ ...watch, film: 'tt0000002' }],
    total: 2,
    next: null,
  }
  assert.deepEqual(appendHistory(null, first), first)
  assert.deepEqual(
    appendHistory(first, second).items.map((item) => item.film),
    ['tt0000001', 'tt0000002'],
  )
  assert.equal(appendHistory(first, second).next, null)
})

await test('the client asks the native module for each step, and refuses a broken answer', async () => {
  const asked: unknown[] = []
  const answers: unknown[] = [
    { signedIn: true },
    {
      code: 'BCDF-GHJK',
      url: 'https://finder.example/oauth/device?user_code=BCDF-GHJK',
    },
    { status: 'pending' },
    { status: 'something else' },
    { items: [watch], total: 1, next: null },
    { items: 'no' },
  ]
  const account = personalClient(async (action, body) => {
    asked.push([action, body])
    return answers.shift()
  })
  assert.equal(await account.signedIn(), true)
  assert.equal((await account.start()).code, 'BCDF-GHJK')
  assert.equal(await account.poll(), 'pending')
  assert.equal(await account.poll(), 'expired')
  assert.equal((await account.history('cursor')).total, 1)
  await assert.rejects(account.history())
  assert.deepEqual(asked, [
    ['conta', { op: 'estado' }],
    ['conta', { op: 'entrar' }],
    ['conta', { op: 'confirmar' }],
    ['conta', { op: 'confirmar' }],
    ['conta', { op: 'ler', path: 'historico', query: { antes: 'cursor' } }],
    ['conta', { op: 'ler', path: 'historico' }],
  ])
})

await test('her Listas and one Lista go through the native module with their query, and a Lista line says what the site says (#2110)', async () => {
  const summary = {
    id: 'a1b2c3d4e5',
    owner: 'bruno',
    title: 'Faróis',
    description: null,
    ranked: true,
    private: true,
    hidden: false,
    editedOn: '2026-11-20',
    films: 1,
  }
  assert.equal(listDetails(summary), '1 filme, numerada, privada')
  assert.equal(
    listDetails({ ...summary, ranked: false, private: false, films: 3 }),
    '3 filmes',
  )
  const asked: unknown[] = []
  const answers: unknown[] = [
    { person: 'bruno', lists: [summary] },
    { person: 'ana', lists: [] },
    { ...summary, items: [] },
    { lists: 'no' },
  ]
  const account = personalClient(async (action, body) => {
    asked.push([action, body])
    return answers.shift()
  })
  assert.equal((await account.lists()).lists.length, 1)
  assert.equal((await account.lists('ana')).person, 'ana')
  assert.equal((await account.list('a1b2c3d4e5')).title, 'Faróis')
  await assert.rejects(account.lists())
  assert.deepEqual(asked.slice(0, 3), [
    ['conta', { op: 'ler', path: 'listas' }],
    ['conta', { op: 'ler', path: 'listas', query: { de: 'ana' } }],
    ['conta', { op: 'ler', path: 'lista', query: { id: 'a1b2c3d4e5' } }],
  ])
})
