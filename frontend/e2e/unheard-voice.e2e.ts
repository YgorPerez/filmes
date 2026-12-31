// The Motor lists the voices of a file, and marks one that nothing on this
// computer decodes (#6109).
import { UNHEARD_VOICE } from '@filmes/finder/unheard-voices'
import { opensByMotor as opens } from './motor-list'
import { openPlayerPanel } from './playback-support'
import { expect, test } from './support'

const ORIGINAL = { language: 'por' }
const DUB = { language: 'eng' }

test('a voice that does not play here says so in Voz, and the film goes on', async ({
  page,
}) => {
  const { parts, goesOn } = await opens(page, [
    {
      says: ['pt', 'en'],
      voices: [
        ORIGINAL,
        // The file starts in it, and hls.js would too.
        { ...DUB, main: true, unheard: true },
      ],
    },
  ])
  await goesOn()
  await openPlayerPanel(page, 'Voz')
  const panel = page.getByRole('dialog', { name: 'Voz', exact: true })
  await expect(
    panel.getByRole('radio', { name: 'Português (original)' }),
  ).toBeChecked()
  await expect(panel.getByRole('radio', { name: /Inglês/ })).toBeDisabled()
  await expect(panel.getByText(UNHEARD_VOICE)).toBeVisible()
  await panel.getByText(UNHEARD_VOICE).click({ force: true })
  await goesOn()
  expect(parts).not.toContain('1:eng')
})

test('an original that does not play here gives its turn to another file that has it, and not to a dub', async ({
  page,
}) => {
  const { parts, goesOn } = await opens(page, [
    {
      says: ['pt', 'en'],
      voices: [DUB, { ...ORIGINAL, main: true, unheard: true }],
    },
    { says: ['en'], voices: [DUB, DUB] },
    // It says it has the original, and only its list tells that it does not.
    { says: ['pt', 'en'], voices: [{ ...DUB, main: true }, DUB] },
    { says: ['pt', 'en'], voices: [DUB, ORIGINAL] },
  ])
  await expect.poll(() => parts).toContain('4:por')
  await goesOn()
  expect(new Set(parts)).toEqual(new Set(['4:picture', '4:por']))
})

test('with no other file that has the original, the film says so', async ({
  page,
}) => {
  const { parts } = await opens(page, [
    {
      says: ['pt', 'en'],
      voices: [DUB, { ...ORIGINAL, main: true, unheard: true }],
    },
    { says: ['en'], voices: [DUB, DUB] },
  ])
  await expect(
    page.getByText('não consegue tocar a voz original deste arquivo'),
  ).toBeVisible()
  expect(parts).toEqual([])
})

test('a voice she picks and the Motor refuses gives way to the one before, which is not saved as her pick', async ({
  page,
}) => {
  const { parts, goesOn } = await opens(page, [
    {
      says: ['pt', 'en'],
      voices: [
        { ...ORIGINAL, main: true },
        { ...DUB, refused: true },
      ],
    },
  ])
  await goesOn()
  await openPlayerPanel(page, 'Voz')
  const panel = page.getByRole('dialog', { name: 'Voz', exact: true })
  await panel.getByRole('radio', { name: /Inglês/ }).click({ force: true })
  await expect.poll(() => parts).toContain('1:eng')
  await expect(panel.getByRole('radio', { name: /Inglês/ })).toBeDisabled()
  await expect(
    panel.getByRole('radio', { name: 'Português (original)' }),
  ).toBeChecked()
  await goesOn()
  await page.goto('/')
  const kept = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((key) => key.startsWith('finder:last:'))
      .map(
        (key) => (JSON.parse(localStorage[key]) as { voice?: string }).voice,
      ),
  )
  expect(kept).toEqual([undefined])
})
