import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import { protectedPair } from '../../test/finder'

test('a shows-only Simkl preview leaves the same new episodes for confirmation', async () => {
  const { api, partial } = await protectedPair(useFixture())
  const item = {
    person: 'bruno',
    original: 'SimklBackup.json',
    content: Buffer.from(
      JSON.stringify({
        shows: [
          {
            show: { ids: { imdb: 'tt9050701' } },
            user_rating: 8,
            seasons: [
              {
                number: 1,
                episodes: [{ number: 1, watched_at: '2026-11-04T15:00:00Z' }],
              },
            ],
          },
          {
            show: { ids: { simkl: 902 }, title: 'private', adult: true },
            user_rating: 8,
          },
        ],
      }),
    ).toString('base64'),
  }
  for (const [action, count] of [
    ['preview', 1],
    ['apply', 1],
    ['preview', 0],
  ] as const) {
    const response = await api('importar', partial, { ...item, action })
    expect(response.status).toBe(200)
    const result = await response.json()
    expect(result).toMatchObject({
      source: 'simkl',
      shows: count,
      episodes: count,
      adult: 1,
    })
    expect(JSON.stringify(result)).not.toContain('private')
  }
})

test('TV cannot resolve an import shared with a locked profile (#2372)', async () => {
  const { api, partial, complete } = await protectedPair(useFixture())
  const both = await complete('0456')
  const apply = async (person: string, token: string) => {
    const result = await api('importar', token, {
      person,
      action: 'apply',
      original: 'view.csv',
      content: Buffer.from('Title,Date\nReprise,02/02/2025\n').toString(
        'base64',
      ),
    })
    expect(result.status).toBe(200)
    const { queue } = (await result.json()) as { queue: { id: string }[] }
    return queue[0]!.id
  }
  const id = await apply('bruno', partial)
  expect(await apply('iara', both)).toBe(id)
  const decision = await api('importar', partial, {
    person: 'bruno',
    action: 'resolve',
    id,
    film: 'tt9012601',
  })
  expect(decision.status).toBe(403)
  for (const person of ['bruno', 'iara']) {
    const result = await api('importar', both, { person, action: 'queue' })
    expect(await result.json()).toMatchObject({ queue: [{ id }] })
  }
})

test('a paired profile previews only counts for a Kitsu list, then confirms', async () => {
  const { api, partial } = await protectedPair(useFixture())
  const item = {
    person: 'bruno',
    original: 'kitsu-private-anime.xml',
    content: Buffer.from(
      '<myanimelist><myinfo><user_export_type>1</user_export_type></myinfo><anime><series_animedb_id>7654321</series_animedb_id><my_status>Dropped</my_status></anime><manga><manga_title>private</manga_title></manga></myanimelist>',
    ).toString('base64'),
  }
  for (const action of ['preview', 'apply']) {
    const response = await api('importar', partial, { ...item, action })
    expect(response.status).toBe(200)
    const result = await response.json()
    expect(result).toMatchObject({
      source: 'kitsu',
      matched: 0,
      manga: 1,
      adult: 0,
      outside: 1,
    })
    expect(JSON.stringify(result)).not.toContain('private')
  }
  const broken = await api('importar', partial, {
    ...item,
    action: 'preview',
    content: Buffer.from('<myanimelist>').toString('base64'),
  })
  expect(broken.status).toBe(400)
  expect(await broken.json()).toEqual({ error: 'anime_xml' })
  // Her manga list says nothing of her anime: there is nothing to confirm.
  const mangas = await api('importar', partial, {
    ...item,
    action: 'preview',
    content: Buffer.from('<myanimelist><manga/></myanimelist>').toString(
      'base64',
    ),
  })
  expect(await mangas.json()).toEqual({ error: 'anime_manga' })
})

test('the app gets a scale question for AniList and only counts after answering', async () => {
  const { api, partial } = await protectedPair(useFixture())
  const item = {
    person: 'bruno',
    original: 'private.json',
    content: Buffer.from(
      JSON.stringify({
        lists: [{ series_type: 0, series_id: 912378, status: 2, score: 4 }],
        activity: ['private'],
      }),
    ).toString('base64'),
  }
  const ask = await api('importar', partial, { ...item, action: 'preview' })
  expect(await ask.json()).toEqual({ needsScale: true })
  for (const action of ['preview', 'apply']) {
    const response = await api('importar', partial, {
      ...item,
      action,
      scale: '5',
    })
    const result = await response.json()
    expect(result).toMatchObject({ source: 'anilist', outside: 1 })
    expect(JSON.stringify(result)).not.toContain('private')
  }
})

test('a partial account outside the sniffed prefix cannot become CSV columns on the app', async () => {
  const { api, partial } = await protectedPair(useFixture())
  const data = '{"messages":["private"],\n"activity":[]}'
  for (const bytes of [
    Buffer.from(' '.repeat(300) + data),
    Buffer.from('\uFEFF' + data, 'utf16le'),
    Buffer.from('[' + data + ']'),
    Buffer.from('{"movies":[],"extra":' + data + '}'),
  ]) {
    const content = bytes.toString('base64')
    const result = await api('importar', partial, {
      action: 'preview',
      person: 'bruno',
      original: 'export.csv',
      content,
    })
    expect(result.status).toBe(400)
    expect(JSON.stringify(await result.json())).not.toContain('private')
  }
})
