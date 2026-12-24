import assert from 'node:assert/strict'
import { test } from 'node:test'
import { householdLinkFlow, type LinkStep } from './household-link-flow.ts'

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
  // Back does not lose the answer.
  flow.close()
  assert.deepEqual(await twice, [true, false])
  assert.equal(asked.length, 2)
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
