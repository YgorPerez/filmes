import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canInstallExtension, neutralLink } from './extension.ts'

void test('the address read names no file', () => {
  assert.equal(
    neutralLink('https://example.test/d/CODE/A%20Film%20(1920).mkv?k=1'),
    'https://example.test/d/CODE/f?k=1',
  )
})

void test('only a Chromium browser on a computer is offered the extension', () => {
  const chrome = (system: string, more = '') =>
    `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0${more} Safari/537.36`
  for (const agent of [
    chrome('Windows NT 10.0; Win64; x64'),
    chrome('Macintosh; Intel Mac OS X 10_15_7'),
    chrome('X11; Linux x86_64'),
  ])
    assert.equal(canInstallExtension(agent), true, agent)
  for (const agent of [
    chrome('Linux; Android 10; K', ' Mobile'),
    chrome('Linux; Android 14; Tablet'),
    chrome('Web0S; Linux/SmartTV'),
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  ])
    assert.equal(canInstallExtension(agent), false, agent)
})
