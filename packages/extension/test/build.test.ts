import { inflateRawSync } from 'node:zlib'
import { expect, it } from 'vite-plus/test'
import { extensionFiles } from '../src/build.ts'
import { PRODUCTION } from '../src/manifest.ts'
import { zip } from '../src/zip.ts'

const files = extensionFiles(PRODUCTION)
const text = (name: string) => files[name]!.toString()

it('the published extension reaches only the Finder and Real-Debrid', () => {
  const said = JSON.parse(text('manifest.json')) as Record<string, unknown>
  expect(said).toMatchObject({
    permissions: ['declarativeNetRequestWithHostAccess'],
    host_permissions: [
      'https://finder.temestudo.cloud/*',
      'https://*.real-debrid.com/*',
    ],
    content_scripts: [
      { matches: ['https://finder.temestudo.cloud/*'], js: ['presence.js'] },
    ],
  })
  for (const none of ['background', 'action', 'optional_permissions'])
    expect(said).not.toHaveProperty(none)
  const rules = JSON.parse(text('rules.json')) as { condition: unknown }[]
  expect(rules.map((rule) => rule.condition)).toEqual([
    {
      initiatorDomains: ['finder.temestudo.cloud'],
      requestDomains: ['real-debrid.com'],
      resourceTypes: ['xmlhttprequest'],
    },
  ])
})

it('the ZIP for the store gives each file back', () => {
  const packed = zip(files)
  let at = 0
  for (const [name, content] of Object.entries(files)) {
    const size = packed.readUInt32LE(at + 18)
    const data = at + 30 + name.length
    expect(packed.toString('utf8', at + 30, data)).toBe(name)
    expect(inflateRawSync(packed.subarray(data, data + size))).toEqual(content)
    at = data + size
  }
  expect(packed.readUInt32LE(packed.length - 6)).toBe(at)
})
