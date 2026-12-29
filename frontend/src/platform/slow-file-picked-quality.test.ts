import {
  PICKS,
  LAST_COPY,
  playsPicked,
  type File,
  idOf,
  urlOf,
  held,
  lower,
  sd,
} from '../../test/slow-file-playback'
import { expect, test } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'

test.each(
  PICKS.flatMap(([who, body]) =>
    [
      { who, body, only: false },
      {
        who,
        body: { ...body, audio: 'pt-BR', acceptedAudio: ['pt-BR'] },
        only: true,
      },
    ].flatMap((asks) => LAST_COPY.map((copy) => ({ ...asks, copy }))),
  ),
)(
  'a picked quality whose last copy is slow ($copy): $who goes down, and up only then, up to Ajustes; "Só estes" $only',
  async ({ body, copy }) => {
    const plays = (
      fixture: Fixture,
      left: Record<string, File>,
      more: object = {},
    ) => playsPicked(fixture, copy, { ...body, ...more }, left)
    const slow = { ...lower, neverReady: true, held: false }
    expect(await plays(useFixture(), { b: held, c: sd })).toBe(urlOf('c'))
    const other = { failedFiles: [idOf('f')] }
    expect(await plays(useFixture(), { b: held, c: sd }, other)).toBe(
      urlOf('c'),
    )
    // One that is ready goes before one to download.
    expect(await plays(useFixture(), { b: slow, c: sd })).toBe(urlOf('c'))
    expect(await plays(useFixture(), { c: held })).toBe(urlOf('c'))
    expect([404, 502]).toContain(
      await plays(useFixture(), { c: held }, { maxResolution: 720 }),
    )
  },
)
