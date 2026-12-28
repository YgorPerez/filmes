// MyAnimeList in memory (#4199), by its documentation of 2026-12-28 (https://myanimelist.net/apiconfig/references/api/v2): the two
// writes to an entry of her list and nothing else. Any other request is kept in `forbidden` and fails, so a test sees it.

export type MalStatus =
  | 'watching'
  | 'completed'
  | 'on_hold'
  | 'dropped'
  | 'plan_to_watch'

export interface MalThere {
  status: MalStatus
  score: number
  progress: number
}

/** What the next write meets: `lost` gets there and is never answered. */
export type Trouble = 'lost' | 'offline' | Response

const PATH = /^\/v2\/anime\/(\d+)\/my_list_status$/
const FIELDS = new Set(['status', 'score', 'num_watched_episodes'])

const cut = () =>
  new TypeError('fetch failed', { cause: new Error('read ECONNRESET') })

export class MalSite {
  readonly list = new Map<number, MalThere>()
  /** Each write that got there, in order. */
  readonly sent: string[] = []
  /** The entries a write created. */
  readonly created: number[] = []
  /** The ones it created with a score of 0, which may be there by then. */
  readonly unscored: number[] = []
  /** The counts that went up. */
  readonly rose: { id: number; from: number; to: number }[] = []
  /** The ones it told, beside a new count, the state they already had. */
  readonly restated: number[] = []
  /** Any other request. */
  readonly forbidden: string[] = []
  readonly troubles: Trouble[] = []
  /** The titles it takes no entry of. */
  readonly unknown = new Set<number>()
  tokens = new Set(['fake-token-of-teo'])
  /** How many good answers had their body read. */
  bodiesRead = 0
  /** What happens as each request comes. */
  onRequest: (() => Promise<void> | void) | null = null

  /** She changes it there. */
  put(id: number, status: MalStatus, progress: number, score = 0) {
    this.list.set(id, { status, progress, score })
    return this
  }

  async answer(address: string, init: RequestInit = {}): Promise<Response> {
    const { origin, pathname, search } = new URL(address)
    const id = Number(PATH.exec(pathname)?.[1])
    const { method = 'GET' } = init
    if (
      origin !== 'https://api.myanimelist.net' ||
      search !== '' ||
      !id ||
      (method !== 'PATCH' && method !== 'DELETE')
    ) {
      this.forbidden.push(`${method} ${address}`)
      throw new TypeError('not allowed')
    }
    await this.onRequest?.()
    const trouble = this.troubles.shift()
    if (trouble === 'offline') throw cut()
    if (trouble instanceof Response) return trouble
    const token = new Headers(init.headers).get('authorization')?.slice(7)
    if (!token || !this.tokens.has(token))
      return Response.json({ error: 'invalid_token' }, { status: 401 })
    if (this.unknown.has(id))
      return Response.json(
        { error: 'invalid_content', message: 'invalid_content' },
        { status: 400 },
      )
    const is = this.list.get(id)
    if (method === 'DELETE') {
      this.sent.push(`- ${id}`)
      this.list.delete(id)
      if (trouble === 'lost') throw cut()
      return is ? this.entry('[]') : new Response('', { status: 404 })
    }
    const form = new URLSearchParams(init.body as string)
    for (const field of form.keys())
      if (!FIELDS.has(field)) this.forbidden.push(`field ${field}`)
    this.sent.push(`${id} ${form}`)
    const status = form.get('status')
    const score = form.get('score')
    const progress = form.get('num_watched_episodes')
    const next: MalThere = {
      status: (status as MalStatus) ?? is?.status ?? 'watching',
      score: score === null ? (is?.score ?? 0) : Number(score),
      progress: progress === null ? (is?.progress ?? 0) : Number(progress),
    }
    if (!is) this.created.push(id)
    if (!is && score === '0') this.unscored.push(id)
    if (next.progress > (is?.progress ?? 0))
      this.rose.push({ id, from: is?.progress ?? 0, to: next.progress })
    if (is && status === is.status && next.progress !== is.progress)
      this.restated.push(id)
    this.list.set(id, next)
    if (trouble === 'lost') throw cut()
    return this.entry(JSON.stringify({ ...next, comments: 'hers' }))
  }

  /** A good answer, which tells when somebody reads what it carries. */
  private entry(body: string) {
    return new Response(
      new ReadableStream(
        {
          pull: (stream) => {
            this.bodiesRead++
            stream.enqueue(new TextEncoder().encode(body))
            stream.close()
          },
        },
        { highWaterMark: 0 },
      ),
    )
  }
}
