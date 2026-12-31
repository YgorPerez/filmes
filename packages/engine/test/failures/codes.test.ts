import { Effect, Logger } from 'effect'
import { expect, test } from 'vite-plus/test'
import { failureReport, keepFailureReport } from '../../src/index.ts'
import { asAdmin } from '../data/accounts.ts'
import { useFixture, type Fixture } from '../fixture.ts'

// Every code the site and the app send is kept under its own name (#5282).

/** Written from what the clients send, not from the engine's list. */
const SENT = {
  page: [
    'network_timeout',
    'network_error',
    'type_error',
    'react_418',
    'chunk_missing',
    'server_error',
    'reported',
    'slow',
    'low_fps',
    'translation_provider',
    'translation_timeout',
    'missing_episode',
    'logo_canvas',
    'logo_pixels',
    'logo_load',
    'logo_decode',
    'image_load_failed',
    'parts_dialog_load',
    'tv_remote_load',
    'tv_sending_connect',
    'picture_prefetch',
    'picture_display',
    'motion_unavailable',
    'video_refused_150',
    'video_no_web_view',
    'video_failed',
    'edits_security_error',
  ],
  action: [
    'network_error',
    'timeout_error',
    'operation_error',
    'unknown_error',
    'server_error',
    'refused_422',
    'anime_manga',
    'anime_scale',
    'anime_empty',
    'anime_entities',
    'anime_json',
    'anime_xml',
    'anime_large',
    'anime_gzip',
    'picker',
    'file',
    'cinema_seats_network',
    'cinema_seats_failed',
    'photon_429',
    'photon_timeout',
    'photon_network',
    'photon_response',
    'geolocation_2',
    'cast_script',
    'cast_connect',
    'cast_message',
    'cast_volume',
    'cast_code',
    'cast_grant',
  ],
  playback: [
    'no_source',
    'camera_only',
    'preparing',
    'app_error',
    'http_error',
    'http_400',
    'type_error',
    'torrent_only',
    'torrent_unavailable',
    'engine_unavailable',
    'source_changed',
    'preview_incompatible',
    'preview_unconfirmed',
    'media_error',
    'media_error_4',
    'media_silent',
    'media_stalled',
    'media_first_frame',
    'media_paused',
    'media_too_far',
    'media_wrong_language',
    'media_wrong_length',
    'media_cannot_resume',
    'media_decoding_format_unsupported',
    'media_io_bad_http_status',
    'picture_stutter',
    'missed_quality',
    'missed_audio',
    'original_unknown',
    'slow_start',
    'converter_failed',
    'seek_elsewhere',
    'wrong_audio',
    'wrong_subtitle',
    'reported',
  ],
  download: [
    'download_queue',
    'download_failed',
    'unsupported_video',
    'file_refused',
    'network_timeout',
  ],
  crash: [
    'type_error',
    'native_crash',
    'not_responding',
    'illegal_state_exception',
    'out_of_memory_error',
  ],
  request: ['error', 'type_error', 'sqlite_error'],
}

/** Keeps a report of `code`: the name its Falha got, and what the server's log
 * said. */
async function keepCode(f: Fixture, operation: string, code: string) {
  const logged: unknown[] = []
  const logger = Logger.make(({ message }) => void logged.push(message))
  // The server's own: no Conta's daily limit holds these.
  const report = { client: 'server', operation, code, film: 'tt9000101' }
  const { news } = await f.ok(
    keepFailureReport({ watchers: [], report }).pipe(
      Effect.provide(Logger.layer([logger])),
    ),
  )
  return { kept: news?.code, logged }
}

test.each(Object.entries(SENT))(
  'a failure of %s is kept under the name its client gave it',
  async (operation, codes) => {
    const f = useFixture()
    const kept = []
    for (const code of codes) kept.push(await keepCode(f, operation, code))
    expect(kept).toEqual(codes.map((code) => ({ kept: code, logged: [] })))
  },
)

test('a name nobody listed is kept as `error`, and the log has that name and nothing else', async () => {
  const f = useFixture()
  expect(await keepCode(f, 'page', 'panel_torn')).toEqual({
    kept: 'error',
    logged: [['Failure report: unknown code', 'panel_torn']],
  })
  // Each operation has its own names.
  expect(await keepCode(f, 'action', 'media_silent')).toMatchObject({
    kept: 'error',
    logged: [['Failure report: unknown code', 'media_silent']],
  })
})

test('the log has an unknown name once, and only one that looks like ours', async () => {
  const f = useFixture()
  const logged = async (code: string) =>
    (await keepCode(f, 'page', code)).logged.length
  expect(await logged('shelf_torn')).toBe(1)
  expect(await logged('shelf_torn')).toBe(0)
  expect(await logged('one_two_three_four_five')).toBe(1)
  expect(await logged('one_two_three_four_five_six')).toBe(0)
  expect(await logged(`${'a'.repeat(15)}_${'b'.repeat(15)}_cccccccc`)).toBe(1)
  expect(await logged(`${'a'.repeat(15)}_${'b'.repeat(15)}_ccccccccc`)).toBe(0)
})

test('names made up one after the other do not fill the log', async () => {
  const f = useFixture()
  let lines = 0
  for (let i = 0; i < 60; i++)
    lines += (await keepCode(f, 'page', `made_up_x${i}`)).logged.length
  expect(lines).toBeLessThanOrEqual(50)
})

test('a page or an action says whether it was hidden and without a connection', async () => {
  const f = useFixture()
  const admin = await asAdmin(f)
  const kept = async (said: object) => {
    const report = { client: 'site', code: 'network_error', ...said }
    const { id } = await f.ok(keepFailureReport({ watchers: [], report }))
    return (await f.ok(failureReport(id), {}, admin))?.report
  }
  expect(
    await kept({ operation: 'page', hidden: true, offline: false }),
  ).toMatchObject({ hidden: true, offline: false })
  const odd = await kept({ operation: 'action', hidden: 'yes', offline: 1 })
  expect(odd).not.toHaveProperty('hidden')
  expect(odd).not.toHaveProperty('offline')
})
