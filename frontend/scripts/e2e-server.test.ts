import { expect, test } from 'vite-plus/test'
import { serverRequest } from '../e2e/server-request.ts'

test('invalid requests leave worker assignments alone', async () => {
  const assigned: string[] = []
  const request = (target: string) =>
    serverRequest(target, ['pwa.e2e.ts'], 2, async (file, place) => {
      assigned.push(`${file}:${place}`)
      return 'http://localhost:20002'
    })

  for (const target of [
    '/',
    '/?file=&place=0',
    '/?file=unknown.e2e.ts&place=0',
    '/?file=pwa.e2e.ts',
    '/?file=pwa.e2e.ts&place=-1',
    '/?file=pwa.e2e.ts&place=2',
  ]) {
    expect((await request(target)).status).toBe(400)
    expect(assigned).toEqual([])
  }
  expect(await request('/?file=pwa.e2e.ts&place=1')).toEqual({
    status: 200,
    body: 'http://localhost:20002',
  })
  expect(assigned).toEqual(['pwa.e2e.ts:1'])
})

test('a valid worker still receives a server startup failure', async () => {
  const failure = new Error('server exited')
  await expect(
    serverRequest('/?file=pwa.e2e.ts&place=0', ['pwa.e2e.ts'], 1, () =>
      Promise.reject(failure),
    ),
  ).rejects.toBe(failure)
})
