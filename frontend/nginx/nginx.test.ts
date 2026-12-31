// The host's Nginx checked by the declared format, modeled on
// pesquisa-relacionamentos' `nginx.test.ts`: the access_log never carries
// the query, the error_log rotates daily keeping 3, and nothing here takes a
// request meant for the other sites on the shared VPS (ADR 0006).

import { readFileSync } from 'node:fs'
import { AVATARS } from '@filmes/finder/avatars'
import { describe, expect, test } from 'vite-plus/test'
import { APP, HOST_CONFIG, vpsPaths } from '../scripts/deploy-plan.ts'
import { MAX_UPLOAD_BYTES } from '../src/content/import-form.ts'

const folder = new URL('./', import.meta.url)
const read = (name: string) => readFileSync(new URL(name, folder), 'utf8')
const vhost = read('filmes.conf')
const tls = read('tls.conf')
const logFormat = read('log-without-query.conf')
const rotation = read('logrotate-filmes')
const cloudflare = read('cloudflare-ips.conf')

type Directive = { name: string; args: string[]; children?: Directive[] }

/** Enough of Nginx's grammar for the vhost: `name args;` directives,
 * `name args { … }` blocks, `#` comments and single or double quotes. */
function parse(text: string): Directive[] {
  const tokens = text.match(/'[^']*'|"[^"]*"|#[^\n]*|[{};]|[^\s{};'"#]+/g) ?? []
  let i = 0
  const block = (): Directive[] => {
    const directives: Directive[] = []
    let current: string[] = []
    while (i < tokens.length) {
      const t = tokens[i++]
      if (t.startsWith('#')) continue
      if (t === ';') {
        directives.push({ name: current[0], args: current.slice(1) })
        current = []
      } else if (t === '{') {
        directives.push({
          name: current[0],
          args: current.slice(1),
          children: block(),
        })
        current = []
      } else if (t === '}') return directives
      else current.push(t.replace(/^(['"])(.*)\1$/s, '$2'))
    }
    return directives
  }
  return block()
}

const top = parse(vhost)
const ofLog = parse(logFormat)
const servers = top.filter((d) => d.name === 'server')
const named = (block: Directive[] | undefined, name: string) =>
  (block ?? []).filter((d) => d.name === name)
const all = (block: Directive[]): Directive[] =>
  block.flatMap((d) => [d, ...(d.children ? all(d.children) : [])])

// Everything that copies the query, or the whole address the visitor came
// from.
const VARIABLES_WITH_QUERY =
  /\$(request|request_uri|args|query_string|is_args|arg_\w+|http_referer|request_body|uri_with_args)\b/

describe('the access_log format', () => {
  test('is a single log_format, which carries neither the query nor the Referer', () => {
    const formats = named(ofLog, 'log_format')
    expect(formats.map((f) => f.args[0])).toEqual(['filmes_without_query'])
    const format = formats[0].args.slice(1).join(' ')
    expect(format).toContain('$request_method')
    expect(format).toContain('$status')
    expect(format).toContain('$filmes_path')
    expect(format).not.toMatch(VARIABLES_WITH_QUERY)
  })

  /** The log's path for `uri`: the map's regexes in order, the first that
   * matches, with its named captures put in the value. */
  const logPath = (uri: string) => {
    const [map] = named(ofLog, 'map')
    for (const rule of (map.children ?? []).filter((d) =>
      d.name.startsWith('~'),
    )) {
      const found = uri.match(new RegExp(rule.name.slice(1)))
      if (found)
        return rule.args[0].replace(
          /\$(\w+)/g,
          (_, name: string) => found.groups?.[name] ?? '',
        )
    }
    return '-'
  }

  test("the log's path is the request cut before the first ?", () => {
    const [map] = named(ofLog, 'map')
    expect(map.args).toEqual(['$request_uri', '$filmes_path'])
    expect(logPath('/oauth/callback?code=abc&state=x')).toBe('/oauth/callback')
    expect(logPath('/?q=terror')).toBe('/')
    expect(logPath('/sessoes')).toBe('/sessoes')
  })

  test("the log keeps no video's token (#3619)", () => {
    expect(logPath('/api/video/dG9rZW4?x=1')).toBe('/api/video/-')
  })
})

const HOST = APP.host
const OLD_HOST = APP.oldHost
const names = (server: Directive) =>
  named(server.children, 'server_name').flatMap((n) => n.args)
const listensOn = (server: Directive, port: string) =>
  named(server.children, 'listen').some((l) => l.args[0] === port)

describe('the finder.temestudo.cloud vhost', () => {
  test('only serves the Finder and its old name, on 80 and 443', () => {
    expect(servers.map(names)).toEqual([[HOST, OLD_HOST], [HOST], [OLD_HOST]])
  })

  test("never takes the shared VPS's default_server", () => {
    const listens = all(top).filter((d) => d.name === 'listen')
    expect(listens.length).toBeGreaterThan(0)
    for (const listen of listens)
      expect(listen.args).not.toContain('default_server')
  })

  test("each server writes in the no-query format and to the site's error_log", () => {
    expect(named(top, 'log_format')).toEqual([])
    for (const server of servers) {
      expect(named(server.children, 'access_log').map((d) => d.args)).toEqual([
        ['/var/log/nginx/filmes/access.log', 'filmes_without_query'],
      ])
      expect(named(server.children, 'error_log').map((d) => d.args[0])).toEqual(
        ['/var/log/nginx/filmes/error.log'],
      )
    }
    const written = all(top).filter(
      (d) => d.name === 'access_log' && d.args[0] !== 'off',
    )
    for (const d of written) expect(d.args[1]).toBe('filmes_without_query')
  })

  test('how fast a page was is the only thing it writes no line of (#3484)', () => {
    const silent = all(top).filter((d) =>
      named(d.children, 'access_log').some(({ args }) => args[0] === 'off'),
    )
    expect(silent.map((d) => d.args)).toEqual([['=', '/api/velocidade']])
    expect(named(silent[0]?.children, 'include').map((d) => d.args[0])).toEqual(
      ['/etc/nginx/filmes/filmes-app.conf'],
    )
  })
})

describe('the finder.temestudo.cloud vhost, its servers', () => {
  test("80 serves certbot's challenge from /opt/filmes/acme and sends the rest to https", () => {
    const http = servers.find((s) =>
      named(s.children, 'listen').some((l) => l.args[0] === '80'),
    )
    const locations = named(http?.children, 'location')
    const acme = locations.find((l) =>
      l.args.includes('/.well-known/acme-challenge/'),
    )
    expect(named(acme?.children, 'root').map((d) => d.args)).toEqual([
      ['/opt/filmes/acme'],
    ])
    const rest = locations.find((l) => l.args.join(' ') === '/')
    expect(named(rest?.children, 'return').map((d) => d.args)).toEqual([
      ['301', `https://${HOST}$request_uri`],
    ])
  })
})

describe('the cinema.temestudo.cloud vhost (#1807)', () => {
  test('the old name sends every path to the same path on the Finder, with a 301 (#1807)', () => {
    const old = servers.find(
      (s) => names(s).includes(OLD_HOST) && listensOn(s, '443'),
    )
    expect(old && names(old)).toEqual([OLD_HOST])
    const locations = named(old?.children, 'location')
    const rest = locations.find((l) => l.args.join(' ') === '/')
    expect(named(rest?.children, 'return').map((d) => d.args)).toEqual([
      ['301', `https://${HOST}$request_uri`],
    ])
    // Nothing of the app answers on the old name, only the redirect and
    // certbot's challenge for the certificate that still covers it.
    expect(
      all(old?.children ?? [])
        .filter((d) => d.name === 'include')
        .map((d) => d.args[0]),
    ).toEqual([
      '/etc/nginx/filmes/tls.conf',
      '/etc/nginx/filmes/cloudflare-ips.conf',
    ])
    const acme = locations.find((l) =>
      l.args.includes('/.well-known/acme-challenge/'),
    )
    expect(named(acme?.children, 'root').map((d) => d.args)).toEqual([
      ['/opt/filmes/acme'],
    ])
  })
})

describe('the finder.temestudo.cloud vhost, its TLS', () => {
  test('443 passes to the container through the include the deploy writes, with its own TLS', () => {
    const https = servers.find((s) =>
      named(s.children, 'listen').some((l) => l.args.includes('ssl')),
    )
    expect(named(https?.children, 'include').map((d) => d.args[0])).toEqual([
      '/etc/nginx/filmes/tls.conf',
      '/etc/nginx/filmes/cloudflare-ips.conf',
    ])
    const location = named(https?.children, 'location')[0]
    expect(named(location.children, 'include').map((d) => d.args[0])).toEqual([
      '/etc/nginx/filmes/filmes-app.conf',
    ])
    const tlsDirectives = parse(tls)
    expect(
      named(tlsDirectives, 'ssl_session_cache').map((d) => d.args),
    ).toEqual([['shared:filmes_tls:10m']])
    expect(
      named(tlsDirectives, 'ssl_certificate').map((d) => d.args[0]),
    ).toEqual([`/etc/letsencrypt/live/${HOST}/fullchain.pem`])
  })
})

describe('the finder.temestudo.cloud vhost, its uploads and files', () => {
  test('lets an Imports upload through, up to a bit more than the app takes', () => {
    const https = servers.find((s) =>
      named(s.children, 'listen').some((l) => l.args.includes('ssl')),
    )
    const [size] = named(https?.children, 'client_max_body_size')
    const megabytes = Number(size?.args[0]?.replace(/m$/, ''))
    expect(megabytes * 1024 * 1024).toBeGreaterThan(MAX_UPLOAD_BYTES)
  })

  test("waits for a slow Recomendação longer than Nginx's 60 s", () => {
    const https = servers.find((s) =>
      named(s.children, 'listen').some((l) => l.args.includes('ssl')),
    )
    const location = named(https?.children, 'location')[0]
    const [timeout] = named(location?.children, 'proxy_read_timeout')
    expect(Number(timeout?.args[0]?.replace(/s$/, ''))).toBeGreaterThanOrEqual(
      300,
    )
  })

  test('the service worker and the manifest always go back to the app (#576)', () => {
    const https = servers.find((s) =>
      named(s.children, 'listen').some((l) => l.args.includes('ssl')),
    )
    const pwa = named(https?.children, 'location').find(
      (l) => l.args[0] === '~' && new RegExp(l.args[1]).test('/sw.js'),
    )
    const pattern = new RegExp(pwa?.args[1] ?? '^$')
    expect(pattern.test('/manifest.webmanifest')).toBe(true)
    expect(pattern.test('/sw.jsx')).toBe(false)
    expect(named(pwa?.children, 'include').map((d) => d.args[0])).toEqual([
      '/etc/nginx/filmes/filmes-app.conf',
    ])
    expect(
      named(pwa?.children, 'add_header')
        .filter((d) => d.args[0] === 'Cache-Control')
        .map((d) => d.args),
    ).toEqual([['Cache-Control', 'no-cache', 'always']])
  })

  test("Android reads the app's links from the app on the Finder itself, with no redirect (#2756)", () => {
    const https = servers.find(
      (s) =>
        named(s.children, 'server_name').some((d) =>
          d.args.includes('finder.temestudo.cloud'),
        ) && named(s.children, 'listen').some((l) => l.args.includes('ssl')),
    )
    const path = '/.well-known/assetlinks.json'
    const taking = named(https?.children, 'location').filter((l) => {
      const [modifier, value] = l.args.length > 1 ? l.args : ['', l.args[0]]
      return modifier.startsWith('~')
        ? new RegExp(value).test(path)
        : path.startsWith(value)
    })
    // Only `location /`: the acme-challenge one is a sibling under /.well-known.
    expect(taking.map((l) => l.args.join(' '))).toEqual(['/'])
    expect(named(taking[0].children, 'include').map((d) => d.args[0])).toEqual([
      '/etc/nginx/filmes/filmes-app.conf',
    ])
    expect(named(taking[0].children, 'return')).toEqual([])
  })

  test('the deploy installs every file here, each under a filmes name', () => {
    expect(HOST_CONFIG.map(([name]) => name).sort()).toEqual([
      'cloudflare-ips.conf',
      'filmes.conf',
      'log-without-query.conf',
      'logrotate-filmes',
      'tls.conf',
    ])
    for (const [, target] of HOST_CONFIG) expect(target).toMatch(/filmes/)
  })
})

describe('the finder.temestudo.cloud vhost, its speed (#892)', () => {
  const https = servers.find((s) =>
    named(s.children, 'listen').some((l) => l.args.includes('ssl')),
  )
  const locations = named(https?.children, 'location')
  const at = (path: string) =>
    // As Nginx: an expression goes before a prefix.
    locations.find(
      (l) => l.args[0] === '~' && new RegExp(l.args[1]).test(path),
    ) ??
    locations.find((l) => path.startsWith(l.args[0]) && l.args[0] !== '/') ??
    locations.find((l) => l.args.join(' ') === '/')

  const mapped = (variable: string, source: string, input: string) => {
    const map = named(top, 'map').find((d) => d.args[1] === variable)
    expect(map?.args[0]).toBe(source)
    const rule = map?.children?.find((d) =>
      d.name.startsWith('~')
        ? new RegExp(d.name.slice(1)).test(input)
        : d.name === input,
    )
    return (rule ?? named(map?.children, 'default')[0])?.args[0]
  }

  test('anonymous catalog reads share budgets across addresses and paths', () => {
    const key = (request: string, credentials = '', navigation = ':') => {
      const route = mapped('$finder_catalog', '$request_method:$uri', request)
      if (route === '') return ''
      expect(route).toBe('$finder_visitor')
      const visitor = mapped('$finder_visitor', '$http_cookie', credentials)
      if (visitor === '') return ''
      expect(visitor).toBe('$finder_navigation')
      return mapped(
        '$finder_navigation',
        '$http_sec_fetch_user:$http_sec_fetch_mode',
        navigation,
      )
    }
    for (const path of [
      'nome',
      'filme',
      'serie',
      'estudio',
      'idioma',
      'pais',
    ]) {
      expect(key('GET:/' + path + '/a')).toBe('catalog')
      expect(key('HEAD:/' + path + '/b', 'theme=dark')).toBe('catalog')
    }
    for (const request of [
      'POST:/nome/a',
      'GET:/entrar',
      'GET:/api/video/a',
      'GET:/saude',
      'GET:/',
      'GET:/assets/a',
    ])
      expect(key(request)).toBe('')
    expect(key('GET:/nome/a', '', '?1:navigate')).toBe('click')
    expect(key('GET:/nome/a', '', ':navigate')).toBe('catalog')
    expect(key('GET:/nome/a', '__Host-session=fake')).toBe('catalog')
    for (const credentials of [
      '__Host-session=' + 'a'.repeat(43),
      'theme=dark; __Host-session=' + 'b'.repeat(43) + '; foo=bar',
    ])
      expect(key('GET:/nome/a', credentials)).toBe('')
  })

  test('excess catalog reads get a retry delay before proxying', () => {
    const background = (key: string) =>
      mapped('$finder_background', '$finder_catalog', key)
    expect(background('catalog')).toBe('catalog')
    expect(background('click')).toBe('')
    expect(background('')).toBe('')
    expect(named(top, 'limit_conn_zone').map((d) => d.args)).toEqual([
      ['$finder_background', 'zone=finder_background:1m'],
      ['$finder_catalog', 'zone=finder_catalog:1m'],
    ])
    const root = at('/nome/a')?.children
    expect(named(root, 'limit_conn').map((d) => d.args)).toEqual([
      ['finder_background', '1'],
      ['finder_catalog', '3'],
    ])
    expect(named(top, 'limit_req_zone')[0]?.args).toEqual([
      '$finder_catalog',
      'zone=finder_rate:1m',
      'rate=1r/s',
    ])
    expect(named(root, 'limit_req')[0]?.args).toEqual([
      'zone=finder_rate',
      'burst=4',
      'delay=3',
    ])
    expect(named(root, 'limit_req_status')[0]?.args).toEqual(['429'])
    expect(named(root, 'limit_conn_status')[0]?.args).toEqual(['429'])
    const busy = locations.find((l) => l.args[0] === '@catalog_busy')
    expect(
      named(busy?.children, 'add_header').map((d) => d.args),
    ).toContainEqual(['Retry-After', '$finder_retry_after', 'always'])
    const retry = (status: string) =>
      mapped(
        '$finder_retry_after',
        '$limit_req_status:$limit_conn_status',
        status,
      )
    for (const status of [
      'REJECTED:',
      ':REJECTED',
      'PASSED:REJECTED',
      'REJECTED:PASSED',
    ])
      expect(retry(status)).toBe('5')
    expect(retry('PASSED:PASSED')).toBe('')
    expect(retry(':')).toBe('')
  })

  test("one upstream per port of the deploy's pair, each keeping connections open, idle for less than Node's 5 s", () => {
    const upstreams = named(top, 'upstream')
    expect(upstreams.map((u) => u.args[0])).toEqual(
      APP.ports.map((port) => `filmes_${port}`),
    )
    for (const [i, upstream] of upstreams.entries()) {
      expect(named(upstream.children, 'server').map((d) => d.args)).toEqual([
        [`127.0.0.1:${APP.ports[i]}`],
      ])
      expect(named(upstream.children, 'keepalive')).toHaveLength(1)
      const [idle] = named(upstream.children, 'keepalive_timeout')
      expect(Number(idle?.args[0]?.replace(/s$/, ''))).toBeLessThan(5)
    }
  })

  test('talks HTTP/1.1 without Connection: close to the app, in every location', () => {
    expect(named(https?.children, 'proxy_http_version')[0]?.args).toEqual([
      '1.1',
    ])
    expect(
      named(https?.children, 'proxy_set_header').map((d) => d.args),
    ).toContainEqual(['Connection', '$finder_connection'])
    const upgrade = named(top, 'map').find(
      (item) => item.args[1] === '$finder_connection',
    )
    expect(upgrade?.args[0]).toBe('$uri:$http_upgrade')
    expect(upgrade?.children).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: '/api/tv/ao-vivo:websocket',
          args: ['upgrade'],
        }),
        // The pages' WebTorrent tracker (#2574).
        expect.objectContaining({
          name: '/api/tv/sinal:websocket',
          args: ['upgrade'],
        }),
        expect.objectContaining({ name: 'default', args: [''] }),
      ]),
    )
    // A location with a proxy_set_header of its own would inherit none.
    for (const location of locations)
      expect(named(location.children, 'proxy_set_header')).toEqual([])
  })

  test('Android downloads and version lists follow channel changes on disk', () => {
    for (const path of [
      '/android/teste/Finder.apk',
      '/android/estavel/versions.json',
      '/android/1086/source.tar.gz',
    ]) {
      const location = at(path)
      expect(named(location?.children, 'root')[0]?.args).toEqual([
        '/opt/filmes',
      ])
      expect(
        named(location?.children, 'add_header').map((d) => d.args),
      ).toContainEqual(['Cache-Control', 'no-cache'])
    }
  })

  test('a video read for a page goes on as it comes, and nobody keeps it (#3619)', () => {
    const { children } = at('/api/video/token')!
    expect(named(children, 'include').map((d) => d.args[0])).toEqual([
      '/etc/nginx/filmes/filmes-app.conf',
    ])
    for (const [name, value] of [
      ['proxy_buffering', 'off'],
      ['proxy_cache', 'off'],
      ['proxy_max_temp_file_size', '0'],
      ['proxy_hide_header', 'Cache-Control'],
    ] as const)
      expect(named(children, name).map((d) => d.args)).toEqual([[value]])
    expect(named(children, 'add_header').map((d) => d.args)).toContainEqual([
      'Cache-Control',
      'no-store',
      'always',
    ])
  })

  test('every request to the app says when Nginx received it, over what a client sent (#5288)', () => {
    const starts = all(top).filter(
      (d) => d.name === 'proxy_set_header' && d.args[0] === 'X-Request-Start',
    )
    expect(starts.map((d) => d.args)).toEqual([['X-Request-Start', 't=$msec']])
    expect(https?.children).toContain(starts[0])
    // A location with a proxy header of its own would inherit none of these.
    expect(
      locations.filter((l) => named(l.children, 'proxy_set_header').length),
    ).toEqual([])
    const toTheApp = all(top).filter((d) =>
      named(d.children, 'include').some(
        ({ args }) => args[0] === '/etc/nginx/filmes/filmes-app.conf',
      ),
    )
    expect(toTheApp.length).toBeGreaterThan(0)
    expect(toTheApp.filter((d) => !locations.includes(d))).toEqual([])
  })

  test('answers HTTP/3 on 443 and says so in Alt-Svc, also where a location adds its own headers', () => {
    const quic = named(https?.children, 'listen').filter((l) =>
      l.args.includes('quic'),
    )
    expect(quic.map((l) => l.args[0])).toEqual(['443', '[::]:443'])
    expect(named(https?.children, 'http3').map((d) => d.args)).toEqual([['on']])
    const altSvc = (block: Directive[] | undefined) =>
      named(block, 'add_header').some((d) => d.args[0] === 'Alt-Svc')
    expect(altSvc(https?.children)).toBe(true)
    const adding = locations.filter(
      (l) => named(l.children, 'add_header').length,
    )
    expect(adding.length).toBeGreaterThan(0)
    expect(adding.filter((l) => !altSvc(l.children))).toEqual([])
  })

  test('Nginx serves hashed assets directly from disk with upstream fallback', () => {
    const assets = at('/assets/index-abc123.js')
    expect(named(assets?.children, 'root').map((d) => d.args)).toEqual([
      [vpsPaths().public],
    ])
    expect(vpsPaths().hostFolders).toContain(vpsPaths().public)
    expect(named(assets?.children, 'try_files').map((d) => d.args)).toEqual([
      ['$uri', '@filmes_app'],
    ])
    expect(named(assets?.children, 'proxy_cache')).toEqual([])
    expect(
      named(assets?.children, 'add_header').find(
        (d) => d.args[0] === 'Cache-Control',
      )?.args[1],
    ).toContain('immutable')

    const fallback = locations.find((l) => l.args.join(' ') === '@filmes_app')
    expect(named(fallback?.children, 'include').map((d) => d.args[0])).toEqual([
      '/etc/nginx/filmes/filmes-app.conf',
    ])
  })

  test('only a script or a style sheet, asked for by who takes Brotli, goes as its copy', () => {
    const takes = (encodings: string, path: string) =>
      mapped(
        '$filmes_brotli',
        '$http_accept_encoding $uri',
        `${encodings} ${path}`,
      )
    for (const path of ['/assets/index-abc123.js', '/assets/app-abc123.css']) {
      expect(takes('br, gzip', path)).toBe('1')
      expect(takes('gzip, deflate, br, zstd', path)).toBe('1')
      expect(takes('gzip', path)).toBe('')
      expect(takes('', path)).toBe('')
      expect(takes('gzip, br;q=0', path)).toBe('')
    }
    expect(takes('br, gzip', '/assets/archivo-abc123.woff2')).toBe('')
    expect(takes('br, gzip', '/avatares/fox.svg')).toBe('')
  })

  test('the Brotli copy is the file with .br after its name', () => {
    const [taken] = named(at('/assets/index-abc123.js')?.children, 'if')
    expect(taken?.args).toEqual(['($filmes_brotli)'])
    expect(named(taken?.children, 'rewrite')[0]?.args).toEqual([
      '^',
      '$uri.br',
      'last',
    ])
  })

  test.each([
    ['/assets/index-abc123.js.br', 'application/javascript'],
    ['/assets/app-abc123.css.br', 'text/css'],
  ])(
    'the copy %s goes as it is, says it is Brotli, and has no address',
    (path, type) => {
      const copy = at(path)?.children
      expect(named(copy, 'internal')).toHaveLength(1)
      // Compressed twice, no browser reads it.
      expect(named(copy, 'gzip')[0]?.args).toEqual(['off'])
      expect(named(copy, 'default_type')[0]?.args).toEqual([type])
      const headers = named(copy, 'add_header').map((d) => d.args)
      expect(headers).toContainEqual(['Content-Encoding', 'br'])
      expect(headers).toContainEqual(['Vary', 'Accept-Encoding'])
      expect(named(copy, 'try_files')[0]?.args).toEqual([
        '$uri',
        '@filmes_without_brotli',
      ])
    },
  )

  test('Nginx caches font faces as immutable', () => {
    const [cache] = named(top, 'proxy_cache_path')
    const zone = cache.args
      .find((a) => a.startsWith('keys_zone='))
      ?.slice('keys_zone='.length)
      .split(':')[0]
    expect(vpsPaths().hostFolders).toContain(cache.args[0])
    const font = at('/fonts/archivo-latin-var.woff2')
    expect(named(font?.children, 'proxy_cache')[0]?.args).toEqual([zone])
    expect(named(font?.children, 'include')[0]?.args).toEqual([
      '/etc/nginx/filmes/filmes-app.conf',
    ])
    expect(
      named(font?.children, 'add_header').find(
        (d) => d.args[0] === 'Cache-Control',
      )?.args[1],
    ).toContain('immutable')
  })

  test('the font style sheet and the avatars come from the cache, a new set of them per version (#5289)', () => {
    const zone = named(at('/fonts/a.woff2')?.children, 'proxy_cache')[0]?.args
    for (const path of [
      '/fonts/fonts.css',
      ...AVATARS.flatMap(({ id }) => [
        `/avatares/${id}.svg`,
        `/avatares/${id}.png`,
      ]),
    ]) {
      const kept = at(path)?.children
      const said = (name: string) => named(kept, name).map((d) => d.args)
      expect(said('include')).toEqual([['/etc/nginx/filmes/filmes-app.conf']])
      expect(said('proxy_cache')).toEqual([zone])
      // The include sets the version, so a deploy is seen at once.
      expect(said('proxy_cache_key')).toEqual([['$filmes_version$uri']])
      // Only an answer with a file, for longer than the app's own day.
      expect(said('proxy_cache_valid')).toEqual([['200', '30d']])
      expect(said('proxy_ignore_headers')).toEqual([['Cache-Control']])
      expect(said('proxy_no_cache')).toEqual([['$filmes_odd_file']])
      // How long a browser keeps it stays the app's to say.
      expect(said('proxy_hide_header')).toEqual([])
      expect(said('add_header')).toEqual([])
      expect(mapped('$filmes_odd_file', '$request_uri', path)).toBe('')
      expect(mapped('$filmes_odd_file', '$request_uri', `${path}?v=2`)).toBe('')
    }
  })

  test('no page is kept as an avatar, however its address is written (#5289)', () => {
    // Nginx reads these as /avatares/fox.svg, and the app as another path.
    for (const uri of [
      '/conta/..%2favatares/fox.svg',
      '/conta/..%2Favatares/fox.svg?a=/avatares/fox.svg',
      '/conta/../avatares/fox.svg',
      '//avatares/fox.svg',
      '/avatares/..%2favatares/fox.svg',
      '/avatares/../avatares/fox.svg',
      '/%61vatares/fox.svg',
    ])
      expect(mapped('$filmes_odd_file', '$request_uri', uri)).toBe('1')
    for (const path of ['/avatares/fox', '/avatares/', '/fonts/fonts.css.map'])
      expect(named(at(path)?.children, 'proxy_cache')).toEqual([])
  })

  test('compresses JSON, SVG and the manifest', () => {
    const types = named(https?.children, 'gzip_types').flatMap((d) => d.args)
    for (const type of [
      'application/json',
      'image/svg+xml',
      'application/manifest+json',
    ])
      expect(types).toContain(type)
  })
})

describe('the finder.temestudo.cloud vhost behind Cloudflare (#893)', () => {
  const realIp = parse(cloudflare)
  const https = servers.find((s) =>
    named(s.children, 'listen').some((l) => l.args.includes('ssl')),
  )

  test("reads CF-Connecting-IP, and only from Cloudflare's ranges", () => {
    expect(named(realIp, 'real_ip_header').map((d) => d.args)).toEqual([
      ['CF-Connecting-IP'],
    ])
    // Recursive would take an address the visitor wrote.
    expect(named(realIp, 'real_ip_recursive')).toEqual([])
    const ranges = named(realIp, 'set_real_ip_from').map((d) => d.args[0])
    expect(ranges.some((r) => r.includes(':'))).toBe(true)
    expect(ranges.some((r) => !r.includes(':'))).toBe(true)
    for (const range of ranges)
      expect(range).toMatch(/^(\d+\.\d+\.\d+\.\d+|[0-9a-f:]+::)\/\d+$/)
    expect(
      realIp.filter(
        (d) => !['set_real_ip_from', 'real_ip_header'].includes(d.name),
      ),
    ).toEqual([])
  })

  test('every server reads it, and nothing outside them does', () => {
    for (const server of servers)
      expect(named(server.children, 'include').map((d) => d.args[0])).toContain(
        '/etc/nginx/filmes/cloudflare-ips.conf',
      )
    expect([
      ...named(top, 'include'),
      ...named(top, 'set_real_ip_from'),
    ]).toEqual([])
  })

  test("443 also serves certbot's challenge, which Always Use HTTPS may send there", () => {
    const acme = named(https?.children, 'location').find((l) =>
      l.args.includes('/.well-known/acme-challenge/'),
    )
    expect(named(acme?.children, 'root').map((d) => d.args)).toEqual([
      ['/opt/filmes/acme'],
    ])
  })

  test('the app gets X-Forwarded-For ending in the address Nginx settled on', () => {
    expect(
      named(https?.children, 'proxy_set_header').map((d) => d.args),
    ).toContainEqual(['X-Forwarded-For', '$proxy_add_x_forwarded_for'])
  })
})

describe("the site's log rotation", () => {
  const stanzas = [...rotation.matchAll(/^([^\s#][^{]*)\{([^}]*)\}/gm)].map(
    (m) => ({
      files: m[1].trim().split(/\s+/),
      rules: m[2]
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#')),
    }),
  )

  test('the error_log rotates daily and never exceeds 14 days, counting the current file', () => {
    const error = stanzas.find((e) =>
      e.files.includes('/var/log/nginx/filmes/error.log'),
    )
    expect(error?.rules).toContain('daily')
    const rotate = Number(
      error?.rules.find((r) => r.startsWith('rotate '))?.split(' ')[1],
    )
    // Today's `error.log` plus `rotate` rotated files, one per day.
    expect(1 + rotate).toBe(14)
    // An empty day turns too, or the old files would stay.
    expect(error?.rules).toContain('ifempty')
    expect(error?.rules.some((r) => r.startsWith('postrotate'))).toBe(true)
  })

  test("the removed containers' log goes within the policy's 14 days, with no deploy too (#3406)", () => {
    const app = stanzas.find((e) =>
      e.files.includes('/opt/filmes/logs/app.log'),
    )
    expect(app?.rules).toContain('daily')
    expect(app?.rules).toContain('ifempty')
    const rotate = Number(
      app?.rules.find((r) => r.startsWith('rotate '))?.split(' ')[1],
    )
    // A line goes in at most 3 days old (`KEEP_LOG`), then today's file and
    // `rotate` rotated ones, one per day.
    expect(3 + 1 + rotate).toBe(14)
  })
})
