import { describe, expect, it } from 'vite-plus/test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import {
  OPTIONAL_MEDIA,
  XML_READER,
  auditChunks,
  auditDevelopment,
  bundledBy,
  readNotices,
  type ChunkFacts,
} from './third-party-notices'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'

const nm = (path: string) => `/repo/node_modules/.pnpm/x/node_modules/${path}`

const entry: ChunkFacts = {
  fileName: 'assets/main.js',
  isEntry: true,
  facadeModuleId: '/repo/frontend/src/client.tsx',
  imports: [],
  moduleIds: ['/repo/frontend/src/client.tsx', nm('react/index.js')],
}
const route: ChunkFacts = {
  fileName: 'assets/filme.js',
  isEntry: false,
  facadeModuleId: '/repo/frontend/src/routes/filme/$id.tsx?tsr-split=component',
  imports: ['assets/main.js'],
  moduleIds: ['/repo/frontend/src/routes/filme/$id.tsx?tsr-split=component'],
}
const player: ChunkFacts = {
  fileName: 'assets/finder-player.js',
  isEntry: false,
  facadeModuleId: '/repo/frontend/src/ui/finder-player.tsx',
  imports: ['assets/main.js'],
  moduleIds: [
    '/repo/frontend/src/ui/finder-player.tsx',
    nm('@videojs/react/dist/index.js'),
  ],
}
const audio: ChunkFacts = {
  fileName: 'assets/embedded-audio-stream.js',
  isEntry: false,
  facadeModuleId: '/repo/frontend/src/ui/embedded-audio-stream.ts',
  imports: ['assets/main.js'],
  moduleIds: [
    '/repo/frontend/src/ui/embedded-audio-stream.ts',
    nm('mediabunny/dist/bundles/mediabunny.mjs'),
  ],
}

// Mediabunny's `import('node:fs')` stub: a chunk with no code of its own
// that re-exports from the media chunk.
const stub: ChunkFacts = {
  fileName: 'assets/__vite-browser-external.js',
  isEntry: false,
  facadeModuleId: '__vite-browser-external',
  imports: ['assets/embedded-audio-stream.js'],
  moduleIds: [],
}
const lazy: ChunkFacts = {
  fileName: 'assets/new-codec.js',
  isEntry: false,
  facadeModuleId: nm('shiny-codec/index.js'),
  imports: [],
  moduleIds: [nm('shiny-codec/index.js'), nm('@scope/wasm-bits/a.js')],
}

describe('auditChunks', () => {
  it('passes optional media loaded on demand beside direct play', () => {
    expect(auditChunks([entry, route, player, audio, stub])).toEqual([])
  })

  it('passes the XML reader only when loaded on demand', () => {
    const xml = {
      ...lazy,
      fileName: 'assets/anime-xml.js',
      moduleIds: [nm('saxes/saxes.js'), nm('xmlchars/xml/1.0/ed5.js')],
    }
    expect(auditChunks([entry, route, xml])).toEqual([])
    expect(auditChunks([{ ...route, imports: [xml.fileName] }, xml])).toEqual([
      expect.stringMatching(/^saxes .*imports statically/),
      expect.stringMatching(/^xmlchars .*imports statically/),
    ])
  })

  it('names an on-demand package that has no notices entry', () => {
    expect(auditChunks([entry, route, player, lazy])).toEqual([
      expect.stringMatching(
        /^shiny-codec .*assets\/new-codec\.js.*no notices entry/,
      ),
      expect.stringMatching(/^@scope\/wasm-bits .*no notices entry/),
    ])
  })

  it('refuses optional media in the entry, a route or a chunk they import', () => {
    const inEntry = {
      ...entry,
      moduleIds: [...entry.moduleIds, nm('webtorrent/dist/webtorrent.min.js')],
    }
    const inRoute = {
      ...route,
      moduleIds: [...route.moduleIds, nm('@mediabunny/ac3/dist/x.mjs')],
    }
    const pulled = { ...player, imports: ['assets/embedded-audio-stream.js'] }
    expect(auditChunks([inEntry, inRoute, pulled, audio])).toEqual([
      expect.stringMatching(/^webtorrent .*assets\/main\.js.*normal bundle/),
      expect.stringMatching(
        /^@mediabunny\/ac3 .*assets\/filme\.js.*normal bundle/,
      ),
      expect.stringMatching(
        /^mediabunny .*assets\/embedded-audio-stream\.js.*assets\/finder-player\.js/,
      ),
    ])
  })

  it('passes a library that media readers share, unless direct play loads one', () => {
    const shared = {
      ...lazy,
      fileName: 'assets/src.js',
      facadeModuleId: null,
      moduleIds: [nm('mediabunny/dist/bundles/mediabunny.mjs')],
    }
    const reader = {
      ...lazy,
      fileName: 'assets/decode-alignment.js',
      facadeModuleId: '/repo/frontend/src/ui/decode-alignment.ts',
      imports: [shared.fileName],
      moduleIds: ['/repo/frontend/src/ui/decode-alignment.ts'],
    }
    expect(auditChunks([entry, route, player, shared, reader])).toEqual([])
    const pulled = { ...player, imports: [reader.fileName] }
    expect(auditChunks([entry, route, pulled, shared, reader])).toEqual([
      expect.stringMatching(
        /^decode-alignment .*assets\/finder-player\.js imports statically/,
      ),
    ])
  })

  it('refuses a chunk that mixes optional media with other libraries', () => {
    const mixed = {
      ...audio,
      moduleIds: [...audio.moduleIds, nm('@videojs/core/dist/a.js')],
    }
    expect(auditChunks([entry, route, player, mixed])).toEqual([
      expect.stringMatching(/^mediabunny .*mixed with @videojs\/core/),
    ])
  })
})

describe('auditDevelopment', () => {
  it('passes a build with no TanStack Devtools', () => {
    expect(auditDevelopment([entry, route, player, audio])).toEqual([])
  })

  it('names each devtools package in a chunk, or left for the server to load', () => {
    const panel = {
      ...lazy,
      fileName: 'assets/devtools.js',
      moduleIds: [
        nm('@tanstack/react-devtools/dist/esm/index.js'),
        nm('@tanstack/router-devtools-core/dist/index.js'),
      ],
    }
    const server = {
      ...entry,
      fileName: 'index.mjs',
      imports: ['@tanstack/react-query-devtools', 'react'],
    }
    expect(auditDevelopment([entry, panel, server])).toEqual([
      expect.stringMatching(
        /^@tanstack\/react-devtools is in assets\/devtools\.js/,
      ),
      expect.stringMatching(
        /^@tanstack\/router-devtools-core is in assets\/devtools\.js/,
      ),
      expect.stringMatching(
        /^@tanstack\/react-query-devtools is in index\.mjs/,
      ),
    ])
  })
})

/** A fake install: `torrent` ships a prebuilt bundle whose source map
 * names installed packages, one only its publisher's build had (`events`)
 * and an MIT one without a license file. */
function prebuiltBundle() {
  const root = tempFolder('notices')
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const pkg = (name: string, license?: string, dependencies = {}) =>
    JSON.stringify({ name, version: '1.0.0', license, dependencies })
  write(
    'node_modules/torrent/package.json',
    pkg('torrent', 'MIT', { peer: '1', tiny: '2' }),
  )
  write('node_modules/torrent/LICENSE', 'MIT, Torrent authors')
  write(
    'node_modules/torrent/dist/b.js.map',
    JSON.stringify({
      sources: [
        'webpack://torrent/./index.js',
        'webpack://torrent/./node_modules/peer/index.js',
        'webpack://torrent/./node_modules/peer/node_modules/@x/wire/a.js',
        'webpack://torrent/./node_modules/tiny/index.js',
        'webpack://torrent/./node_modules/events/events.js',
      ],
    }),
  )
  write(
    'node_modules/peer/package.json',
    pkg('peer', 'ISC', { '@x/wire': '1' }),
  )
  write('node_modules/peer/LICENSE.md', 'ISC, Peer authors')
  write('node_modules/@x/wire/package.json', pkg('@x/wire', 'MIT'))
  write('node_modules/@x/wire/COPYING', 'MIT, Wire authors')
  write(
    'node_modules/tiny/package.json',
    JSON.stringify({
      name: 'tiny',
      version: '2.0.0',
      license: 'MIT',
      author: 'Tiny Dev <tiny@example.com> (https://example.com)',
    }),
  )
  const registry = {
    torrent: { use: 'P2P', embedded: bundledBy('dist/b.js.map') },
  }
  return { root, registry }
}

describe('readNotices', () => {
  const app = resolve(import.meta.dirname, '..')

  it('credits the anime XML reader and its character tables', () => {
    const notices = readNotices(undefined, XML_READER)
    expect(notices.find(({ name }) => name === 'saxes')).toMatchObject({
      license: 'ISC',
      texts: [
        {
          text: expect.stringContaining(
            'Copyright (c) Isaac Z. Schlueter and Contributors',
          ),
        },
      ],
    })
    expect(notices.find(({ name }) => name === 'xmlchars')).toMatchObject({
      license: 'MIT',
      texts: [
        {
          text: expect.stringContaining(
            'Copyright Louis-Dominique Dubeau and contributors to xmlchars',
          ),
        },
      ],
    })
  })

  it('links the AC-3 decoder to the exact FFmpeg source and build recipe', () => {
    const [ac3] = readNotices([app], {
      '@mediabunny/ac3': OPTIONAL_MEDIA['@mediabunny/ac3']!,
    })
    expect(ac3).toMatchObject({ name: '@mediabunny/ac3', license: 'MPL-2.0' })
    expect(ac3!.texts[0]!.text).toMatch(/^Mozilla Public License Version 2\.0/)
    const [ffmpeg, emscripten] = ac3!.includes
    expect(ffmpeg).toMatchObject({
      license: 'LGPL-2.1-or-later',
      source:
        'https://github.com/FFmpeg/FFmpeg/tree/60a2818f76dcd1fee3155b1791304af104a0fc1b',
    })
    expect(ffmpeg!.build!.map(({ url }) => url)).toEqual([
      'https://github.com/FFmpeg/FFmpeg/tree/60a2818f76dcd1fee3155b1791304af104a0fc1b',
      `https://github.com/Vanilagy/mediabunny/blob/v${ac3!.version}/packages/ac3/patches/ffmpeg-ac3-encoder-audio-frame-queue.patch`,
      `https://github.com/Vanilagy/mediabunny/blob/v${ac3!.version}/packages/ac3/src/bridge.c`,
      `https://github.com/Vanilagy/mediabunny/blob/v${ac3!.version}/packages/ac3/README.md#building-and-development`,
    ])
    expect(ffmpeg!.texts.map(({ text }) => text)).toEqual([
      expect.stringContaining('GNU LESSER GENERAL PUBLIC LICENSE'),
      expect.stringContaining('(LGPL v2.1+)'),
    ])
    expect(emscripten).toMatchObject({ license: 'MIT OR NCSA' })
    expect(emscripten!.texts.map(({ text }) => text)).toEqual([
      expect.stringContaining('University of Illinois/NCSA'),
      expect.stringContaining('Rich Felker'),
    ])
  })

  it('leaves out a library that is not installed', () => {
    expect(readNotices([app], { 'not-a-package-here': { use: 'x' } })).toEqual(
      [],
    )
  })
})

describe('bundledBy', () => {
  it('lists what a prebuilt bundle carries, and refuses one without a license file', () => {
    const { root, registry } = prebuiltBundle()
    const [torrent] = readNotices([root], registry)
    expect(
      torrent!.includes.map(({ name, license, texts }) => [
        name,
        license,
        texts.map(({ text }) => text),
      ]),
    ).toEqual([
      ['@x/wire', 'MIT', ['MIT, Wire authors']],
      // Bundled by the publisher's build, not installed: the copy kept in
      // scripts/notices/.
      ['events', 'MIT', [expect.stringContaining('Copyright Joyent, Inc.')]],
      ['peer', 'ISC', ['ISC, Peer authors']],
      // MIT without a license file: the MIT terms with the package's author.
      [
        'tiny',
        'MIT',
        [
          expect.stringMatching(
            /^MIT License\n\nCopyright \(c\) Tiny Dev\n\nPermission is hereby granted/,
          ),
        ],
      ],
    ])
    rmSync(join(root, 'node_modules/peer/LICENSE.md'))
    expect(() => readNotices([root], registry)).toThrow(
      /peer 1\.0\.0 has no license file/,
    )
  })
})
