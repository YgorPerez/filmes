import { gzipSync } from 'node:zlib'
import { expect, test } from 'vite-plus/test'
import { useFixture } from '../../packages/engine/test/fixture.ts'
import { administrationDevices, tvOwner } from '../test/finder'

type Reply = {
  proof: string
  stage: string
  operation: string
  phones: { id: string; name: string }[]
  content: string
  report: unknown
}
async function devices(fixture: ReturnType<typeof useFixture>) {
  const { phone, api, send, start, confirm, approve, expire } =
    await administrationDevices(fixture)
  const { code, proof } = await start('bruno')
  const base = { action: 'files', person: 'bruno' }
  expect((await send({ ...base, proof, step: 'status' })).status).toBe(403)
  await confirm(code)
  const { unlock } = (await (
    await api('desbloquear', phone.deviceToken, {
      person: 'bruno',
      pin: '0123',
    })
  ).json()) as { unlock: string }
  const post = (input: object) =>
    api('administrar', phone.deviceToken + '.' + unlock, input)
  const grant = (await (
    await post({ action: 'start', personal: 'bruno' })
  ).json()) as { proof: string; code: string }
  await approve(grant.code, phone.id, tvOwner, undefined, 'bruno')
  function client(request: typeof send, initial: string) {
    let key = initial
    const raw = (step: string, fields: object = {}, file?: Blob) => {
      const input = { ...base, proof: key, step, ...fields }
      if (!file) return request(input)
      const form = new FormData()
      form.set('metadata', JSON.stringify(input))
      form.set('file', file)
      return request(form)
    }
    async function act(step: string, fields: object = {}, file?: Blob) {
      const response = await raw(step, fields, file)
      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toContain('no-store')
      const result = (await response.json()) as Reply
      key = result.proof
      return result
    }
    return { act, raw }
  }
  const tv = client(send, proof)
  const mobile = client(post, grant.proof)
  async function begin(kind: string) {
    await mobile.act('listen')
    const { phones } = await tv.act('reset')
    expect(phones).toHaveLength(1)
    return tv.act('begin', { kind, destination: phones[0].id })
  }
  return { tv, mobile, begin, expire }
}

test('TV only lists a ready phone with the same confirmed profile and both can cancel', async () => {
  const { tv, mobile, begin, expire } = await devices(useFixture())
  expect((await tv.act('status')).phones).toEqual([])
  expect(
    (await tv.raw('begin', { kind: 'zip', destination: 'other' })).status,
  ).toBe(403)
  expect((await mobile.raw('listen', { person: 'teo' })).status).toBe(403)
  const { operation } = await begin('import')
  await mobile.act('cancel', { operation })
  expect((await tv.act('status')).stage).toBe('cancelled')
  expect(
    (await tv.act('begin', { kind: 'import', destination: 'local' })).stage,
  ).toBe('select')
  await tv.act('cancel', { operation: (await tv.act('status')).operation })
  expire()
  expect((await tv.raw('status')).status).toBe(403)
})

test('phone uploads a fixture, only TV sees and applies the preview, reconnect reads the committed result', async () => {
  const { tv, mobile, begin } = await devices(useFixture())
  const { operation } = await begin('import')
  const file = new Blob([
    'Const,Your Rating,Date Rated,Title\ntt9028501,8,2025-01-04,Cais\n',
  ])
  const uploaded = await mobile.act(
    'upload',
    { operation, original: 'ratings.csv' },
    file,
  )
  expect(uploaded).not.toHaveProperty('report')
  expect(await tv.act('status')).toMatchObject({
    stage: 'preview',
    report: { source: 'imdb' },
  })
  expect((await mobile.raw('confirm', { operation })).status).toBe(403)
  const next = 'a'.repeat(64)
  expect((await tv.raw('confirm', { operation, next })).status).toBe(200)
  expect((await tv.raw('confirm', { operation })).status).toBe(403)
  expect(await tv.act('status', { proof: next })).toMatchObject({
    stage: 'done',
    report: { source: 'imdb' },
  })
  expect((await tv.raw('confirm', { operation })).status).toBe(403)
})

test('paired phone saves only a confirmed CSV or ZIP and returns the backup for TV restore', async () => {
  const { tv, mobile, begin } = await devices(useFixture())
  async function download(kind: string) {
    const { operation } = await begin(kind)
    expect((await mobile.raw('download', { operation })).status).toBe(403)
    await tv.act('confirm', { operation })
    const { content } = await mobile.act('download', { operation })
    expect(content).toContain(kind === 'zip' ? 'UEs' : 'tt')
    await mobile.act('finish', { operation, saved: true })
    expect(await tv.act('status')).toMatchObject({ stage: 'done', kind })
    return content
  }
  await download('imdb')
  const content = await download('zip')
  const restore = await begin('restore')
  const fields = { operation: restore.operation }
  await mobile.act(
    'upload',
    { ...fields, original: 'backup.zip' },
    new Blob([Buffer.from(content, 'base64')]),
  )
  expect(await tv.act('status')).toMatchObject({
    stage: 'preview',
    report: { sameAccount: true },
  })
  expect(await tv.act('confirm', fields)).toMatchObject({
    stage: 'done',
    report: { sameAccount: true },
  })
  expect((await tv.raw('confirm', fields)).status).toBe(403)
})

test('local CSV mapping is previewed on TV and cancellation consumes the selection', async () => {
  const { tv } = await devices(useFixture())
  const { operation } = await tv.act('begin', {
    kind: 'import',
    destination: 'local',
  })
  const csv = new Blob(['Obra,Dia,ID\nCais,2025-01-04,tt9028501\n'])
  expect(
    await tv.act('upload', { operation, original: 'seen.csv' }, csv),
  ).toMatchObject({ stage: 'map', columns: ['Obra', 'Dia', 'ID'] })
  expect(
    await tv.act('map', {
      operation,
      mapping: {
        tipo: 'vistos',
        'col-titulo': 'Obra',
        'col-data': 'Dia',
        'col-imdb': 'ID',
      },
    }),
  ).toMatchObject({ stage: 'preview', report: { source: 'csv' } })
  expect(await tv.act('cancel', { operation })).toMatchObject({
    stage: 'cancelled',
  })
  expect((await tv.raw('confirm', { operation })).status).toBe(403)
})

test('anime lists from a phone show only counts or a safe refusal on the TV', async () => {
  const { tv, mobile, begin } = await devices(useFixture())
  const manga = '<manga><manga_title>private</manga_title></manga>'
  const anime =
    '<anime><series_animedb_id>912378</series_animedb_id><series_title>private</series_title><my_status>Completed</my_status></anime>'
  for (const [rows, says] of [
    [manga, { stage: 'failed', refusal: 'anime_manga' }],
    [anime + manga, { stage: 'preview', report: { manga: 1 } }],
  ] as const) {
    const { operation } = await begin('import')
    await mobile.act(
      'upload',
      { operation, original: 'kitsu-private-anime.xml' },
      new Blob([`<myanimelist>${rows}</myanimelist>`]),
    )
    const status = await tv.act('status')
    expect(status).toMatchObject(says)
    expect(JSON.stringify(status)).not.toContain('private')
  }
})

test('a TV asks for the missing AniList scale before previewing and applying the same file', async () => {
  const { tv, mobile, begin } = await devices(useFixture())
  const { operation } = await begin('import')
  await mobile.act(
    'upload',
    { operation, original: 'private.json' },
    new Blob([
      JSON.stringify({
        lists: [{ series_type: 0, series_id: 912378, status: 2, score: 4 }],
        messages: ['private'],
      }),
    ]),
  )
  const status = await tv.act('status')
  expect(status).toMatchObject({ stage: 'scale' })
  expect(JSON.stringify(status)).not.toContain('private')
  expect(await tv.act('scale', { operation, scale: '5' })).toMatchObject({
    stage: 'preview',
    report: { source: 'anilist', outside: 1 },
  })
  expect(await tv.act('confirm', { operation })).toMatchObject({
    stage: 'done',
    report: { source: 'anilist' },
  })
})

test('the TV rejects a partial AniList account before keeping the file or its name', async () => {
  const { tv, mobile, begin } = await devices(useFixture())
  const { operation } = await begin('import')
  await mobile.act(
    'upload',
    { operation, original: 'private.csv' },
    new Blob(['{"user":{},"messages":["private"],"activity":[]}']),
  )
  const status = await tv.act('status')
  expect(status).toMatchObject({ stage: 'failed', refusal: 'anime_json' })
  expect(JSON.stringify(status)).not.toContain('private')
  expect((await tv.raw('confirm', { operation })).status).toBe(403)
})

test('a raw gzip sent from a phone never reaches TV preview or exposes its name', async () => {
  const { tv, mobile, begin } = await devices(useFixture())
  const { operation } = await begin('import')
  await mobile.act(
    'upload',
    { operation, original: 'private.csv' },
    new Blob([new Uint8Array(gzipSync('{"lists":[],"messages":["private"]}'))]),
  )
  const status = await tv.act('status')
  expect(status).toMatchObject({ stage: 'failed', refusal: 'anime_gzip' })
  expect(JSON.stringify(status)).not.toContain('private')
})

test('the TV refuses trailing private data and accepts a complete XML list with a trailing comment', async () => {
  const { mobile, tv, begin } = await devices(useFixture())
  const xml =
    '<myanimelist><myinfo><user_export_type>1</user_export_type></myinfo><anime><series_animedb_id>912378</series_animedb_id><my_status>Completed</my_status></anime><manga><manga_title><![CDATA[private]]></manga_title></manga></myanimelist>'
  for (const suffix of ['{"messages":["private"]}', '<!--end-->']) {
    const { operation } = await begin('import')
    await mobile.act(
      'upload',
      { operation, original: 'private.csv' },
      new Blob([xml + suffix]),
    )
    const status = await tv.act('status')
    expect(status).toMatchObject(
      suffix.startsWith('{')
        ? { stage: 'failed', refusal: 'anime_xml' }
        : { stage: 'preview', report: { source: 'kitsu', manga: 1 } },
    )
    expect(JSON.stringify(status)).not.toContain('private')
  }
})

test('unsupported encodings and wrapped accounts never reach the TV', async () => {
  const { tv, mobile, begin } = await devices(useFixture())
  const data = '{"messages":["private"],"lists":[]}'
  for (const bytes of [
    new Uint8Array(Buffer.from('\uFEFF' + data, 'utf16le')),
    '[' + data + ']',
    '{"movies":[' + data + ']}',
  ]) {
    const { operation } = await begin('import')
    await mobile.act(
      'upload',
      { operation, original: 'private.csv' },
      new Blob([bytes]),
    )
    const status = await tv.act('status')
    expect(status.stage).toBe('failed')
    expect(JSON.stringify(status)).not.toContain('private')
  }
})
