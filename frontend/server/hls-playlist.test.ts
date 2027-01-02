import { expect, test } from 'vite-plus/test'
import { heardIn } from './direct-tracks'
import { manifestTracks } from './hls-relay'
import { rewritePlaylist } from './hls-playlist'

const finalUrl = new URL('https://cdn.example/redirected/video/index?private=1')

function rewrite(text: string) {
  const children: string[] = []
  const output = rewritePlaylist(text, finalUrl, (url, kind) => {
    children.push(`${kind} ${url.href}`)
    return `/child/${children.length}`
  })
  return { output, children }
}

test('resolves variants against the final URL after a redirect without relying on suffixes', () => {
  const stream =
    '#EXT-X-STREAM-INF:BANDWIDTH=200000,CODECS="avc1.42e01e,mp4a.40.2"'
  expect(rewrite(`#EXTM3U\r\n${stream}\r\n../low?token=a,b\r\n`)).toEqual({
    output: `#EXTM3U\r\n${stream}\r\n/child/1\r\n`,
    children: ['playlist https://cdn.example/redirected/low?token=a,b'],
  })
})

test('rewrites alternate audio, subtitles and I-frame playlists while keeping in-band audio', () => {
  const master = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Main"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="PT, BR",URI="audio?sig=a,b"
#EXT-X-MEDIA:TYPE=SUBTITLES,URI="//sub.example/en",GROUP-ID="s",NAME="EN"
#EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=90000,URI="/frames"
#EXT-X-STREAM-INF:BANDWIDTH=400000,AUDIO="a",SUBTITLES="s"
high`
  expect(rewrite(master)).toEqual({
    children: [
      'playlist https://cdn.example/redirected/video/audio?sig=a,b',
      'playlist https://sub.example/en',
      'playlist https://cdn.example/frames',
      'playlist https://cdn.example/redirected/video/high',
    ],
    output: master
      .replaceAll('"a"', '"g1"')
      .replaceAll('"s"', '"g2"')
      .replace('"Main"', '"1"')
      .replace('"PT, BR"', '"2"')
      .replace('"EN"', '"3"')
      .replace('audio?sig=a,b', '/child/1')
      .replace('//sub.example/en', '/child/2')
      .replace('/frames', '/child/3')
      .replace('high', '/child/4'),
  })
})

test('keeps VOD timing, implicit byte offsets and AES key rotation intact', () => {
  const vod = `#EXTM3U
#EXT-X-VERSION:6
#EXT-X-PLAYLIST-TYPE:VOD
#EXT-X-TARGETDURATION:6
#EXT-X-KEY:METHOD=AES-128,URI="https://keys.example/k",IV=0x00000000000000000000000000000001
#EXT-X-MAP:URI="init",BYTERANGE="100@0"
#EXTINF:5.950,
#EXT-X-BYTERANGE:400@100
movie
#EXT-X-KEY:METHOD=NONE
#EXTINF:2.500,
#EXT-X-BYTERANGE:200
movie
#EXT-X-ENDLIST`
  expect(rewrite(vod)).toEqual({
    children: [
      'key https://keys.example/k',
      'map https://cdn.example/redirected/video/init',
      'segment https://cdn.example/redirected/video/movie',
    ],
    output: vod
      .replace('https://keys.example/k', '/child/1')
      .replace('init', '/child/2')
      .replaceAll('movie', '/child/3'),
  })
})

test('refreshes a live window without reusing grants or forwarding private metadata', () => {
  const live = `#EXTM3U
# https://cdn.example/token
#EXT-X-TARGETDURATION:8
#EXT-X-MEDIA-SEQUENCE:42
#EXT-X-PROGRAM-DATE-TIME:2026-01-01T00:00:00Z
#EXTINF:7.75,https://cdn.example/title
seg42`
  for (const sequence of [42, 43]) {
    const result = rewrite(live.replaceAll('42', String(sequence)))
    expect(result.children).toEqual([
      `segment https://cdn.example/redirected/video/seg${sequence}`,
    ])
    expect(result.output).toBe(`#EXTM3U
#EXT-X-TARGETDURATION:8
#EXT-X-MEDIA-SEQUENCE:${sequence}
#EXT-X-PROGRAM-DATE-TIME:2026-01-01T00:00:00Z
#EXTINF:7.75,
/child/1`)
  }
})

test.each([
  'not a playlist',
  '#EXTM3U',
  '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1',
  '#EXTM3U\n#EXTINF:3,',
  '#EXTM3U\n#EXTINF:3,\ndata:text/plain,secret',
  '#EXTM3U\n#EXTINF:3,\nhttps://user:secret@cdn.example/s',
  '#EXTM3U\n#EXTINF:3,\nhttps://[invalid',
  '#EXTM3U\n#EXTINF:3,\ns%ZZ',
  '#EXTM3U\n#EXTINF:3,\n{$token}/segment',
  '#EXTM3U\n#EXTINF:3,\ns\r#EXT-X-KEY:URI="secret"',
  '#EXTM3U\n#EXT-X-DEFINE:NAME="a",VALUE="secret"\n#EXTINF:1,\ns',
  '#EXTM3U\n#EXT-X-CONTENT-STEERING:SERVER-URI="private"\n#EXTINF:1,\ns',
  '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=private\n#EXTINF:1,\ns',
  '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="x",URI="secret"\n#EXTINF:1,\ns',
  '#EXTM3U\n#EXT-X-KEY:METHOD=NONE,URI="secret"\n#EXTINF:1,\ns',
  '#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,KEYFORMAT="drm",URI="x"\n#EXTINF:1,\ns',
  '#EXTM3U\n#EXT-X-MAP:URI=""\n#EXTINF:1,\ns',
  '#EXTM3U\n#EXT-X-MEDIA:TYPE=SUBTITLES,NAME="x"\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv',
  '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,URI="private"\nv',
  '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv\n#EXTINF:1,\ns',
])('rejects malformed or unsupported input with a safe reason (%#)', (text) => {
  expect(() => rewrite(text)).toThrow(/^Invalid HLS playlist$/)
})

test('bounds UTF-8 bytes, individual references, grant count and expanded output', () => {
  const segment = '#EXTINF:1,\ns'
  const large = '#EXTM3U\n#' + 'á'.repeat(524288) + '\n' + segment
  expect(() => rewrite(large)).toThrow(/^Invalid HLS playlist$/)
  expect(() => rewrite('#EXTM3U\n' + segment + 'x'.repeat(8192))).toThrow(
    /^Invalid HLS playlist$/,
  )
  const many = Array.from({ length: 8193 }, (_, i) => segment + i)
  expect(() => rewrite(['#EXTM3U', ...many].join('\n'))).toThrow(
    /^Invalid HLS playlist$/,
  )
  const repeated = '#EXTM3U\n' + (segment + '\n').repeat(5000)
  expect(() =>
    rewritePlaylist(repeated, finalUrl, () => '/' + 'a'.repeat(1024)),
  ).toThrow(/^Invalid HLS playlist$/)
})

test('rejects unused private fields and validates the whole window before issuing paths', () => {
  const issued: string[] = []
  const text = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=1
low
#EXT-X-STREAM-INF:BANDWIDTH=2,X-URI="secret"
high`
  expect(() =>
    rewritePlaylist(text, finalUrl, (url) => {
      issued.push(url.href)
      return '/child'
    }),
  ).toThrow(/^Invalid HLS playlist$/)
  expect(issued).toEqual([])
})

test('contains issuer errors and rejects paths that would escape the relay', () => {
  const text = '#EXTM3U\n#EXTINF:1,\nsecret'
  expect(() =>
    rewritePlaylist(text, finalUrl, (url) => {
      throw new Error(url.href)
    }),
  ).toThrow(/^HLS child issuance failed$/)
  for (const path of [
    '//private.example/s',
    'https://private.example/s',
    '/x\nsecret',
  ]) {
    expect(() => rewritePlaylist(text, finalUrl, () => path)).toThrow(
      /^Invalid HLS playlist$/,
    )
  }
})

test('keeps the session key and playlists distinct even when their references match', () => {
  const master = `#EXTM3U
#EXT-X-SESSION-KEY:METHOD=SAMPLE-AES,URI="same",KEYFORMAT="identity"
#EXT-X-STREAM-INF:BANDWIDTH=600000
same`
  expect(rewrite(master)).toEqual({
    output: master.replace('same', '/child/1').replace('same', '/child/2'),
    children: [
      'key https://cdn.example/redirected/video/same',
      'playlist https://cdn.example/redirected/video/same',
    ],
  })
})

test.each([
  'https:missing',
  'https:///missing',
  '///missing',
  'https://',
  'http:/x',
])('never repairs a malformed authority into a different child (%#)', (uri) => {
  expect(() => rewrite(`#EXTM3U\n#EXTINF:1,\n${uri}`)).toThrow(
    /^Invalid HLS playlist$/,
  )
})

test.each([
  'http://cdn.example/file',
  'https://127.0.0.1/file',
  'https://router.local/file',
  'https://[::1]/file',
])('applies Direct HTTP address restrictions to base and child (%#)', (uri) => {
  expect(() => rewrite(`#EXTM3U\n#EXTINF:1,\n${uri}`)).toThrow(
    /^Invalid HLS playlist$/,
  )
  expect(() =>
    rewritePlaylist('#EXTM3U\n#EXTINF:1,\ns', new URL(uri), () => '/child'),
  ).toThrow(/^Invalid HLS playlist$/)
})

test('replaces private rendition labels and group references consistently', () => {
  const master = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="cdn.example",NAME="cdn.example",LANGUAGE="pt-BR",DEFAULT=YES,AUTOSELECT=YES,CHANNELS="2",URI="pt"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="cdn.example",NAME="token=synthetic",LANGUAGE="en",URI="en"
#EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="token=synthetic",NAME="private",INSTREAM-ID="CC1"
#EXT-X-STREAM-INF:BANDWIDTH=500000,AUDIO="cdn.example",CLOSED-CAPTIONS="token=synthetic",STABLE-VARIANT-ID="cdn.example"
video`
  expect(rewrite(master).output).toBe(`#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="g1",NAME="pt-BR 1",LANGUAGE="pt-BR",DEFAULT=YES,AUTOSELECT=YES,CHANNELS="2",URI="/child/1"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="g1",NAME="en 2",LANGUAGE="en",URI="/child/2"
#EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="g2",NAME="3",INSTREAM-ID="CC1"
#EXT-X-STREAM-INF:BANDWIDTH=500000,AUDIO="g1",CLOSED-CAPTIONS="g2"
/child/3`)
})

test.each([
  '#EXT-X-KEY:METHOD=AES-128,URI="key",NAME="token=synthetic"',
  '#EXT-X-KEY:METHOD=AES-128,URI="key",IV=cdn.example',
  '#EXT-X-MAP:URI="init",BYTERANGE="token=synthetic"',
  '#EXT-X-START:TIME-OFFSET=cdn.example',
  '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="x",LANGUAGE="cdn.example"',
  '#EXT-X-STREAM-INF:BANDWIDTH=token=synthetic',
  '#EXT-X-STREAM-INF:BANDWIDTH=1,CODECS="cdn.example"',
  '#EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=1,URI="i",AUDIO="a"',
  '#EXT-X-PROGRAM-DATE-TIME:192.0.2.1',
])('rejects misplaced or unsafe metadata before issuing grants (%#)', (tag) => {
  const text = `#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nlow\n${tag}${tag.startsWith('#EXT-X-STREAM-INF') ? '\nmid' : ''}\n#EXT-X-STREAM-INF:BANDWIDTH=2\nhigh`
  const issued: string[] = []
  expect(() =>
    rewritePlaylist(text, finalUrl, () => {
      issued.push('grant')
      return '/child'
    }),
  ).toThrow(/^Invalid HLS playlist$/)
  expect(issued).toEqual([])
})

test('keeps accessibility, language, alternate video and session key semantics', () => {
  const master = `#EXTM3U
#EXT-X-START:TIME-OFFSET=-2.5,PRECISE=YES
#EXT-X-SESSION-KEY:METHOD=AES-128,URI="key",KEYFORMAT="identity",KEYFORMATVERSIONS="1"
#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="camera",NAME="private",LANGUAGE="zh-Hant-TW",ASSOC-LANGUAGE="en-US",CHARACTERISTICS="public.accessibility.describes-video,cdn.example",URI="angle"
#EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=90000,VIDEO="camera",URI="frames"
#EXT-X-STREAM-INF:BANDWIDTH=400000,VIDEO="camera",CLOSED-CAPTIONS=NONE,CODECS="hvc1.1.6.L93.B0,mp4a.40.2",RESOLUTION=1280x720,FRAME-RATE=29.970
main`
  expect(rewrite(master).output).toBe(
    master
      .replaceAll('"camera"', '"g1"')
      .replace('"private"', '"zh-Hant-TW 1"')
      .replace(',cdn.example', '')
      .replace('"key"', '"/child/1"')
      .replace('"angle"', '"/child/2"')
      .replace('"frames"', '"/child/3"')
      .replace('main', '/child/4'),
  )
})

test.each([
  '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="PT",FORCED=YES',
  '#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="v",NAME="Main",FORCED=NO',
  '#EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="c",NAME="PT",INSTREAM-ID="CC1",FORCED=YES',
  '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="PT",URI="pt",DEFAULT=YES,AUTOSELECT=NO',
  '#EXT-X-MEDIA:AUTOSELECT=NO,TYPE=AUDIO,GROUP-ID="a",NAME="PT",DEFAULT=YES',
  '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="PT",DEFAULT=YES,URI="pt"\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="EN",DEFAULT=YES,AUTOSELECT=YES',
  '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="PT",URI="pt",DEFAULT=YES\n#EXT-X-MEDIA:DEFAULT=YES,NAME="EN",GROUP-ID="s",TYPE=SUBTITLES,URI="en"',
  '#EXT-X-MEDIA:TYPE=AUDIO,NAME="PT",URI="pt"',
  '#EXT-X-MEDIA:GROUP-ID="a",NAME="PT",URI="pt"',
  '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",URI="pt"',
  '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="PT",NAME="EN"',
  '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="PT",URI="pt"\n#EXT-X-MEDIA:NAME="PT",GROUP-ID="a",TYPE=AUDIO,URI="other"',
  '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="PT"',
  '#EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="c",NAME="PT"',
  '#EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="c",NAME="PT",INSTREAM-ID="CC1",URI="cc"',
  '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="PT",INSTREAM-ID="CC1"',
  '#EXT-X-STREAM-INF:BANDWIDTH=2,AUDIO="missing"\nhigh',
  '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="shared",NAME="EN",URI="sub"\n#EXT-X-STREAM-INF:BANDWIDTH=2,SUBTITLES="shared",AUDIO="shared"\nhigh',
  '#EXT-X-STREAM-INF:BANDWIDTH=2,SUBTITLES="missing"\nhigh',
  '#EXT-X-STREAM-INF:BANDWIDTH=2,CLOSED-CAPTIONS="NONE"\nhigh',
  '#EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=2,VIDEO="missing",URI="frames"',
])(
  'rejects invalid renditions and unresolved groups before issuing grants (%#)',
  (tags) => {
    const text = `#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nlow\n${tags}`
    let issued = 0
    expect(() =>
      rewritePlaylist(text, finalUrl, () => `/child/${++issued}`),
    ).toThrow(/^Invalid HLS playlist$/)
    expect(issued).toBe(0)
  },
)

test('resolves forward references by type across languages', () => {
  const master = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO="same",SUBTITLES="same",CLOSED-CAPTIONS=NONE
main
#EXT-X-MEDIA:GROUP-ID="same",TYPE=AUDIO,NAME="PT",LANGUAGE="pt",URI="pt-audio"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="same",NAME="EN",LANGUAGE="en",URI="en-audio"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="same",NAME="EN",URI="sub"`
  expect(rewrite(master).output).toBe(`#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO="g1",SUBTITLES="g2",CLOSED-CAPTIONS=NONE
/child/1
#EXT-X-MEDIA:GROUP-ID="g1",TYPE=AUDIO,NAME="pt 1",LANGUAGE="pt",URI="/child/2"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="g1",NAME="en 2",LANGUAGE="en",URI="/child/3"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="g2",NAME="3",URI="/child/4"`)
})

test('keeps corresponding audio names across variants even when track order changes', () => {
  const master = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO="low",CLOSED-CAPTIONS="cc"
low-video
#EXT-X-STREAM-INF:BANDWIDTH=2,AUDIO="high",CLOSED-CAPTIONS="cc"
high-video
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="low",NAME="PT",LANGUAGE="pt",URI="main-low"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="low",NAME="private",LANGUAGE="pt",URI="other-low"
#EXT-X-MEDIA:NAME="private",TYPE=AUDIO,GROUP-ID="high",LANGUAGE="pt",URI="other-high"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="high",NAME="PT",LANGUAGE="pt",URI="main-high"
#EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="cc",NAME="PT",LANGUAGE="pt",INSTREAM-ID="SERVICE63"`
  expect(rewrite(master).output).toBe(`#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO="g1",CLOSED-CAPTIONS="g2"
/child/1
#EXT-X-STREAM-INF:BANDWIDTH=2,AUDIO="g3",CLOSED-CAPTIONS="g2"
/child/2
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="g1",NAME="pt 1",LANGUAGE="pt",URI="/child/3"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="g1",NAME="pt 2",LANGUAGE="pt",URI="/child/4"
#EXT-X-MEDIA:NAME="pt 2",TYPE=AUDIO,GROUP-ID="g3",LANGUAGE="pt",URI="/child/5"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="g3",NAME="pt 1",LANGUAGE="pt",URI="/child/6"
#EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="g2",NAME="pt 3",LANGUAGE="pt",INSTREAM-ID="SERVICE63"`)
})

test('allows one default per type and group with optional AUTOSELECT', () => {
  const master = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO="low",SUBTITLES="low"
low
#EXT-X-STREAM-INF:BANDWIDTH=2,AUDIO="high"
high
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="low",NAME="Main",DEFAULT=YES
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="high",NAME="Main",DEFAULT=YES
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="low",NAME="Forced",DEFAULT=YES,AUTOSELECT=YES,FORCED=YES,URI="pt"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="low",NAME="Full",DEFAULT=NO,AUTOSELECT=NO,FORCED=NO,URI="full"`
  expect(rewrite(master).output).toContain(
    `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="g1",NAME="1",DEFAULT=YES
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="g3",NAME="1",DEFAULT=YES
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="g2",NAME="2",DEFAULT=YES,AUTOSELECT=YES,FORCED=YES,URI="/child/3"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="g2",NAME="3",DEFAULT=NO,AUTOSELECT=NO,FORCED=NO,URI="/child/4"`,
  )
})

const renditions = `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="English",LANGUAGE="en",URI="en"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Director Commentary",LANGUAGE="pt",URI="commentary"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="b",NAME="Portuguese",LANGUAGE="pt",URI="pt"`
const low = '#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO="a"\nlow'
const high = '#EXT-X-STREAM-INF:BANDWIDTH=2,AUDIO="b"\nhigh'

test.each([
  [renditions, low, ['en']],
  [high, renditions, ['pt']],
  [`${high}\n${low}`, renditions, ['en', 'pt']],
  [renditions, '#EXT-X-STREAM-INF:BANDWIDTH=1\nlow', []],
] as const)(
  'only referenced dialogue proves a language (case %#)',
  async (first, second, expected) => {
    const tracks = await manifestTracks(
      new Response(`#EXTM3U\n${first}\n${second}`),
      finalUrl,
      () => true,
    )
    expect(heardIn(tracks!)).toEqual(expected)
  },
)

test('a missing audio group rejects the manifest before proving dialogue', async () => {
  await expect(
    manifestTracks(
      new Response(
        `#EXTM3U\n${renditions}\n#EXT-X-STREAM-INF:BANDWIDTH=1,AUDIO="missing"\nlow`,
      ),
      finalUrl,
      () => true,
    ),
  ).rejects.toMatchObject({ kind: 'unplayable' })
})
