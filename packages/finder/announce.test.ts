import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  announce,
  announceTrouble,
  closeAnnouncement,
  openAnnouncement,
  TRY_AGAIN,
} from './announce.ts'

void test('closing an old announcement leaves the newer one', () => {
  announce({ text: 'one' })
  const one = openAnnouncement()!
  announce({ text: 'two' })
  closeAnnouncement(one)
  assert.equal(openAnnouncement()?.text, 'two')
  closeAnnouncement(openAnnouncement()!)
  assert.equal(openAnnouncement(), undefined)
})

void test('a mark that was not saved offers to try again, until it is', async () => {
  let tries = 0
  const retry = async () =>
    ++tries < 2 ? { notice: 'failed', retry } : { notice: 'saved' }
  announceTrouble('Cais', { notice: 'failed', retry })
  for (let i = 0; i < 2; i++) {
    const shown = openAnnouncement()!
    assert.equal(shown.text, 'Cais: não foi possível salvar.')
    assert.equal(shown.action?.label, TRY_AGAIN)
    closeAnnouncement(shown)
    shown.action?.press()
    await new Promise((done) => setImmediate(done))
  }
  assert.equal(openAnnouncement(), undefined)
})

void test('what the site refused is said, and a saved mark says nothing', () => {
  announceTrouble('Cais', { notice: 'Nota salva.' })
  assert.equal(openAnnouncement(), undefined)
  announceTrouble('Cais', { notice: 'Veio de um import.', refused: true })
  assert.equal(openAnnouncement()?.text, 'Veio de um import.')
  assert.equal(openAnnouncement()?.action, undefined)
})
