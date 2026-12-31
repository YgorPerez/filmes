import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { labSignIn } from './lab-sign-in.ts'

const refusal = (code: string) => Object.assign(new Error(code), { code })

/** A device in no Casa, over a lab server that knows one login. */
function labDevice({ password = 'finder-lab' } = {}) {
  let access: number | undefined
  let served = 0
  const calls: string[] = []
  return {
    calls,
    /** Another copy of the fixture: it knows no access given before. */
    restartServer() {
      served++
    },
    async call(this: void, action: string, body: string | null) {
      calls.push(action)
      await Promise.resolve()
      if (action === 'conta') throw refusal('pair')
      if (action === 'entrar') {
        const typed = JSON.parse(body ?? '{}') as Record<string, string>
        if (typed.identifier !== 'casa-lab' || typed.password !== password)
          throw refusal('pair')
        access = served
        return '{}'
      }
      if (action === 'buscar') throw refusal('offline')
      if (access !== served) throw refusal('pair')
      return `${action} ${body}`
    },
  }
}

await test('the lab app opens signed in, and asks for the login once', async () => {
  const device = labDevice()
  const call = labSignIn(device.call)
  assert.equal(await call('perfis', null), 'perfis null')
  assert.equal(await call('prateleiras', '{"n":1}'), 'prateleiras {"n":1}')
  assert.deepEqual(device.calls, ['perfis', 'entrar', 'perfis', 'prateleiras'])
})

await test('a lab server that started again takes it back, with one sign-in for every page that waits', async () => {
  const device = labDevice()
  const call = labSignIn(device.call)
  await call('perfis', null)
  device.restartServer()
  assert.deepEqual(
    await Promise.all([call('perfis', null), call('prateleiras', null)]),
    ['perfis null', 'prateleiras null'],
  )
  assert.equal(device.calls.filter((action) => action === 'entrar').length, 2)
})

await test('a server without the lab login leaves the app signed out, and the next read tries again', async () => {
  const device = labDevice({ password: 'another' })
  const call = labSignIn(device.call)
  await assert.rejects(call('perfis', null), { code: 'pair' })
  await assert.rejects(call('perfis', null), { code: 'pair' })
  assert.deepEqual(device.calls, ['perfis', 'entrar', 'perfis', 'entrar'])
})

await test('only an access the Casa refused signs in: not her own Conta, nor a server that did not answer', async () => {
  const device = labDevice()
  const call = labSignIn(device.call)
  await assert.rejects(call('conta', '{}'), { code: 'pair' })
  await assert.rejects(call('buscar', '{}'), { code: 'offline' })
  await assert.rejects(call('entrar', '{}'), { code: 'pair' })
  assert.deepEqual(device.calls, ['conta', 'buscar', 'entrar'])
})
