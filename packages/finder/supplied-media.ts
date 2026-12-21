// Media the viewer brings (#2569, spec #2567): a file on this device or an authorized HTTPS link. Everything here runs
// in the browser: the server never fetches her link, the link and the file are never saved, and a file's access ends
// with the page. Before the player switches, the media opens in an element of its own, so a failed choice leaves the
// current video playing.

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

/** What she reads after a check: the outcome, never the link. */
export function suppliedReport(check: SuppliedCheck): {
  ok: boolean
  message: string
} {
  if (check.kind === 'file')
    return check.opened
      ? {
          ok: true,
          message: 'O arquivo deste aparelho toca direto no navegador.',
        }
      : {
          ok: false,
          message:
            'Este navegador não abre o formato deste arquivo. O vídeo atual continua.',
        }
  if (!check.opened) {
    const reasons = {
      denied:
        'O servidor do link recusou o acesso. Confira se ele ainda vale para você. O vídeo atual continua.',
      expired:
        'O link expirou ou o arquivo não existe mais. Gere um link novo. O vídeo atual continua.',
      unreachable:
        'O servidor do link não respondeu. Tente de novo mais tarde. O vídeo atual continua.',
      unreadable:
        'O link não abriu, e o servidor dele não deixa este site ler os bytes (CORS) para saber o motivo. Ele pode ter expirado. O vídeo atual continua.',
    }
    return {
      ok: false,
      message: check.problem
        ? reasons[check.problem]
        : 'O link responde, mas este navegador não abre o formato do arquivo. O vídeo atual continua.',
    }
  }
  if (!check.readable)
    return {
      ok: true,
      message:
        'O link toca direto no navegador, mas o servidor dele não deixa este site ler os bytes (CORS): não dá para conferir o áudio nem saber se avançar funciona.',
    }
  if (!check.seekable)
    return {
      ok: true,
      message:
        'O link toca direto no navegador, mas o servidor dele não aceita pedir um trecho: avançar ou voltar pode não funcionar.',
    }
  return {
    ok: true,
    message: 'O link toca direto no navegador, e dá para avançar e voltar.',
  }
}
