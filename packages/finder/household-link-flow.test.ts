import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  householdLinkFlow,
  leavingAs,
  linkFocus,
  type LinkStep,
} from './household-link-flow.ts'

// The Link da Casa in the app (#3206): what each answer of the device leads
// to, and that what the screens hold never has the link.

const LINK = 'https://finder.temestudo.cloud/entrar-na-casa#' + 'k'.repeat(43)
const CASA = { name: 'Casa do Bruno', here: false, leaves: false }

function phone(answers: (object | Error)[]) {
  const asked: object[] = []
  const steps: (LinkStep | null)[] = []
  const flow = householdLinkFlow({
    ask: (body) => {
      asked.push(body)
      const next = answers.shift() ?? {}
      return next instanceof Error
        ? Promise.reject(next)
        : Promise.resolve(next)
    },
    show: (step) => steps.push(step),
  })
  return { flow, asked, steps }
}

void test('the link opens on the name of its Casa, and entering says so', async () => {
  const { flow, asked, steps } = phone([CASA, {}])
  await flow.open(LINK)
  assert.deepEqual(steps, [
    { step: 'reading' },
    { step: 'invite', ...CASA, busy: false },
  ])
  assert.equal(await flow.enter(), true)
  assert.deepEqual(asked, [{ op: 'abrir', link: LINK }, { op: 'entrar' }])
  assert.equal(steps.at(-1), null)
  assert.ok(!JSON.stringify(steps).includes('k'.repeat(43)))
})

void test('a refusal says why, and one that may pass is asked again without the link', async () => {
  const { flow, asked, steps } = phone([
    { refused: 404 },
    { refused: 429 },
    new Error('offline'),
    CASA,
    { refused: 404 },
  ])
  await flow.open(LINK)
  assert.deepEqual(steps.at(-1), { step: 'refused', why: 'closed' })
  await flow.open(LINK)
  assert.deepEqual(steps.at(-1), { step: 'refused', why: 'busy' })
  await flow.again()
  assert.deepEqual(steps.at(-1), { step: 'refused', why: 'failed' })
  assert.deepEqual(asked.at(-1), { op: 'abrir' })
  await flow.again()
  // Cancelled between the name and the button.
  assert.equal(await flow.enter(), false)
  assert.deepEqual(steps.at(-1), { step: 'refused', why: 'closed' })
})

void test('entering is asked once, and only of a Casa on the screen', async () => {
  const { flow, asked } = phone([CASA])
  assert.equal(await flow.enter(), false)
  assert.deepEqual(asked, [])
  await flow.open(LINK)
  const twice = Promise.all([flow.enter(), flow.enter()])
  assert.deepEqual(await twice, [true, false])
  assert.equal(asked.length, 2)
})

void test('Back while it enters stops it, unless this device is already in', async () => {
  const { flow, asked, steps } = phone([CASA, { refused: 404 }, {}, CASA, {}])
  await flow.open(LINK)
  const stopped = flow.enter()
  flow.close()
  assert.deepEqual(asked.at(-1), { op: 'esquecer' })
  assert.equal(await stopped, false)
  // She asked for it: nothing to say.
  assert.equal(steps.at(-1), null)
  assert.ok(steps.every((step) => step?.step !== 'refused'))

  await flow.open(LINK)
  const late = flow.enter()
  flow.close()
  assert.equal(await late, true)
  assert.equal(steps.at(-1), null)
})

void test('leaving another Casa waits for whose profile is open, and at the picker it is anyone’s', () => {
  const ana = { person: 'ana' }
  assert.deepEqual(leavingAs('shelf', 'ana'), ana)
  assert.deepEqual(leavingAs('household', 'ana'), ana)
  // At a launch the shell may be the last one's, before the profile opens.
  assert.equal(leavingAs('start', 'ana'), 'wait')
  assert.equal(leavingAs('start', undefined), 'wait')
  assert.equal(leavingAs('profiles', undefined), 'anyone')
  assert.equal(leavingAs('unlock', undefined), 'anyone')
  assert.equal(leavingAs('error', 'ana'), 'anyone')
})

void test('the remote starts on Agora não when entering leaves another Casa', () => {
  assert.deepEqual(linkFocus({ leaves: true }), { enter: false, notNow: true })
  assert.deepEqual(linkFocus({ leaves: false }), { enter: true, notNow: false })
})

void test('a link closed or replaced before it answers shows nothing late', async () => {
  const { flow, asked, steps } = phone([CASA, {}, { ...CASA, name: 'Sítio' }])
  const late = flow.open(LINK)
  flow.close()
  await late
  assert.equal(steps.at(-1), null)
  assert.deepEqual(asked.at(-1), { op: 'esquecer' })
  await flow.open(LINK)
  assert.deepEqual(steps.at(-1), {
    step: 'invite',
    ...CASA,
    name: 'Sítio',
    busy: false,
  })
})
