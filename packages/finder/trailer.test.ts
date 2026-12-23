import assert from 'node:assert/strict'
import test from 'node:test'
import { trailerEmbed, trailerHeard, trailerPage } from './trailer.ts'

const TRAILER = 'https://www.youtube.com/watch?v=hOrAsPtBr01'

void test('only a YouTube link becomes a muted, privacy-enhanced embed that answers the page', () => {
  const embed = new URL(trailerEmbed(TRAILER)!)
  assert.equal(embed.origin, 'https://www.youtube-nocookie.com')
  assert.equal(embed.pathname, '/embed/hOrAsPtBr01')
  assert.equal(embed.searchParams.get('mute'), '1')
  assert.equal(embed.searchParams.get('autoplay'), '1')
  assert.equal(embed.searchParams.get('enablejsapi'), '1')
  assert.equal(trailerEmbed(undefined), null)
  assert.equal(trailerEmbed('https://evil.example/watch?v=x'), null)
})

void test('the picture shows once the player says it plays, and goes when it fails', () => {
  // As YouTube's player sends them.
  assert.equal(
    trailerHeard('{"event":"infoDelivery","info":{"playerState":1}}'),
    'playing',
  )
  assert.equal(
    trailerHeard('{"event":"onError","info":150,"channel":"widget"}'),
    'failed',
  )
  for (const other of [
    '{"event":"infoDelivery","info":{"muted":true}}',
    '{"event":"initialDelivery","info":{"playerState":-1}}',
    '{"event":"infoDelivery","info":null}',
    'not json',
    'null',
    { event: 'onError' },
  ])
    assert.equal(trailerHeard(other), null)
})

void test("the TV's page holds the player alone, and no trailer makes no page", () => {
  const page = trailerPage(TRAILER)!
  assert.match(page, /youtube-nocookie\.com\/embed\/hOrAsPtBr01\?/)
  assert.equal(trailerPage(null), null)
})
