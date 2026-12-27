import assert from 'node:assert/strict'
import { test } from 'node:test'
import { titleVideos, videoLabel, type OtherVideo } from './other-videos.ts'

const TRAILER = 'https://www.youtube.com/watch?v=hOrAsPtBr01'
const teaser: OtherVideo = {
  link: 'https://www.youtube.com/watch?v=hOrAsTeAsE1',
  name: 'As Horas Lentas | Teaser',
  type: 'teaser',
  language: 'pt',
}

await test('the trailer is the first card, by the name of its title (#4520)', () => {
  const videos = titleVideos({
    title: 'As Horas Lentas',
    trailer: TRAILER,
    others: [teaser],
  })
  assert.deepEqual(
    videos.map(({ link, leads }) => [link, leads]),
    [
      [TRAILER, true],
      [teaser.link, undefined],
    ],
  )
  assert.deepEqual(videos.map(videoLabel), [
    'As Horas Lentas, Trailer',
    'As Horas Lentas | Teaser, Teaser',
  ])
})

await test('a trailer alone is a list, and no video is none', () => {
  const title = 'As Horas Lentas'
  assert.equal(titleVideos({ title, trailer: TRAILER, others: [] }).length, 1)
  assert.deepEqual(titleVideos({ title, trailer: null, others: [] }), [])
  assert.deepEqual(
    titleVideos({ title, trailer: undefined, others: [teaser] }),
    [teaser],
  )
})

await test('a trailer the list also has shows once', () => {
  const again = { ...teaser, link: TRAILER }
  const videos = titleVideos({
    title: 'As Horas Lentas',
    trailer: TRAILER,
    others: [again, teaser],
  })
  assert.deepEqual(
    videos.map(({ link }) => link),
    [TRAILER, teaser.link],
  )
})
