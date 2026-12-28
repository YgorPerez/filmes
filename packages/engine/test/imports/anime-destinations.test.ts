import { expect, onTestFinished, test } from 'vite-plus/test'
import {
  makeEngine,
  personRate,
  setShowState,
  syncServices,
} from '../../src/index.ts'
import { NARUTO, useAnime } from '../anime-shows.ts'
import { FakeService } from '../sources/fake-service.ts'

test.each([
  [false, false],
  [false, true],
  [true, false],
  [true, true],
])(
  'a single anime entry gets both local fields exactly once (reverse %s, warm %s)',
  async (reverse, warm) => {
    const { fixture, vars, add, update } = useAnime()
    add(NARUTO, [220])
    await update()
    const person = 'teo'
    const kitsu = new FakeService({ id: 'kitsu', numbers: ['mal'] }).connect(
      person,
    )
    const anilist = new FakeService({
      id: 'anilist',
      numbers: ['anilist'],
    }).connect(person)
    const services = reverse ? [anilist, kitsu] : [kitsu, anilist]
    if (warm)
      services.push(
        new FakeService({ id: 'simkl', numbers: ['simkl'] }).connect(person, [
          {
            title: {
              kind: 'episode',
              ids: { simkl: '39508' },
              anime: true,
              number: 1,
            },
            change: 'watched',
            at: '2026-10-03T21:00:00Z',
          },
        ]),
      )
    const engine = makeEngine({ ...fixture.vars, ...vars }, { services })
    onTestFinished(() => engine.dispose())
    expect(
      (
        await engine.run(
          personRate({ person, ratings: [{ film: NARUTO, rating: 8 }] }),
        )
      ).exitCode,
    ).toBe(0)
    expect(
      (
        await engine.run(
          setShowState({ person, show: NARUTO, state: 'paused' }),
        )
      ).exitCode,
    ).toBe(0)
    for (let i = 0; i < 3; i++) {
      expect(
        (await engine.run(syncServices({ person, asked: true }))).exitCode,
      ).toBe(0)
      for (const service of [kitsu, anilist]) {
        const title = {
          kind: 'show',
          anime: true,
          ids: { [service.numbers[0]!]: '20' },
        }
        expect(service.list(person)).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ title, change: 'rated', rating: 8 }),
            expect.objectContaining({
              title,
              change: 'state',
              state: 'paused',
            }),
          ]),
        )
        expect(service.written).toHaveLength(1)
      }
    }
  },
)
