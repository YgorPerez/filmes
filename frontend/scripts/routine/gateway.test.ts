// The door of the agent's sandbox (#2933): what passes to the model's API with the owner's login, and what does not.

import { createServer, request, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vite-plus/test'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'
import { openGateway } from './gateway.ts'

const text = (said: string) => ({ type: 'text', text: said })
const TOOL = { name: 'Bash', description: 'runs', input_schema: {} }

/** What Claude Code 2.1.356 sends with the agent's flags, shortened. */
const TURN = {
  model: 'claude-opus-5-6',
  messages: [
    { role: 'user', content: [text('hello')] },
    { role: 'system', content: 'more', output_config: { effort: 'medium' } },
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: '', signature: 'x' },
        { type: 'tool_use', id: 't1', name: 'Read', input: { url: 'any' } },
      ],
    },
    {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 't1',
          content: [
            {
              type: 'image',
              source: { type: 'base64', media_type: 'image/png', data: 'AA' },
            },
          ],
          cache_control: { type: 'ephemeral', ttl: '1h' },
        },
      ],
    },
  ],
  system: [text('You are an agent')],
  tools: [TOOL, { ...TOOL, name: 'Later', defer_loading: true }],
  metadata: { user_id: 'x' },
  max_tokens: 128_000,
  thinking: { type: 'adaptive', display: 'omitted' },
  context_management: {
    edits: [{ type: 'clear_thinking_20251015', keep: 'all' }],
  },
  output_config: { effort: 'medium' },
  stream: true,
}

async function door() {
  const got: { url: string; headers: IncomingHttpHeaders; body: string }[] = []
  const api = createServer((asked, response) => {
    let body = ''
    asked
      .on('data', (part) => (body += String(part)))
      .on('end', () => {
        got.push({ url: asked.url!, headers: asked.headers, body })
        response.end('{}')
      })
  })
  await new Promise<void>((ready) => api.listen(0, '127.0.0.1', ready))
  const socket = join(tempFolder('door'), 'model')
  const gateway = await openGateway({
    socket,
    login: 'the-login',
    hosts: [],
    api: `http://127.0.0.1:${(api.address() as AddressInfo).port}`,
  })
  onTestFinished(() => {
    gateway.close()
    api.close()
  })
  const ask = (
    body: unknown,
    {
      path = '/v1/messages?beta=true',
      method = 'POST',
      headers = {},
    }: {
      path?: string
      method?: string
      headers?: Record<string, string>
    } = {},
  ) =>
    new Promise<number>((answered, failed) => {
      const sent = request(
        { socketPath: socket, path, method, headers, agent: false },
        (answer) => {
          answer.resume()
          answered(answer.statusCode!)
        },
      )
      sent.on('error', failed)
      sent.end(typeof body === 'string' ? body : JSON.stringify(body))
    })
  return { ask, got }
}

test('a turn of Claude Code passes, with the login put in outside', async () => {
  const { ask, got } = await door()
  const headers = {
    authorization: 'Bearer inside',
    'x-api-key': 'inside',
    cookie: 'inside',
    'anthropic-version': '2023-06-01',
    'anthropic-beta': 'oauth-2025-04-20',
  }
  expect(await ask(TURN, { headers })).toBe(200)
  expect(await ask({ ...TURN, tools: [{ ...TOOL, type: 'custom' }] })).toBe(200)
  expect(
    await ask(
      { model: TURN.model, messages: TURN.messages },
      { path: '/v1/messages/count_tokens?beta=true' },
    ),
  ).toBe(200)
  expect(JSON.parse(got[0]!.body)).toEqual(TURN)
  expect(got[0]!.headers).toMatchObject({
    authorization: 'Bearer the-login',
    'anthropic-version': '2023-06-01',
    'anthropic-beta': 'oauth-2025-04-20',
  })
  expect(JSON.stringify(got[0]!.headers)).not.toContain('inside')
})

test('what the provider would run, fetch or keep never passes, nor does anything unknown', async () => {
  const { ask, got } = await door()
  const content = (block: object) => ({
    ...TURN,
    messages: [{ role: 'user', content: [block] }],
  })
  const inResult = (block: object) =>
    content({ type: 'tool_result', tool_use_id: 't1', content: [block] })
  const byUrl = { type: 'url', url: 'https://example.org/?what=was-read' }
  const refused: [string, unknown][] = [
    ['mcp', { ...TURN, mcp_servers: [{ type: 'url', url: 'https://x.org' }] }],
    ['container', { ...TURN, container: 'c1' }],
    ['an unknown field', { ...TURN, something_new: true }],
    ...[
      'web_fetch_20250910',
      'web_search_20250305',
      'code_execution_20250825',
      'mcp_toolset',
      'bash_20250124',
      null,
      ['custom'],
    ].map((type): [string, unknown] => [
      `tool ${String(type)}`,
      { ...TURN, tools: [TOOL, { ...TOOL, type }] },
    ]),
    ['tools that are no list', { ...TURN, tools: { type: 'web_fetch' } }],
    ['a tool that is no object', { ...TURN, tools: ['web_fetch'] }],
    ['an image by url', content({ type: 'image', source: byUrl })],
    ['a document by url', content({ type: 'document', source: byUrl })],
    ['one in a result', inResult({ type: 'image', source: byUrl })],
    [
      'a file of the account',
      content({ type: 'document', source: { type: 'file', file_id: 'f' } }),
    ],
    ['an upload', content({ type: 'container_upload', file_id: 'f' })],
    ['an unknown block', inResult({ type: 'something_new' })],
    ['a block with more', content({ ...text('x'), fetch: 'https://x.org' })],
    [
      'a system by url',
      { ...TURN, system: [{ type: 'image', source: byUrl }] },
    ],
    [
      'a tool in a message',
      {
        ...TURN,
        messages: [
          { role: 'system', content: 'x', tools: [{ type: 'web_fetch' }] },
        ],
      },
    ],
    ['no JSON', 'not json'],
    ['a list', []],
    ['nothing', ''],
  ]
  for (const [what, body] of refused)
    expect([what, await ask(body)]).toEqual([what, 403])
  for (const path of [
    '/v1/messages/batches',
    '/v1/files',
    '/v1/models',
    '/v1/messages?beta=true&x=1',
    '/v1/organizations',
  ])
    expect([path, await ask(TURN, { path })]).toEqual([path, 403])
  expect(await ask('', { method: 'GET' })).toBe(403)
  expect(await ask(TURN, { headers: { 'content-encoding': 'gzip' } })).toBe(403)
  expect(got).toEqual([])
})
