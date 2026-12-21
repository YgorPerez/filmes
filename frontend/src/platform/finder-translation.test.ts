import { expect, vi, test, onTestFinished } from 'vite-plus/test'
import { readFileSync } from 'node:fs'
import { setHouseholdDeepl } from '@filmes/engine'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { forgetSubtitles } from '../../server/subtitles/index'
import { forgetTranslations } from '../../server/subtitles/translate'
import { personalPlayback, playback, tvCasa } from '../../test/finder'

// The way from `legendas` to the Casa's DeepL key (#1944): the rules of the
// translation are proved in server/subtitles/translate.test.ts.

const KEY = 'fake-deepl-key-for-tests:fx'
const recorded = (name: string) =>
  readFileSync(
    new URL('../../../tests/fixture/gravacoes/' + name, import.meta.url),
  )

/** The addon has only English; DeepL answers with its recordings, and says
 * which key it got. */
function stub() {
  const keys: (string | null)[] = []
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(input)
    if (url.host === 'opensubtitles-v3.strem.io') {
      const all = JSON.parse(
        recorded('legendas/opensubtitles-v3-movie-tt0063350.json').toString(),
      ) as { subtitles: { lang: string }[] }
      return Response.json({
        subtitles: all.subtitles.filter((s) => s.lang === 'eng'),
      })
    }
    if (url.host === 'subs5.strem.io')
      return new Response(recorded('legendas/opensubtitles-en-tt0063350.srt'))
    if (url.host === 'api-free.deepl.com') {
      keys.push(new Headers(init?.headers).get('authorization'))
      return new Response(recorded('deepl/usage.json'))
    }
    return new Response(null, { status: 404 })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return keys
}

test('Finder subtitles: with the Casa’s DeepL key a film with only English gets a translation, and the key never comes back (#1944)', async () => {
  const { post, engine } = personalPlayback(useFixture())
  forgetSubtitles()
  forgetTranslations()
  const keys = stub()
  const request = {
    household: playback.household,
    film: 'tt9000102',
    attendees: ['bruno'],
    language: 'pt-BR',
  }
  const list = async () => {
    const reply = await post('legendas', request)
    expect(reply.status).toBe(200)
    return (await reply.text()) as string
  }

  const without = JSON.parse(await list()) as { subtitles: unknown[] }
  expect(without.subtitles).toEqual([])
  expect(keys).toEqual([])

  const saved = await engine.run(
    setHouseholdDeepl({ household: tvCasa, key: KEY }),
    { owner: 'bruno' },
  )
  expect(saved.exitCode).toBe(0)
  const text = await list()
  expect(text).not.toContain(KEY)
  const { subtitles } = JSON.parse(text) as {
    subtitles: { match: string; language: string; note?: string }[]
  }
  expect(subtitles[0]).toMatchObject({
    match: 'translated',
    language: 'pt-BR',
    note: 'traduzida',
  })
  expect(keys).toEqual(['DeepL-Auth-Key ' + KEY])
})
