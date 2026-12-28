import assert from 'node:assert/strict'
import test from 'node:test'
import {
  STARTS,
  videoCode,
  videoHeard,
  videoPage,
  videoSeek,
  videoWords,
  type VideoState,
} from './tv-video.ts'

const VIDEO = 'https://www.youtube.com/watch?v=hOrAsPtBr01'

/** What the player's messages make of `state`, as YouTube's sends them. */
const after = (state: VideoState, ...infos: object[]) =>
  infos.reduce<VideoState>(
    (now, info) =>
      videoHeard(now, JSON.stringify({ event: 'infoDelivery', info })),
    state,
  )
const PLAYING = after(STARTS, { duration: 120 }, { playerState: 1 })

void test('the page plays the video once, with its sound and none of YouTube’s controls', () => {
  const page = videoPage(VIDEO)!
  const src = /src="([^"]+)"/.exec(page)![1].replaceAll('&amp;', '&')
  const embed = new URL(src)
  assert.equal(embed.origin, 'https://www.youtube-nocookie.com')
  assert.equal(embed.pathname, '/embed/hOrAsPtBr01')
  assert.equal(embed.searchParams.get('autoplay'), '1')
  assert.equal(embed.searchParams.get('controls'), '0')
  assert.equal(embed.searchParams.has('mute'), false)
  assert.equal(embed.searchParams.has('loop'), false)
  assert.equal(videoPage('https://evil.example/watch?v=x'), null)
})

void test('it plays, stops, goes on and ends as the player says', () => {
  assert.equal(STARTS.phase, 'loading')
  assert.equal(PLAYING.phase, 'playing')
  assert.equal(PLAYING.duration, 120)
  const paused = after(PLAYING, { currentTime: 12.5 }, { playerState: 2 })
  assert.equal(paused.phase, 'paused')
  assert.equal(paused.at, 12.5)
  // Buffering is neither.
  assert.equal(after(paused, { playerState: 3 }).phase, 'paused')
  assert.equal(after(paused, { playerState: 1 }).phase, 'playing')
  assert.equal(after(PLAYING, { playerState: 0 }).phase, 'ended')
})

void test('a message of another kind changes nothing', () => {
  for (const other of ['not json', 'null', '7', '{"event":"onReady"}'])
    assert.equal(videoHeard(PLAYING, other), PLAYING)
})

void test('each step of the arrows goes ten seconds on from the last, within the video', () => {
  const at30 = after(PLAYING, { currentTime: 30 })
  const twice = videoSeek(videoSeek(at30, 1), 1)
  assert.equal(twice.at, 50)
  assert.equal(videoSeek(at30, -1).at, 20)
  assert.equal(videoSeek(after(PLAYING, { currentTime: 4 }), -1).at, 0)
  // Short of the end, which would close the player.
  assert.equal(videoSeek(after(PLAYING, { currentTime: 115 }), 1).at, 119)
})

void test('the bar stays where she took it until the player is there', () => {
  const sought = videoSeek(after(PLAYING, { currentTime: 30 }), 1)
  const late = after(sought, { currentTime: 30.2 })
  assert.equal(late.at, 40)
  const there = after(late, { currentTime: 40.1 })
  assert.equal(there.at, 40.1)
  assert.equal(after(there, { currentTime: 41 }).at, 41)
})

void test('there is nowhere to go before it plays, nor in one with no length', () => {
  assert.equal(videoSeek(STARTS, 1), STARTS)
  const live = after(STARTS, { playerState: 1 })
  assert.equal(videoSeek(live, 1), live)
})

void test('a video YouTube refuses and a TV with no web view fail, each with its words and its cause', () => {
  const failed = (info: unknown) =>
    videoHeard(STARTS, JSON.stringify({ event: 'onError', info }))
  const refused = failed(150)
  assert.equal(refused.phase, 'failed')
  assert.equal(videoCode(refused), 'video_refused_150')
  assert.deepEqual(videoWords(refused), {
    said: 'O YouTube não deixa tocar este vídeo aqui.',
    again: false,
  })
  assert.equal(videoCode(failed(100)), 'video_refused_100')
  assert.equal(videoWords(failed(100)).said, 'Este vídeo saiu do YouTube.')
  const none = failed('no_web_view')
  assert.equal(videoCode(none), 'video_no_web_view')
  assert.deepEqual(videoWords(none), {
    said: 'Esta TV não consegue abrir os vídeos do YouTube.',
    again: false,
  })
  // Whatever else it is may pass.
  const gone = failed('web_view_gone')
  assert.equal(videoCode(gone), 'video_web_view_gone')
  assert.equal(videoWords(gone).again, true)
  // A code nobody knows never leaves as it came.
  assert.equal(videoCode(failed('https://x.example')), 'video_failed')
  assert.equal(videoCode(PLAYING), undefined)
})

void test('one that failed stays so', () => {
  const failed = videoHeard(PLAYING, '{"event":"onError","info":5}')
  assert.equal(after(failed, { playerState: 1 }), failed)
})
