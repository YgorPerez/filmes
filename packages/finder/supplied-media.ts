// Media the viewer brings (#2569, spec #2567): a file on this device or an authorized HTTPS link. Everything here runs
// in the browser: the server never fetches her link, the link and the file are never saved, and a file's access ends
// with the page. Before the player switches, the media opens in an element of its own, so a failed choice leaves the
// current video playing.

/** Its words on the site and in the app. */
export const SUPPLIED = {
  label: 'Usar arquivo ou link próprio',
  lead: 'Um arquivo deste aparelho ou um link https que você pode acessar. Ele toca só aqui: o Finder não guarda nem envia o arquivo ou o link.',
  link: 'Link HTTPS do vídeo',
  open: 'Abrir link',
  invalid: 'Cole um link https://, sem usuário nem senha.',
} as const

/** What a read of the link's first bytes said. */
export type LinkProbe = {
  /** The page may read its bytes: the server allows this site (CORS). */
  readable: boolean
  /** It answers a byte range, so seeking does not start over. */
  seekable: boolean
  problem?: 'unreadable' | 'denied' | 'expired' | 'unreachable'
}

export type SuppliedKind = 'file' | 'link'

export type SuppliedCheck = LinkProbe & {
  kind: SuppliedKind
  /** The browser opened it in a media element. */
  opened: boolean
}

/** Her text as a link the player may open: https only, with no user or
 * password in it. */
export function suppliedLink(text: string) {
  let url: URL
  try {
    url = new URL(text.trim())
  } catch {
    return undefined
  }
  if (url.protocol !== 'https:' || url.username || url.password) return
  return url
}

/** Reads the first two bytes of the link from this device: no cookie, no
 * referrer, nothing kept. */
export async function probeLink(
  url: URL,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<LinkProbe> {
  signal.throwIfAborted()
  let response: Response
  try {
    response = await fetcher(url.href, {
      headers: { range: 'bytes=0-1' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal,
    })
  } catch (error) {
    signal.throwIfAborted()
    if (error instanceof TypeError)
      return { readable: false, seekable: false, problem: 'unreadable' }
    throw error
  }
  void response.body?.cancel().catch(() => undefined)
  if (response.status === 401 || response.status === 403)
    return { readable: false, seekable: false, problem: 'denied' }
  if (response.status === 404 || response.status === 410)
    return { readable: false, seekable: false, problem: 'expired' }
  if (!response.ok)
    return { readable: false, seekable: false, problem: 'unreachable' }
  return { readable: true, seekable: response.status === 206 }
}

/** How long the media element may take to read the start of the media. */
export const SUPPLIED_OPEN_MS = 20_000

/** Whether this browser opens the media, in an element that is not the
 * player's: the current video keeps playing meanwhile. */
export function opensHere(src: string, signal: AbortSignal) {
  return new Promise<boolean>((finish, fail) => {
    const video = document.createElement('video')
    video.muted = true
    video.preload = 'metadata'
    const timer = window.setTimeout(() => done(false), SUPPLIED_OPEN_MS)
    function done(opened: boolean) {
      window.clearTimeout(timer)
      video.removeAttribute('src')
      video.load()
      signal.removeEventListener('abort', cancel)
      finish(opened)
    }
    function cancel() {
      done(false)
      fail(signal.reason)
    }
    video.addEventListener(
      'loadedmetadata',
      () => done(video.videoWidth > 0 || video.duration > 0),
      { once: true },
    )
    video.addEventListener('error', () => done(false), { once: true })
    signal.addEventListener('abort', cancel, { once: true })
    video.src = src
  })
}

/** Checks the file or link before the player switches to it. */
export async function checkSupplied(
  supplied: { kind: 'file'; src: string } | { kind: 'link'; url: URL },
  signal: AbortSignal,
): Promise<SuppliedCheck> {
  if (supplied.kind === 'file')
    return {
      kind: 'file',
      readable: true,
      seekable: true,
      opened: await opensHere(supplied.src, signal),
    }
  const [probe, opened] = await Promise.all([
    probeLink(supplied.url, signal),
    opensHere(supplied.url.href, signal),
  ])
  return { kind: 'link', ...probe, opened }
}

const KEEPS = ' O vídeo atual continua.'
const FAILURES = {
  denied: 'O servidor do link recusou o acesso.',
  expired: 'O link expirou ou o arquivo não existe mais.',
  unreachable: 'O servidor do link não respondeu.',
  unreadable: 'O link não abriu, e o servidor dele bloqueia a leitura (CORS).',
}

/** Where the media plays: this page's player, or the phone app's (#2581),
 * which opens it in a player of its own and is not bound by CORS. */
export type SuppliedPlace = 'browser' | 'app'

const PLACES = {
  browser: {
    here: 'direto no navegador',
    format: 'Este navegador não abre o formato deste arquivo.',
    keeps: KEEPS,
  },
  app: {
    here: 'direto no app',
    format: 'Este aparelho não abre o formato deste arquivo.',
    // The title page stays where it was: no video played before the choice.
    keeps: '',
  },
}

/** What she reads after a check: the outcome, never the link. */
export function suppliedReport(
  check: SuppliedCheck,
  place: SuppliedPlace = 'browser',
): {
  ok: boolean
  message: string
} {
  const { here, format, keeps } = PLACES[place]
  if (!check.opened)
    return {
      ok: false,
      message: (check.problem ? FAILURES[check.problem] : format) + keeps,
    }
  const plays = 'O link toca ' + here
  return {
    ok: true,
    message:
      check.kind === 'file'
        ? 'O arquivo deste aparelho toca ' + here + '.'
        : !check.readable
          ? plays +
            ', mas o servidor bloqueia a leitura dos bytes (CORS): não dá para conferir o áudio nem o avanço.'
          : !check.seekable
            ? plays +
              ', mas o servidor não aceita pedir um trecho: avançar pode não funcionar.'
            : plays + ', e dá para avançar e voltar.',
  }
}
