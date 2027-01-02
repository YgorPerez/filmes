// Third-party notices for the optional media libraries (#2591, spec #2567).
//
// The player loads some libraries only when a file needs them: Mediabunny to
// switch an MKV's audio track, its AC-3, DTS and TrueHD extensions (FFmpeg WASM
// builds) to convert the audio no browser plays, WebTorrent to play a torrent in the browser, the WebRTC
// voice activity detector to sync a subtitle by the audio. Their
// licenses ask for notices the minifier strips, so this plugin:
//
// - builds `virtual:third-party-notices`, the data of `/creditos/bibliotecas`,
//   from `ON_DEMAND` and the license files the installed packages ship
//   (and the source maps of prebuilt bundles, for what they bundle), with what
//   was copied or ported from a project that is no package here (`COPIED`);
// - checks the client chunks after the build: every third-party package a
//   chunk loads on demand has an entry here, and the optional media stay out
//   of the entry, the route chunks and every chunk those import;
// - checks that no chunk, the browser's or the server's, has TanStack Devtools.
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import type { Plugin } from 'vite-plus'

export type LicenseText = { readonly title: string; readonly text: string }

export type Notice = {
  readonly name: string
  readonly version?: string
  /** SPDX expression. */
  readonly license: string
  readonly source: string
  /** What the Finder does with it, in PT-BR. */
  readonly use?: string
  /** Links to the exact source and the recipe that built a binary. */
  readonly build?: readonly { readonly label: string; readonly url: string }[]
  readonly texts: readonly LicenseText[]
  /** Code inside the package's files that npm does not list as a dependency. */
  readonly includes: readonly Notice[]
}

type Entry = {
  readonly use: string
  readonly via?: string
  readonly embedded?: (dir: string, version: string) => readonly Notice[]
}

const VENDORED = resolve(import.meta.dirname, 'notices')

/** The Emscripten release whose license and musl copyright sit in
 * `scripts/notices/`; the audio builds must name the same one. */
const EMSCRIPTEN = '4.0.21'

const read = (path: string) => readFileSync(path, 'utf8')

const emscriptenNotice = (commit: string): Notice => ({
  name: `Emscripten ${EMSCRIPTEN} (código de ligação e libc musl)`,
  license: 'MIT OR NCSA',
  source: `https://github.com/emscripten-core/emscripten/tree/${commit}`,
  texts: [
    { title: 'LICENSE', text: read(join(VENDORED, 'emscripten-LICENSE.txt')) },
    {
      title: 'musl COPYRIGHT',
      text: read(join(VENDORED, 'musl-COPYRIGHT.txt')),
    },
  ],
  includes: [],
})

/** The FFmpeg build and the Emscripten glue inlined in Mediabunny's decoder
 * package `name`, from the provenance its README records. */
const ffmpegEmbedded =
  (name: string, codecs: string) =>
  (dir: string, version: string): Notice[] => {
    const readme = read(join(dir, 'README.md'))
    const ffmpeg = /FFmpeg \[`([0-9a-f]{40})`\]/.exec(readme)?.[1]
    const emscripten = /Emscripten (\d+\.\d+\.\d+) \(`([0-9a-f]{40})`\)/.exec(
      readme,
    )
    if (!ffmpeg || !emscripten)
      throw new Error(
        `@mediabunny/${name} ${version}: the README no longer records the FFmpeg commit and the Emscripten release of the WASM build. Review the new provenance before shipping it.`,
      )
    if (emscripten[1] !== EMSCRIPTEN)
      throw new Error(
        `@mediabunny/${name} ${version} is built with Emscripten ${emscripten[1]}: replace the license files in frontend/scripts/notices/ with that release's and update EMSCRIPTEN.`,
      )
    const tree = `https://github.com/Vanilagy/mediabunny/blob/v${version}/packages/${name}`
    const licenses = join(dir, 'licenses', 'ffmpeg')
    const patches = join(dir, 'patches')
    return [
      {
        name: `FFmpeg (libavcodec e libavutil, só ${codecs})`,
        license: 'LGPL-2.1-or-later',
        source: `https://github.com/FFmpeg/FFmpeg/tree/${ffmpeg}`,
        build: [
          {
            label: `Código-fonte exato: FFmpeg ${ffmpeg}`,
            url: `https://github.com/FFmpeg/FFmpeg/tree/${ffmpeg}`,
          },
          ...(existsSync(patches) ? readdirSync(patches) : []).map((patch) => ({
            label: `Patch aplicado: ${patch}`,
            url: `${tree}/patches/${patch}`,
          })),
          { label: 'Ponte em C (bridge.c)', url: `${tree}/src/bridge.c` },
          {
            label: 'Receita do build (configure e emcc)',
            url: `${tree}/README.md#building-and-development`,
          },
        ],
        texts: readdirSync(licenses)
          .toSorted()
          .map((file) => ({ title: file, text: read(join(licenses, file)) })),
        includes: [],
      },
      emscriptenNotice(emscripten[2]!),
    ]
  }

/** The versions of hevc.js whose release workflow was read (Emscripten
 * 6.0.8): the packages name no toolchain of their own. */
const HEVC_REVIEWED = {
  '@hevcjs/core': '1.9.3',
  '@hevcjs/mediabunny-plugin': '0.2.0',
}

/** The Emscripten glue of the decoder, in the two packages of hevc.js. */
const hevcEmbedded =
  (name: keyof typeof HEVC_REVIEWED) =>
  (_dir: string, version: string): Notice[] => {
    if (version !== HEVC_REVIEWED[name])
      throw new Error(
        `${name} ${version}: read the Emscripten version in the release workflow of its tag, update the license files in frontend/scripts/notices/ and HEVC_REVIEWED.`,
      )
    return [
      {
        name: 'Emscripten 6.0.8 (código de ligação e libc musl)',
        license: 'MIT OR NCSA',
        source: 'https://github.com/emscripten-core/emscripten/tree/6.0.8',
        texts: [
          {
            title: 'LICENSE',
            text: read(join(VENDORED, 'emscripten-LICENSE.txt')),
          },
          {
            title: 'musl COPYRIGHT',
            text: read(join(VENDORED, 'musl-COPYRIGHT-6.0.8.txt')),
          },
        ],
        includes: [],
      },
    ]
  }

/** Packages a prebuilt bundle carries that its publisher's build took
 * from its own tree (Webpack's `events`, a dev dependency), so they are not
 * installed here. Their license files are in `scripts/notices/`. */
const KEPT: Readonly<
  Record<string, Pick<Notice, 'version' | 'license' | 'source'>>
> = {
  events: {
    version: '3.3.0',
    license: 'MIT',
    source: 'https://github.com/Gozala/events',
  },
  'path-esm': {
    version: '1.0.0',
    license: 'MIT',
    source: 'https://www.npmjs.com/package/path-esm',
  },
}

/** The npm packages a prebuilt bundle carries, from its source map. */
export const bundledBy =
  (map: string) =>
  (dir: string): Notice[] => {
    const { sources } = JSON.parse(read(join(dir, map))) as {
      sources: string[]
    }
    const names = new Set(
      sources
        .map((source) => packageOf(source))
        .filter((name) => name !== undefined),
    )
    const tree = dependencyTree(dir)
    return [...names].toSorted().map((name) => {
      const found = tree.get(name)
      if (found) return packageNotice(found)
      const kept = KEPT[name]
      if (!kept)
        throw new Error(
          `${basename(dir)} bundles ${name}, which is not installed beside it: keep its license in frontend/scripts/notices/ and list it in KEPT.`,
        )
      return {
        name,
        ...kept,
        texts: [
          {
            title: 'LICENSE',
            text: read(join(VENDORED, `${name}-LICENSE.txt`)),
          },
        ],
        includes: [],
      }
    })
  }

/** The optional media libraries, each with what Finder does with it. A
 * package the player loads on demand needs an entry here (or in
 * `NOT_OPTIONAL_MEDIA`), or the build fails. */
export const OPTIONAL_MEDIA: Readonly<Record<string, Entry>> = {
  mediabunny: {
    use: 'Lê o arquivo MKV no navegador e troca a faixa de áudio que toca.',
  },
  '@mediabunny/ac3': {
    use: 'Converte no aparelho o áudio AC-3 e E-AC-3 (Dolby) que o navegador não toca.',
    embedded: ffmpegEmbedded('ac3', 'AC-3 e E-AC-3'),
  },
  '@mediabunny/dts': {
    use: 'Converte no aparelho o áudio DTS, que o navegador não toca.',
    embedded: ffmpegEmbedded('dts', 'DTS'),
  },
  '@mediabunny/truehd': {
    use: 'Converte no aparelho o áudio Dolby TrueHD, que o navegador não toca.',
    embedded: ffmpegEmbedded('truehd', 'TrueHD'),
  },
  '@hevcjs/mediabunny-plugin': {
    use: 'Converte no aparelho a imagem HEVC (H.265) que o navegador não toca.',
    embedded: hevcEmbedded('@hevcjs/mediabunny-plugin'),
  },
  '@hevcjs/core': {
    use: 'O decodificador HEVC, em WebAssembly, que a conversão da imagem e o desenho do HDR usam.',
    embedded: hevcEmbedded('@hevcjs/core'),
  },
  '@echogarden/fvad-wasm': {
    use: 'Acha no aparelho os trechos de fala do áudio, para sincronizar a legenda pelo áudio.',
  },
  webtorrent: {
    use: 'Toca um torrent no navegador, de outros navegadores por WebRTC.',
    embedded: bundledBy('dist/webtorrent.min.js.map'),
  },
}

/** The XML reader loads only when importing an anime list. Keep it under
 * the same chunk isolation rules as the optional media libraries. */
export const XML_READER = {
  saxes: { use: 'Lê o arquivo XML ao importar uma lista de animes.' },
  xmlchars: {
    via: 'saxes',
    use: 'Verifica quais caracteres são válidos no XML da lista de animes.',
  },
}

const ON_DEMAND = { ...OPTIONAL_MEDIA, ...XML_READER }

/** Work of others in our own files, not from a package. */
const COPIED: readonly Notice[] = [
  {
    name: 'dovi_tool',
    license: 'MIT',
    // The version the port was read from.
    source: 'https://github.com/quietvoid/dovi_tool/tree/41dae646/dolby_vision',
    use: 'A leitura dos metadados de cada quadro em Dolby Vision, que a página usa para acertar as cores, foi portada dele para TypeScript.',
    texts: [
      {
        title: 'LICENSE',
        text: read(join(VENDORED, 'dovi_tool-LICENSE.txt')),
      },
    ],
    includes: [],
  },
  {
    name: 'country-flag-icons',
    // The version `public/flags/` was copied from.
    version: '1.6.20',
    license: 'MIT',
    source: 'https://gitlab.com/catamphetamine/country-flag-icons',
    use: 'As bandeiras dos países, no site e no app. Os desenhos vêm dela, sem mudança.',
    texts: [
      {
        title: 'LICENSE',
        text: read(join(VENDORED, 'country-flag-icons-LICENSE.txt')),
      },
    ],
    includes: [],
  },
]

/** Packages that load on demand but are not optional media: direct play
 * (Video.js, hls.js), subtitles (JASSUB), the shelves' carousel (Embla),
 * the Session QR dialog and the phone's full-screen filters (Base UI's
 * Dialog, #2717), every sheet and segmented control (Base UI's Dialog
 * and RadioGroup, with Floating UI's helpers, #2747), and the popovers,
 * menus and comboboxes (Base UI's, on Floating UI, #2745), and the poster
 * over the whole screen (react-zoom-pan-pinch, #3495). Their notices are
 * #2600's. */
const NOT_OPTIONAL_MEDIA: ReadonlySet<string> = new Set([
  '@base-ui/react',
  '@base-ui/utils',
  '@floating-ui/core',
  '@floating-ui/dom',
  '@floating-ui/react-dom',
  '@floating-ui/utils',
  '@tanstack/charts',
  '@videojs/core',
  '@videojs/google-cast',
  '@videojs/hlsjs-video',
  '@videojs/media',
  '@videojs/native-hls-video',
  '@videojs/react',
  '@videojs/spf',
  '@videojs/store',
  '@videojs/utils',
  'abslink',
  'embla-carousel',
  'embla-carousel-react',
  'embla-carousel-reactive-utils',
  'hls.js',
  'jassub',
  'react-compiler-runtime',
  'react-zoom-pan-pinch',
  'rvfc-polyfill',
  'throughput',
  'uqr',
])

/** The npm package a module id or source path belongs to: the name after
 * its last `node_modules/`. */
function packageOf(id: string): string | undefined {
  const at = id.lastIndexOf('node_modules/')
  if (at < 0) return undefined
  const [scope, name] = id.slice(at + 'node_modules/'.length).split('/')
  if (!scope || scope.startsWith('.')) return undefined
  return scope.startsWith('@') ? `${scope}/${name}` : scope
}

/** A package's folder, looked up the way Node does from `from`: in each
 * `node_modules` up the tree, and beside it in pnpm's layout. */
function findPackage(name: string, from: string): string | undefined {
  for (let dir = from; ; dir = dirname(dir)) {
    const candidates = [join(dir, 'node_modules', name)]
    if (basename(dir) === 'node_modules') candidates.push(join(dir, name))
    for (const candidate of candidates)
      if (existsSync(join(candidate, 'package.json')))
        return realpathSync(candidate)
    if (dirname(dir) === dir) return undefined
  }
}

/** Every package under `dir`'s dependencies, each name at the shallowest
 * depth it appears, as npm hoists it in the publisher's install. */
function dependencyTree(dir: string): Map<string, string> {
  const found = new Map<string, string>()
  const queue = [dir]
  for (let at = queue.shift(); at; at = queue.shift()) {
    const { dependencies = {}, optionalDependencies = {} } = JSON.parse(
      read(join(at, 'package.json')),
    ) as Partial<
      Record<'dependencies' | 'optionalDependencies', Record<string, string>>
    >
    for (const name of Object.keys({
      ...dependencies,
      ...optionalDependencies,
    })) {
      if (found.has(name)) continue
      const child = findPackage(name, at)
      if (!child) continue
      found.set(name, child)
      queue.push(child)
    }
  }
  return found
}

type Person = string | { readonly name: string }

/** The names of a package's `author`, without e-mail or address. */
const authorOf = (author: Person | readonly Person[]): string =>
  (typeof author === 'string' || !Array.isArray(author)
    ? [author as Person]
    : (author as readonly Person[])
  )
    .map((person) =>
      typeof person === 'string'
        ? person.replace(/\s*[<(].*$/, '')
        : person.name,
    )
    .join(', ')

/** The MIT License, as opensource.org gives it. */
const mit = (holder: string) => `MIT License

Copyright (c) ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`

const LICENSE_FILE = /^(?:licen[cs]e|copying)(?:[.-].*)?$/i

type PackageJson = {
  readonly name: string
  readonly version: string
  readonly license?: string | { readonly type: string }
  readonly licenses?: readonly { readonly type: string }[]
  readonly repository?: string | { readonly url: string }
  readonly homepage?: string
  readonly author?: Person | readonly Person[]
}

/** The SPDX expression a `package.json` declares, in any of its shapes. */
function licenseOf(pkg: PackageJson): string | undefined {
  if (typeof pkg.license === 'string') return pkg.license
  return pkg.license?.type ?? pkg.licenses?.map(({ type }) => type).join(' OR ')
}

/** The license files a package ships. Many small MIT packages publish none:
 * the MIT terms, with the author the package names, are then the notice. */
function licenseTexts(
  dir: string,
  pkg: PackageJson,
  license: string | undefined,
): LicenseText[] {
  const texts = readdirSync(dir)
    .filter((file) => LICENSE_FILE.test(file))
    .toSorted()
    .map((file) => ({ title: file, text: read(join(dir, file)) }))
  // npm omits https://github.com/lddubeau/saxes/blob/v6.0.0/LICENSE.
  if (texts.length === 0 && pkg.name === 'saxes' && pkg.version === '6.0.0')
    return [
      { title: 'LICENSE', text: read(join(VENDORED, 'saxes-LICENSE.txt')) },
    ]
  if (texts.length > 0 || license !== 'MIT' || !pkg.author) return texts
  return [{ title: 'MIT', text: mit(authorOf(pkg.author)) }]
}

/** Where a package's source lives: its repository as a web link, else its
 * homepage, else its npm page. */
function sourceOf(pkg: PackageJson): string {
  const repository =
    typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url
  return (
    repository
      ?.replace(/^git\+/, '')
      .replace(/\.git$/, '')
      .replace(/^git:\/\//, 'https://') ??
    pkg.homepage ??
    `https://www.npmjs.com/package/${pkg.name}`
  )
}

function packageNotice(dir: string, entry?: Entry): Notice {
  const pkg = JSON.parse(read(join(dir, 'package.json'))) as PackageJson
  const license = licenseOf(pkg)
  const texts = licenseTexts(dir, pkg, license)
  if (!license || texts.length === 0)
    throw new Error(
      `${pkg.name} ${pkg.version} has no license ${license ? 'file' : 'field'}: write its notice by hand before shipping it.`,
    )
  return {
    name: pkg.name,
    version: pkg.version,
    license,
    source: sourceOf(pkg),
    use: entry?.use,
    texts,
    includes: entry?.embedded?.(dir, pkg.version) ?? [],
  }
}

const root = resolve(import.meta.dirname, '..')
const packagesDir = resolve(root, '..', 'packages')

/** The notices of every on-demand library installed for the app. One
 * that is not installed cannot ship, so it is left out. */
export function readNotices(
  from: readonly string[] = [
    root,
    join(packagesDir, 'finder'),
    join(packagesDir, 'engine'),
  ],
  registry: Readonly<Record<string, Entry>> = ON_DEMAND,
): Notice[] {
  return Object.entries(registry).flatMap(([name, entry]) => {
    const dir = from
      .map((start) => {
        const parent = entry.via ? findPackage(entry.via, start) : start
        return parent && findPackage(name, parent)
      })
      .find((found) => found !== undefined)
    return dir ? [packageNotice(dir, entry)] : []
  })
}

/** What the audit needs of a Rolldown chunk. */
export type ChunkFacts = {
  readonly fileName: string
  readonly isEntry: boolean
  readonly facadeModuleId: string | null
  readonly imports: readonly string[]
  readonly moduleIds: readonly string[]
}

const isRoute = (chunk: ChunkFacts) =>
  /\/src\/routes\//.test(chunk.facadeModuleId ?? '')

const packagesIn = (chunk: ChunkFacts) => [
  ...new Set(
    chunk.moduleIds
      .filter((id) => !id.startsWith('\0'))
      .map(packageOf)
      .filter((name) => name !== undefined),
  ),
]

/** Our modules that only read media. Once several of them share a library, it
 * goes to a chunk of its own and theirs names no package: each one is optional
 * media too, loaded on demand as the library is. */
const MEDIA_READER = /\/src\/ui\/(decode-alignment)\.ts$/

const readersIn = (chunk: ChunkFacts) =>
  chunk.moduleIds.flatMap((id) => MEDIA_READER.exec(id)?.[1] ?? [])

/** What is wrong with the client chunks, one line each: an on-demand
 * package without a notices entry, or an optional media library that would
 * load with the catalog or direct play. */
export function auditChunks(
  chunks: readonly ChunkFacts[],
  registry: Readonly<Record<string, Entry>> = ON_DEMAND,
  others: ReadonlySet<string> = NOT_OPTIONAL_MEDIA,
): string[] {
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]))
  const normal = new Set<string>()
  const pending = chunks
    .filter((chunk) => chunk.isEntry || isRoute(chunk))
    .map((chunk) => chunk.fileName)
  for (let name = pending.pop(); name; name = pending.pop()) {
    if (normal.has(name)) continue
    normal.add(name)
    pending.push(...(byName.get(name)?.imports ?? []))
  }
  const media = (chunk: ChunkFacts) => [
    ...packagesIn(chunk).filter((name) => name in registry),
    ...readersIn(chunk),
  ]
  const problems: string[] = []
  for (const chunk of chunks) {
    const packages = packagesIn(chunk)
    const optional = media(chunk)
    for (const name of optional) {
      if (chunk.isEntry || isRoute(chunk)) {
        problems.push(
          `${name} is in ${chunk.fileName}, a normal bundle: load it with a dynamic import.`,
        )
        continue
      }
      // A chunk with no code of its own (a facade that re-exports, as the
      // `node:` stubs a media library imports) loads nothing by itself.
      const importers = chunks.filter(
        (other) =>
          other.imports.includes(chunk.fileName) &&
          other.moduleIds.length > 0 &&
          media(other).length === 0,
      )
      if (normal.has(chunk.fileName) || importers.length > 0)
        problems.push(
          `${name} is in ${chunk.fileName}, which ${importers.map((other) => other.fileName).join(', ') || 'a normal bundle'} imports statically: load it with a dynamic import.`,
        )
      const mixed = packages.filter((other) => !(other in registry))
      if (mixed.length > 0)
        problems.push(
          `${name} is in ${chunk.fileName}, mixed with ${mixed.join(', ')}: keep optional media in chunks of their own.`,
        )
    }
    if (normal.has(chunk.fileName)) continue
    for (const name of packages)
      if (!(name in registry) && !others.has(name))
        problems.push(
          `${name} loads on demand in ${chunk.fileName} and has no notices entry: add it to ON_DEMAND in frontend/scripts/third-party-notices.ts.`,
        )
  }
  return problems
}

const DEVTOOLS = /^@tanstack\/(?:[\w-]+-)?devtools(?:-[\w-]+)?$/

/** TanStack Devtools (#3493) are for `pnpm dev` alone: what of them a chunk
 * of the browser or of the server carries or imports, one line each. */
export function auditDevelopment(chunks: readonly ChunkFacts[]): string[] {
  return chunks.flatMap((chunk) =>
    [...new Set([...packagesIn(chunk), ...chunk.imports])]
      .filter((name) => DEVTOOLS.test(name))
      .map(
        (name) =>
          `${name} is in ${chunk.fileName}: load it only under \`import.meta.env.DEV\`.`,
      ),
  )
}

const MODULE = 'virtual:third-party-notices'

/** The notices page's data, and the check of the client chunks. */
export function thirdPartyNotices(): Plugin {
  return {
    name: 'third-party-notices',
    resolveId: (id) => (id === MODULE ? `\0${MODULE}` : undefined),
    load(id) {
      if (id !== `\0${MODULE}`) return undefined
      return `export const NOTICES = ${JSON.stringify([...readNotices(), ...COPIED])}`
    },
    generateBundle(_, bundle) {
      const chunks = Object.values(bundle).filter(
        (output) => output.type === 'chunk',
      )
      const development = auditDevelopment(chunks)
      if (development.length > 0)
        this.error(`Development only:\n${development.join('\n')}`)
      if (this.environment.name !== 'client') return
      const problems = auditChunks(chunks)
      if (problems.length > 0)
        this.error(`Third-party notices:\n${problems.join('\n')}`)
    },
  }
}
