import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  listenHouseholdLinks,
  listenLinks,
  redirectSystemPath,
} from './incoming-link.ts'

const SITE = 'https://finder.temestudo.cloud'
const KEY = 'k'.repeat(43)

void test('the Link da Casa goes to its own screen, never to the router or a page (#3206)', () => {
  const heard: string[] = []
  const pages: unknown[] = []
  const links = [
    `${SITE}/entrar-na-casa#${KEY}`,
    `finder://entrar-na-casa?chave=${KEY}`,
  ]
  // The one that launched the app waits for the screens.
  assert.equal(redirectSystemPath({ path: links[0]!, initial: true }), '/')
  const stop = [
    listenHouseholdLinks((link) => heard.push(link)),
    listenLinks((place) => pages.push(place)),
  ]
  assert.equal(redirectSystemPath({ path: links[1]!, initial: false }), null)
  assert.deepEqual(heard, links)
  // Read once: a screen that comes back finds nothing.
  stop[0]!()
  stop[0] = listenHouseholdLinks((link) => heard.push(link))
  assert.equal(heard.length, 2)
  for (const path of [
    `${SITE}/entrar-na-casas#${KEY}`,
    `${SITE}/entrar?voltar=/entrar-na-casa#${KEY}`,
    `finder://entrar-na-casa-outra?chave=${KEY}`,
    `${SITE}/sobre`,
  ])
    redirectSystemPath({ path, initial: false })
  assert.equal(heard.length, 2)
  assert.ok(!JSON.stringify(pages).includes(KEY))
  for (const end of stop) end()
})

void test('the link that first opened the app is not followed again when Android makes the activity again (#3633)', () => {
  const pages: unknown[] = []
  const stop = listenLinks((place) => pages.push(place))
  const path = `${SITE}/filme/tt0063350`
  assert.equal(
    redirectSystemPath({ path, initial: true, returning: true }),
    '/',
  )
  assert.deepEqual(pages, [])
  redirectSystemPath({ path, initial: false, returning: true })
  assert.equal(pages.length, 1)
  stop()
})
