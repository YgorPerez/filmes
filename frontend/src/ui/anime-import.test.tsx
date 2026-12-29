// @vitest-environment happy-dom
import { gzipSync } from 'node:zlib'
import {
  receiveFailures,
  type FailureReceiver,
} from '@filmes/finder/failure-report'
import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi, onTestFinished } from 'vite-plus/test'
import type { CsvPreviewer } from '#/content/import-form'
import * as imports from '#/content/import-actions'
import { showScreen } from '../../test/show-screen'
import { CsvMapper } from './imports'
import { PersonImportsScreen } from './people'
import { IMPORTS } from './screens/imports.fixture'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})
test.each([
  [new TypeError('Failed to fetch private.xml'), 'network_error'],
  [new DOMException('private', 'TimeoutError'), 'timeout_error'],
  [new DOMException('private', 'AbortError'), 'operation_error'],
  [new Error('private title'), 'unknown_error'],
] as const)(
  'a failed anime preview reports only the kind of failure and lets her try again (%s)',
  async (error, code) => {
    const send = vi.fn<FailureReceiver['send']>()
    onTestFinished(receiveFailures({ leaves: async () => true, send }))
    vi.spyOn(imports, 'animeListMutation').mockRejectedValue(error)
    await showScreen(
      '/meu-gosto/importar',
      <PersonImportsScreen slug="bruno" page={IMPORTS} opened="imdb" />,
    )
    await userEvent.upload(
      await screen.findByLabelText('Lista de anime'),
      new File([xml], 'private.xml', { type: 'application/xml' }),
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Ver prévia da lista' }),
    )
    await screen.findByText(/O servidor não respondeu/)
    expect(send.mock.calls).toEqual([[{ operation: 'action', code }, []]])
    expect(
      (
        screen.getByRole('button', {
          name: 'Ver prévia da lista',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false)
  },
)

test.each(['private.json', 'private.xml'])(
  'only list fields leave the browser and the chosen scale accompanies confirmation (%s)',
  async (name) => {
    const report = {
      source: 'anilist',
      matched: 1,
      adult: 0,
      manga: 0,
      episodes: 1,
      outside: 0,
      rewatches: 0,
      rewatching: 0,
    } as const
    const send = vi
      .spyOn(imports, 'animeListMutation')
      .mockResolvedValueOnce({
        error: 'anime_scale',
        message: 'Qual era a escala das suas notas no AniList?',
      })
      .mockResolvedValueOnce({
        error: 'anime_scale',
        message: 'Escolha uma escala maior.',
      })
      .mockResolvedValue(report)
    await showScreen(
      '/meu-gosto/importar',
      <PersonImportsScreen slug="bruno" page={IMPORTS} opened="imdb" />,
    )
    const data = {
      user: { display_name: 'private' },
      lists: [
        {
          series_type: 0,
          series_id: 13,
          status: 2,
          score: 4,
          notes: 'private',
        },
      ],
      messages: ['private'],
      activity: ['private'],
      favourites: ['private'],
    }
    await userEvent.upload(
      await screen.findByLabelText('Lista de anime'),
      new File([JSON.stringify(data)], name, { type: 'application/json' }),
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Ver prévia da lista' }),
    )
    await userEvent.click(
      await screen.findByRole('button', { name: '3 pontos' }),
    )
    await screen.findByText('Escolha uma escala maior.')
    await userEvent.click(
      await screen.findByRole('button', { name: '5 pontos' }),
    )
    await userEvent.click(
      await screen.findByRole('button', { name: 'Confirmar importação' }),
    )
    await screen.findByText('Lista importada')
    expect(send.mock.calls.map(([input]) => input.data.get('escala'))).toEqual([
      null,
      '3',
      '5',
      '5',
    ])
    for (const [input] of send.mock.calls) {
      const uploaded = input.data.get('arquivo') as File
      expect(uploaded.name).not.toContain('private')
      expect(await uploaded.text()).not.toContain('private')
    }
  },
)

test.each([
  '{"lists":["private"',
  '{"user":{},"messages":["private"],"activity":[]}',
  '{"lists":[{"series_id":1,"progress":1e400}]}',
])(
  'a partial or invalid export never leaves the anime picker (%s)',
  async (content) => {
    const reported = vi.fn<FailureReceiver['send']>()
    onTestFinished(
      receiveFailures({ leaves: async () => true, send: reported }),
    )
    const send = vi
      .spyOn(imports, 'animeListMutation')
      .mockRejectedValue(new Error('unexpected upload'))
    await showScreen(
      '/meu-gosto/importar',
      <PersonImportsScreen slug="bruno" page={IMPORTS} opened="imdb" />,
    )
    await userEvent.upload(
      await screen.findByLabelText('Lista de anime'),
      new File([content], 'private.json', { type: 'application/json' }),
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Ver prévia da lista' }),
    )
    await screen.findByText('O JSON não é uma lista válida do AniList.')
    expect(send).not.toHaveBeenCalled()
    expect(reported).toHaveBeenCalledExactlyOnceWith(
      {
        operation: 'action',
        code: content.endsWith('}') ? 'anime_json' : 'anime_json_syntax',
      },
      [],
    )
    expect(JSON.stringify(reported.mock.calls)).not.toContain('private')
  },
)

test.each([
  { kind: 'owner', name: 'export.csv', action: undefined },
  {
    kind: 'guest',
    name: 'export.txt',
    action: '/participar/importar/enviar?de=csv',
  },
])(
  'the $kind CSV picker drops a disguised AniList export before mapping or preview',
  async ({ name, action }) => {
    const preview = vi
      .fn<CsvPreviewer>()
      .mockResolvedValue({ ok: false, message: 'Prévia recebida' })
    const owner = vi
      .spyOn(imports, 'importActionSubmit')
      .mockRejectedValue(new Error('unexpected upload'))
    const guest = vi
      .spyOn(imports, 'guestImportSubmit')
      .mockRejectedValue(new Error('unexpected upload'))
    await showScreen(
      '/meu-gosto/importar',
      <CsvMapper slug="bruno" preview={preview} {...(action && { action })} />,
    )
    const input = await screen.findByLabelText('Arquivo CSV')
    const csv = 'Título,Ano,Nota\nCais,2025,8'
    await userEvent.upload(input, new File([csv], 'valid.csv'))
    await screen.findByRole('button', { name: 'Ver a prévia' })
    const data = JSON.stringify(
      {
        lists: [{ series_type: 0, series_id: 123, status: 2 }],
        messages: ['private'],
      },
      null,
      2,
    )
    await userEvent.upload(
      input,
      new File(['\uFEFF' + data], name, { type: 'text/plain' }),
    )
    await screen.findByText('Esse arquivo não é um CSV.')
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Ver a prévia' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Importar' })).toBeNull()
    await userEvent.upload(
      input,
      new File([new Uint8Array(gzipSync(data))], name),
    )
    await screen.findByText('Esse arquivo não é um CSV.')
    expect(screen.queryByRole('combobox')).toBeNull()
    await userEvent.upload(input, new File([xml + account], name))
    await screen.findByText('Esse arquivo não é um CSV.')
    expect(screen.queryByRole('combobox')).toBeNull()
    for (const encoded of [
      new Uint8Array(Buffer.from('\uFEFF' + data, 'utf16le')),
      '[' + data + ']',
    ]) {
      await userEvent.upload(input, new File([encoded], name))
      await screen.findByText('Esse arquivo não é um CSV.')
      expect(screen.queryByRole('combobox')).toBeNull()
    }
    expect(preview).not.toHaveBeenCalled()
    expect(owner).not.toHaveBeenCalled()
    expect(guest).not.toHaveBeenCalled()
    await userEvent.upload(input, new File([csv], 'valid.csv'))
    await userEvent.click(
      await screen.findByRole('button', { name: 'Ver a prévia' }),
    )
    await screen.findByText('Prévia recebida')
    expect(preview).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ text: csv }),
    )
  },
)

const xml =
  '<myanimelist><anime><series_animedb_id>1</series_animedb_id><my_status>Watching</my_status></anime></myanimelist>'
const account = '{"lists":[],"messages":["private"]}'
test('only decompressed list XML leaves the anime picker, including when gzip files are renamed', async () => {
  const reported = vi.fn<FailureReceiver['send']>()
  onTestFinished(receiveFailures({ leaves: async () => true, send: reported }))
  const send = vi
    .spyOn(imports, 'animeListMutation')
    .mockResolvedValue({ error: 'anime_xml', message: 'Lista recebida' })
  await showScreen(
    '/meu-gosto/importar',
    <PersonImportsScreen slug="bruno" page={IMPORTS} opened="imdb" />,
  )
  const input = await screen.findByLabelText('Lista de anime')
  const check = async (bytes: Uint8Array, name: string) => {
    await userEvent.upload(input, new File([new Uint8Array(bytes)], name))
    await userEvent.click(
      screen.getByRole('button', { name: 'Ver prévia da lista' }),
    )
  }
  for (const bytes of [
    gzipSync(account),
    gzipSync(xml + account),
    Buffer.from(xml + account),
    Buffer.from(xml.replace('Watching', 'Watching-private')),
    gzipSync(xml.replace('</anime>', '<my_score>private</my_score></anime>')),
    gzipSync('<myanimelist><anime>' + account + '</anime></myanimelist>'),
    gzipSync('<myanimelist><anime><a><b/></a></anime></myanimelist>'),
    Buffer.concat([gzipSync(xml), Buffer.from(account)]),
    Buffer.concat([gzipSync(xml), gzipSync(account)]),
    gzipSync('<wrong/>'),
    gzipSync(xml).subarray(0, 10),
    gzipSync(' '.repeat(20 * 1024 * 1024) + xml),
  ]) {
    await check(bytes, 'lista.gz')
    await screen.findByText(
      'Escolha o XML ou XML.gz do MyAnimeList ou do Kitsu.',
    )
    expect(send).not.toHaveBeenCalled()
  }
  await check(gzipSync(account), 'lista.xml')
  await screen.findByText('Escolha o XML ou XML.gz do MyAnimeList ou do Kitsu.')
  expect(send).not.toHaveBeenCalled()
  expect(reported).toHaveBeenCalledWith(
    { operation: 'action', code: 'anime_xml' },
    [],
  )
  expect(reported).toHaveBeenCalledWith(
    { operation: 'action', code: 'anime_gzip' },
    [],
  )
  expect(JSON.stringify(reported.mock.calls)).not.toContain('private')
  const exported =
    xml
      .replace('Watching', '<![CDATA[Watching]]>')
      .replace(
        '</anime>',
        '<messages>' +
          account +
          '</messages><my_comments>private</my_comments><my_finish_date/></anime>',
      ) + '<!--end-->'
  await check(gzipSync(exported), 'lista.gz')
  await screen.findByText('Lista recebida')
  const uploaded = send.mock.calls[0]![0].data.get('arquivo') as File
  expect(await uploaded.text()).toBe(xml)
  const kitsu =
    '<?xml version="1.0"?><myanimelist><myinfo><user_export_type>1</user_export_type></myinfo><anime><series_animedb_id>1</series_animedb_id><my_status>Watching</my_status></anime><manga><manga_title>Example</manga_title></manga></myanimelist>'
  await check(gzipSync(kitsu), 'lista.xml')
  await screen.findByText('Lista recebida')
  const second = send.mock.calls[1]![0].data.get('arquivo') as File
  expect(await second.text()).toBe(
    '<myanimelist><myinfo><user_export_type>1</user_export_type></myinfo><anime><series_animedb_id>1</series_animedb_id><my_status>Watching</my_status></anime><manga/></myanimelist>',
  )
  // Her manga list goes nowhere, and there is nothing to confirm.
  await check(
    gzipSync(
      '<myanimelist><manga><manga_id>1</manga_id></manga></myanimelist>',
    ),
    'lista.gz',
  )
  await screen.findByText(/^Este arquivo é a lista de mangás/)
  expect(
    screen.queryByRole('button', { name: 'Confirmar importação' }),
  ).toBeNull()
  expect(send).toHaveBeenCalledTimes(2)
  await check(Buffer.from(exported), 'lista.xml')
  await screen.findByText('Lista recebida')
  const plain = send.mock.calls[2]![0].data.get('arquivo') as File
  expect(await plain.text()).toBe(xml)
})

test('the page that waits for MyAnimeList’s file asks for it alone, and leads back to send it (#5146)', async () => {
  vi.spyOn(imports, 'animeListMutation').mockResolvedValue({
    source: 'myanimelist',
    matched: 1,
    adult: 0,
    manga: 0,
    episodes: 1,
    outside: 0,
    rewatches: 0,
    rewatching: 0,
  })
  await showScreen(
    '/meu-gosto/importar',
    <PersonImportsScreen
      slug="bruno"
      page={{ ...IMPORTS, own: true }}
      opened="myanimelist"
    />,
  )
  expect(document.querySelectorAll('input[type="file"]')).toHaveLength(1)
  const input = await screen.findByLabelText<HTMLInputElement>(
    'Arquivo do MyAnimeList',
  )
  // Android's picker goes by the type the file was saved with.
  expect(input.accept.split(',')).toEqual(
    expect.arrayContaining(['application/gzip', 'application/octet-stream']),
  )
  await userEvent.upload(
    input,
    new File([new Uint8Array(gzipSync(xml))], 'animelist_1.xml.gz', {
      type: 'application/octet-stream',
    }),
  )
  const back = () =>
    screen.queryByRole('link', { name: 'Ir para Serviços conectados' })
  await userEvent.click(
    screen.getByRole('button', { name: 'Ver prévia da lista' }),
  )
  await screen.findByText('Prévia · Nada foi salvo')
  expect(back()).toBeNull()
  await userEvent.click(
    screen.getByRole('button', { name: 'Confirmar importação' }),
  )
  await screen.findByText('Lista importada')
  expect(back()?.getAttribute('href')).toBe(
    '/servicos?servico=myanimelist#myanimelist',
  )
})

test.each([
  ['myanimelist', /^Se o MyAnimeList está conectado, o envio começa sozinho/],
  ['anilist', /^A lista do AniList entrou no Finder, mas o envio/],
  ['kitsu', /^A lista do Kitsu entrou no Finder, mas o envio/],
] as const)(
  'the send begins by itself only after a file of MyAnimeList (%s, #5146)',
  async (source, words) => {
    vi.spyOn(imports, 'animeListMutation').mockResolvedValue({
      source,
      matched: 1,
      adult: 0,
      manga: 0,
      episodes: 1,
      outside: 0,
      rewatches: 0,
      rewatching: 0,
    })
    await showScreen(
      '/meu-gosto/importar',
      <PersonImportsScreen
        slug="bruno"
        page={{ ...IMPORTS, own: true }}
        opened="myanimelist"
      />,
    )
    await userEvent.upload(
      await screen.findByLabelText('Arquivo do MyAnimeList'),
      new File([xml], 'lista.xml', { type: 'application/xml' }),
    )
    for (const name of ['Ver prévia da lista', 'Confirmar importação'])
      await userEvent.click(await screen.findByRole('button', { name }))
    await screen.findByText(words)
    expect(screen.queryAllByText(/envio começa sozinho/)).toHaveLength(
      source === 'myanimelist' ? 1 : 0,
    )
  },
)
