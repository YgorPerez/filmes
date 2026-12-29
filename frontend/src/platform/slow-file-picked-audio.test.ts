import {
  PICKS,
  LAST_COPY,
  playsPicked,
  type File,
  urlOf,
  held,
  english,
  sd,
} from '../../test/slow-file-playback'
import { expect, test } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'

// "Sempre priorize o áudio" (#4669): hers down and up, and then the other
// language, though each of hers is slow and the list is longer.
test.each(
  PICKS.flatMap(([who, body]) =>
    LAST_COPY.flatMap((copy) =>
      [undefined, ['pt-BR', 'en']].map((acceptedAudio) => ({
        who,
        copy,
        body: { ...body, audio: 'pt-BR', marksAudio: true, acceptedAudio },
        only: Boolean(acceptedAudio),
        voice: 'requestedAudio' in body,
      })),
    ),
  ),
)(
  'a picked quality whose last copy in her language is slow ($copy): $who has another language only once hers is spent; "Só estes" $only',
  async ({ body, copy, voice }) => {
    const other = { ...english, held: true }
    const en720 = { ...other, quality: '720p' }
    const en480 = { ...other, quality: '480p' }
    const plays = (
      fixture: Fixture,
      left: Record<string, File>,
      slow?: string[],
      more: object = {},
    ) => playsPicked(fixture, copy, { ...body, ...more }, left, slow)
    // With a voice she picked, nothing is left.
    const spent = (letter: string) => (voice ? [404, 502] : [urlOf(letter)])
    expect(await plays(useFixture(), { b: en720, c: sd })).toBe(urlOf('c'))
    expect(await plays(useFixture(), { b: en720, c: en480, d: held })).toBe(
      urlOf('d'),
    )
    expect(spent('b')).toContain(
      await plays(useFixture(), { b: en720, d: held }, [], {
        maxResolution: 720,
      }),
    )
    expect(spent('c')).toContain(
      await plays(useFixture(), { c: en480, d: other }),
    )
    // With two keys the slow one would rest after three silent files, and the
    // other has none of these.
    const single = copy === 'single'
    expect(single ? spent('b') : [urlOf('c')]).toContain(
      await plays(
        useFixture(),
        { b: en720, c: sd, d: held },
        single ? ['c', 'd'] : [],
      ),
    )
  },
)
