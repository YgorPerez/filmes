// What a play does when it fails, on the web and on Android (#2092, map
// #2090): a file that will not open gives way to the next compatible source,
// saying what switched; a provider that is down or an
// account it refuses is not asked again on its own; a saved position that
// could not be read offers "Tentar de novo" or "Começar do início", and never
// overwrites what was saved. The Android player follows the same table, held
// equal by playback-recovery-golden.json (PlaybackRecoveryTest.kt).

import type { FailureCode } from '@filmes/engine/failure-codes'
import { languageName } from './subtitles.ts'

/** Start preparing one alternative alongside a silent conversion (#3242, #4487). */
export const CONVERSION_MS = 2000

const origin =
  /^(add|info|select|link)\/(rejected|malformed|timeout|transport|local)$/

export function resolverOrigin(value?: string | null) {
  return value && origin.test(value) ? value : undefined
}

export const attemptNote = (n: number) =>
  `Tentando fonte compatível · tentativa ${n}`

/** A language in the middle of a sentence: "alemão". */
export const inSentence = (code: string) => {
  const name = languageName(code)
  return name.charAt(0).toLocaleLowerCase('pt-BR') + name.slice(1)
}

/** With no room for "(Brasil)": "português". */
export const short = (name: string) => name.replace(/ \(.*\)$/, '')

/** The files in the wanted language, searched side by side (#2703, #2801):
 * "Procurando em 15 fontes em alemão ao mesmo tempo · 3 descartadas". */
export const languageNote = (code: string, tried: number, total: number) => {
  const discarded = Math.min(tried, total)
  return (
    `Procurando em ${total} ${total === 1 ? 'fonte' : 'fontes'} em ${inSentence(code)}` +
    (total === 1 ? '' : ' ao mesmo tempo') +
    (discarded
      ? ` · ${discarded} ${discarded === 1 ? 'descartada' : 'descartadas'}`
      : '')
  )
}

/** None of them opened: which language plays instead, when the file says it. */
export const missedNote = (code: string, playing?: string) =>
  `Nenhuma fonte abriu em ${inSentence(code)}. ` +
  (playing ? `Tocando em ${inSentence(playing)}.` : 'Tocando em outro idioma.')

export const OTHER_LANGUAGE = 'Assistir em outro idioma'

/** While another language plays (#2704): what is said of the wanted one, and
 * the button for it. */
export const languageOfferLabels = (code: string) => {
  const name = inSentence(code)
  return {
    ask: { action: `Tentar em ${name}` },
    searching: { note: `Procurando em ${name}` },
    none: { note: `Nenhuma fonte nova em ${name}.` },
    ready: {
      note: `Encontramos uma fonte em ${name}.`,
      action: `Trocar para ${name}`,
    },
  } satisfies Record<string, { note?: string; action?: string }> as Record<
    'ask' | 'searching' | 'none' | 'ready',
    { note?: string; action?: string }
  >
}

/** The file that plays has the wanted language, and it did not open at first
 * (#2936). Only a browser asks a converter for it: the app has no such text. */
export const languageBackLabels = (code: string) => {
  const name = inSentence(code)
  return {
    note: `O áudio em ${name} já abre aqui.`,
    action: `Trocar para ${name}`,
  }
}

/** Why the wanted language does not play here: its files do not open in this
 * browser (#2765), or the one that plays has it and Real-Debrid's converter,
 * which this browser needs for it, is out (#3004). */
export const languageUnheardNote = (name: string, converter = false) =>
  converter
    ? `O áudio em ${name} depende do conversor do Real-Debrid, que não respondeu.`
    : `O áudio em ${name} não abre neste navegador.`

/** While another language plays for the wanted one: where it plays, as the Voz
 * panel says it. */
export const languageElsewhereLabels = (
  code: string,
  way: 'app' | 'extension' | 'motor',
  converter?: boolean,
) => {
  const name = inSentence(code)
  const note = languageUnheardNote(name, converter)
  if (way === 'app')
    return { note, action: `Continuar em ${short(name)} no app` }
  return way === 'extension'
    ? {
        note: note + ' Com a extensão do Finder, o áudio toca aqui.',
        action: 'Instalar a extensão',
      }
    : {
        note: note + ' Com o Motor do filmes, o áudio toca aqui.',
        action: 'Instalar o Motor',
      }
}

/** The same in the one line under the web player's picture (#3186), which has
 * room for a few words: why it does not play is in Voz. */
export const languageLine = (code: string, plays: boolean) =>
  short(languageName(code)) + (plays ? ' já toca aqui.' : ' não toca aqui.')

/** How long a resolver request waits for the Finder before the play says it
 * took too long (`network_timeout`), on the web and on Android (#2171). */
export const RESOLVER_TIMEOUT_MS = 60_000

/** Why the play stopped:
 * - `file`: the sources tried did not open; the next one may.
 * - `none`: no source within her language, quality and playback settings, or
 *   only gravações de cinema (`camera_only`, #4331).
 * - `preparing`: the provider is still preparing the file.
 * - `provider`: the provider or the addons did not answer, or the addons
 *   asked for a pause: not asked again on their own.
 * - `account`: the provider refused the Casa's account or key.
 * - `rules`: the title is past a child's classification.
 * - `session`: this device or browser is no longer signed in.
 * - `profile`: the profile is locked.
 * - `playback`: the Casa does not play (#2610), or someone who watches has
 *   not accepted the Termos de reprodução (#2611).
 * - `server`: the Finder is busy, down, or behind a gateway page.
 * - `network`: the request did not reach the Finder, or timed out.
 * - `request`: the Finder refused the request, found nothing to play, or
 *   answered an error it did not name.
 * - `app`: the app or the page failed on this device before an answer.
 * - `unknown`: anything else. */
export type RecoveryKind =
  | 'file'
  | 'none'
  | 'preparing'
  | 'provider'
  | 'account'
  | 'rules'
  | 'session'
  | 'profile'
  | 'playback'
  | 'server'
  | 'network'
  | 'request'
  | 'app'
  | 'unknown'

/** What the screen offers, in order. The hosts carry each out; none changes
 * a preference or the playback method without her tap:
 * - `sources`: Qualidade › Fonte, the other sources of the title.
 * - `settings`: Você › Reprodução, to review the profile.
 * - `retry`: the same request again, by her hand.
 * - `casa`: the Casa's page, where its account and key are: on Android,
 *   Administrar a Casa.
 * - `signin`: the login again: /entrar on the web, the app's start on
 *   Android.
 * - `terms`: the Termos de reprodução of who watched, on this device: the
 *   web's dialog, the app's terms screen on Android. */
export type RecoveryAction =
  | 'sources'
  | 'settings'
  | 'retry'
  | 'casa'
  | 'signin'
  | 'terms'

export type Recovery = {
  kind: RecoveryKind
  message: string
  actions: RecoveryAction[]
}

export const RECOVERY_LABELS: Record<RecoveryAction, string> = {
  sources: 'Escolher outra fonte',
  settings: 'Você › Reprodução',
  retry: 'Tentar novamente',
  casa: 'Abrir a Casa',
  signin: 'Entrar de novo',
  terms: 'Ver os termos',
}

/** The TV only needs recoveryFallback. Keep the lookup table out of its
 * bundle when it never asks for a kind. */
const KINDS: Partial<Record<FailureCode<'playback'>, RecoveryKind>> = {
  no_source: 'none',
  camera_only: 'none',
  preparing: 'preparing',
  provider_unavailable: 'provider',
  addon_unavailable: 'provider',
  addon_throttled: 'provider',
  provider_denied: 'account',
  invalid_key: 'account',
  file_restricted: 'rules',
  age_rating: 'rules',
  unauthorized: 'session',
  locked: 'profile',
  playback_off: 'playback',
  playback_terms: 'playback',
  busy: 'server',
  unavailable: 'server',
  gateway_error: 'server',
  network_timeout: 'network',
  network_offline: 'network',
  network_error: 'network',
  invalid_request: 'request',
  forbidden: 'request',
  not_found: 'request',
  http_error: 'request',
  app_error: 'app',
}

/** The kind of a resolver error code, as the server answers it, or of a
 * transport failure the host named (`network_*`, `gateway_error`,
 * `http_error`). */
export const recoveryKind = (error: string | undefined): RecoveryKind =>
  (isResolverCode(error) && KINDS[error]) || 'unknown'

/** Whether `error` is one of the codes above. */
export const isResolverCode = (
  error: unknown,
): error is FailureCode<'playback'> =>
  typeof error === 'string' &&
  Object.prototype.hasOwnProperty.call(KINDS, error)

const STATUS_CODES: Record<number, FailureCode<'playback'>> = {
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  429: 'busy',
  451: 'file_restricted',
}

/** The code of an answer that carried no error of its own: the one its
 * status stands for, a gateway's page for a 5xx, `http_error` for the rest. */
export const httpFailure = (status: number): FailureCode<'playback'> =>
  STATUS_CODES[status] ?? (status >= 500 ? 'gateway_error' : 'http_error')

/** The reasons the server also says in `X-Finder-Error` (`addonFailure`): a
 * gateway may replace the body of a 502, and leaves the header. */
export const NAMED_FAILURES: readonly FailureCode<'playback'>[] = [
  'provider_unavailable',
  'addon_unavailable',
  'addon_throttled',
  'provider_denied',
  'invalid_key',
]
/** The code of an answer whose body gives no reason: the one `named` in its
 * header, or else its status, which never tells whose failure it was. */
export const unnamedFailure = (status: number, named?: string | null) =>
  (status === 502 && NAMED_FAILURES.find((code) => code === named)) ||
  httpFailure(status)

export const CONVERSION_MESSAGES = {
  refused:
    'O conversor do Real-Debrid recusou este arquivo. Tente outra fonte.',
  slow: 'A conversão demorou demais. Tente novamente em instantes.',
  network:
    'A conexão com o conversor falhou. Confira a conexão e tente novamente.',
  incompatible:
    'Este arquivo não é compatível com o aparelho. Tente outra fonte.',
}

/** One cause, one sentence (#2147). */
export const RECOVERY_MESSAGES: Partial<Record<string, string>> = {
  provider_unavailable:
    'O serviço de debrid não respondeu. Não tentamos de novo sozinhos: tente daqui a alguns minutos.',
  addon_unavailable:
    'As fontes de torrent não responderam. Não tentamos de novo sozinhos: tente daqui a alguns minutos.',
  addon_throttled:
    'As fontes de torrent pediram uma pausa por excesso de pedidos. Tente de novo em um minuto.',
  provider_denied:
    'O serviço de debrid recusou o acesso da conta ou da rede. Confira a conta na Casa.',
  invalid_key:
    'A chave do serviço de debrid foi recusada. Atualize a chave na Casa.',
  file_restricted:
    'O serviço de debrid bloqueou o arquivo. Consulte “Onde assistir” na ficha do título para procurar uma opção autorizada.',
  age_rating: 'Este título passa da classificação do perfil infantil.',
  unauthorized: 'Este aparelho saiu da sua conta. Entre de novo para assistir.',
  locked: 'Este perfil está bloqueado. Desbloqueie o perfil e tente novamente.',
  playback_off:
    'A reprodução não está liberada nesta Casa. Peça a quem cuida do Finder para liberar.',
  playback_terms:
    'Quem assiste precisa aceitar os Termos de reprodução antes. Veja os termos neste aparelho.',
  busy: 'Muitos pedidos em pouco tempo. Espere alguns segundos e tente novamente.',
  unavailable:
    'O Finder não conseguiu liberar a reprodução agora. Tente de novo em alguns minutos.',
  gateway_error:
    'O serviço do Finder falhou ao buscar a fonte. Espere um minuto e tente novamente.',
  invalid_request:
    'O Finder recusou o pedido. Atualize o app ou a página e tente novamente.',
  forbidden:
    'O Finder não liberou esta reprodução. Atualize o app ou a página e tente novamente.',
  not_found:
    'O Finder não encontrou este título. Atualize o app ou a página e tente novamente.',
  http_error:
    'O Finder respondeu com um erro inesperado. Tente novamente; se continuar, atualize o app ou a página.',
  app_error:
    'O Finder falhou neste aparelho antes da resposta. Tente novamente; se continuar, atualize o app ou a página.',
  network_timeout:
    'O Finder demorou demais para responder. Confira a conexão e tente novamente.',
  network_offline:
    'Sem conexão com a internet. Confira o Wi-Fi ou os dados móveis e tente novamente.',
  network_error: 'A conexão com o Finder caiu. Tente novamente.',
}

/** The next step of each of those, where it is not to try again. */
const STEPS: Partial<Record<string, RecoveryAction[]>> = {
  provider_denied: ['casa'],
  invalid_key: ['casa'],
  file_restricted: [],
  age_rating: [],
  unauthorized: ['signin'],
  playback_off: [],
  playback_terms: ['terms'],
}

type Context = {
  /** An episode, not a film. */
  episode?: boolean
  /** The source the request started after: 0 is the first. */
  from?: number
  /** Sources that did not open in this play, on the server or the device. */
  tried?: number
  /** The title has other sources to choose by hand. */
  others?: boolean
  /** "Só estes" is on for her audio (#3937). */
  onlyHers?: boolean
}

export const noun = (episode?: boolean) => (episode ? 'episódio' : 'título')
export const sources = (n: number) => (n === 1 ? '1 fonte' : `${n} fontes`)

/** What the page of a TV says when the resolver answered `error` (undefined when
 * nothing named the cause). It carries only this: it offers no way on, and
 * knows of no other source nor of "Só estes". */
export function recoveryMessage(
  error: string | undefined,
  context: Pick<Context, 'episode' | 'tried'> = {},
): string {
  const fixed = error === undefined ? undefined : RECOVERY_MESSAGES[error]
  return fixed || recoveryFallback(error, context)
}

/** The TV supplies fixed messages in the document and shares the dynamic ones. */
export function recoveryFallback(
  error: string | undefined,
  { episode, tried = 0 }: Pick<Context, 'episode' | 'tried'> = {},
): string {
  if (error === 'preparing')
    return 'O serviço de debrid está preparando o arquivo. Tente novamente em instantes.'
  const what = noun(episode)
  if (error === 'camera_only')
    return (
      (tried > 0
        ? `Tentamos ${sources(tried)} deste ${what} e nenhuma abriu. Só resta gravação de cinema`
        : `Só achamos gravação de cinema deste ${what}`) +
      ', com imagem e som piores. Ela só toca se você escolher.'
    )
  if (error !== 'no_source')
    return `Não foi possível buscar a fonte deste ${what}.`
  return tried > 0
    ? `Tentamos ${sources(tried)} deste ${what} e nenhuma abriu.`
    : `Nenhuma fonte deste ${what} combina com o áudio, a qualidade e a reprodução do perfil.`
}

/** The same for who may have asked for another source, or has "Só estes" on. */
function messageOf(error: string | undefined, context: Context) {
  const { episode, from = 0, tried = 0, onlyHers } = context
  if (error === 'no_source' && tried === 0) {
    if (onlyHers)
      return `Nenhuma fonte deste ${noun(episode)} abriu nos seus idiomas de áudio. Você escolheu “Só estes” em Reprodução.`
    if (from)
      return 'Não há outra fonte que combine com o áudio, a qualidade e a reprodução do perfil.'
  }
  return recoveryMessage(error, context)
}

function recoveryActions(
  error: string | undefined,
  { tried = 0, others = false, onlyHers }: Context,
): RecoveryAction[] {
  if (error !== undefined && RECOVERY_MESSAGES[error])
    return STEPS[error] ?? ['retry']
  if (error === 'camera_only') return ['sources', 'retry']
  if (error === 'preparing' || (error === 'no_source' && tried > 0))
    return others ? ['sources', 'retry'] : ['retry']
  if (error !== 'no_source') return ['retry']
  if (!others) return ['settings', 'retry']
  return onlyHers ? ['sources', 'settings'] : ['sources']
}

/** Its message, and what the screen offers. */
export function resolverRecovery(
  error: string | undefined,
  context: Context = {},
): Recovery {
  const { tried = 0 } = context
  const none = error === 'no_source' || error === 'camera_only'
  return {
    kind: none && tried > 0 ? 'file' : recoveryKind(error),
    message: messageOf(error, context),
    actions: recoveryActions(error, context),
  }
}

/** Why the player left a source by itself: it began to open and showed no
 * picture, it played and then stopped loading, or it arrived slower than it
 * played (#4999). */
export type LeftSource = 'unopened' | 'stopped' | 'slow'

/** The sources the player left by itself since the last one that played
 * (#3721): how many did not open, and whether that one `stopped`. A file
 * refused before the player had it is not one. */
export type SourceChange = { unopened: number; stopped: boolean }

export const NO_CHANGE: SourceChange = { unopened: 0, stopped: false }

/** `change`, once the player also left a source that `played` or not. */
export const leaving = (
  { unopened, stopped }: SourceChange,
  played: boolean,
): SourceChange =>
  played ? { unopened: 0, stopped: true } : { unopened: unopened + 1, stopped }

/** What the notice after the switch says of the last source she watched, or
 * of the ones that did not open. */
export const leftSource = ({
  unopened,
  stopped,
}: SourceChange): LeftSource | undefined =>
  stopped ? 'stopped' : unopened > 0 ? 'unopened' : undefined

/** What the loading screen says before its step when the play switched
 * sources on its own; nothing when it did not. */
export function switchedNote({ unopened, stopped }: SourceChange) {
  if (!stopped && unopened <= 0) return undefined
  const others =
    unopened === 1 ? 'outra não abriu' : `outras ${unopened} não abriram`
  const what = stopped
    ? 'a anterior parou de carregar' + (unopened > 0 ? ' e ' + others : '')
    : unopened === 1
      ? 'a anterior não abriu'
      : `${unopened} fontes não abriram`
  return 'Trocamos de fonte: ' + what
}

/** The Casa took out who watches on the site (#3373), and the film ended. */
export const LEFT_HOUSEHOLD: Record<
  'browser' | 'account',
  Pick<Recovery, 'message' | 'actions'>
> = {
  browser: {
    message:
      'Este navegador não está mais na Casa. Entre de novo para continuar.',
    actions: ['signin'],
  },
  account: {
    message: 'Você não está mais nesta Casa. Peça a um Dono dela para voltar.',
    actions: [],
  },
}

/** Where she stopped could not be read: the play waits for her choice, and
 * from the start it saves nothing, so the saved position stays. */
export const POSITION_FAILURE = {
  message:
    'Não deu para carregar onde você parou. O progresso salvo continua guardado.',
  retry: 'Tentar de novo',
  start: 'Começar do início',
  fromStart: 'Começando do início. Esta vez não muda o progresso salvo.',
} as const

/** Where the film held around `at` ends: of the stretches that begin by then,
 * the end of the last one. A jump back leaves others further on, which say
 * nothing of what arrives at the new place (#3726). */
export function heldUntil(held: TimeRanges, at: number) {
  let until = 0
  for (let index = 0; index < held.length; index++)
    if (held.start(index) <= at + 0.5) until = held.end(index)
  return until
}

export const QUIET_MS = 15_000
/** Time to receive episode metadata after attaching a direct file or remux.
 * For the Motor this includes probing and generating the first fragment. */
export const EPISODE_METADATA_MS = 2 * QUIET_MS
/** Extra patience after a seek on the web, such as a 4K MKV read through the proxy (#4155). */
export const JUMP_MS = 25_000
/** The longest wait without the video moving, however much still arrives. */
const STUCK_MS = 40_000

/** Media transitions close the previous interval exactly. Without a transition
 * the transport sample is the only evidence (also on Android, Stops).
 * `limit`: how much of the last half a minute, of whose stops the first began
 * `span` ago. `again`: whether a film that never ceased to stop since `probe`
 * answered is asked about once more. */
export function recentStops(
  probe: () => boolean,
  limit = (_span: number) => 8000,
  again = () => false,
) {
  const recent: { start: number; end: number }[] = []
  let last: number | undefined
  let stopped = false
  let asked = false
  return (
    now: number,
    waiting: boolean,
    reset: boolean,
    transition = false,
  ) => {
    if (reset || (last !== undefined && now - last > 1000)) {
      recent.length = 0
      last = undefined
      asked = false
      stopped = false
      if (reset || waiting) return
    }
    const counts = transition ? stopped : waiting
    stopped = waiting
    if (last === undefined) {
      if (!waiting) last = now
      return
    }
    const start = last
    last = now
    const cutoff = now - 30_000
    while (recent.length && recent[0]!.end <= cutoff) recent.shift()
    if (!recent.length) asked = false
    if (!counts || now <= start) return
    const previous = recent[recent.length - 1]
    if (previous?.end === start) previous.end = now
    else recent.push({ start, end: now })
    if (asked && !again()) return
    const total = recent.reduce(
      (sum, stop) => sum + stop.end - Math.max(stop.start, cutoff),
      0,
    )
    if (total < limit(now - Math.max(recent[0]!.start, cutoff))) return
    asked = probe()
  }
}

/** A source is stalled only while neither playback nor its buffer advances.
 * Bytes of a torrent that `arrived`, by the same clock, buy it time: a part of
 * it shows only once it is whole (#2794, #3726). A seek (`jumped`) gets
 * `JUMP_MS` before counting as stalled (#4155). */
export function stallWatch(stops?: ReturnType<typeof recentStops>) {
  let last = 0
  let position = -1
  let buffered = -1
  let afterJump = false
  return (
    now: number,
    at: number,
    end: number,
    waiting: boolean,
    arrived = 0,
    jumped = false,
    paused = false,
  ) => {
    stops?.(now, waiting, jumped || paused)
    const moved = !waiting || at !== position || end > buffered
    if (jumped || moved) last = now
    if (jumped) afterJump = true
    else if (!waiting || end > buffered) afterJump = false
    position = at
    buffered = end
    const limit = afterJump ? JUMP_MS : QUIET_MS
    if (now - last < STUCK_MS && now - Math.max(last, arrived) < limit)
      return false
    last = now
    afterJump = false
    return true
  }
}

/** Between transport samples a complete wait can start and end (#5570). */
export function watchWaits(
  video: HTMLVideoElement,
  sample: ReturnType<typeof recentStops>,
  cancel: () => void,
) {
  const forget = () => sample(performance.now(), false, true)
  const reset = () => {
    forget()
    cancel()
  }
  const turn = () => {
    if (video.paused || video.seeking || video.ended || video.error)
      return reset()
    // The waits of a hidden page are not counted. What is on its way goes on:
    // dropped at each of them, it would be opened again and again (#6252).
    if (document.hidden) return forget()
    sample(performance.now(), video.readyState < 3, false, true)
  }
  const transitions = ['waiting', 'playing', 'canplay']
  const resets = ['pause', 'seeking', 'emptied', 'ended']
  for (const name of transitions) video.addEventListener(name, turn)
  for (const name of resets) video.addEventListener(name, reset)
  window.addEventListener('visibilitychange', reset, true)
  return () => {
    for (const name of transitions) video.removeEventListener(name, turn)
    for (const name of resets) video.removeEventListener(name, reset)
    window.removeEventListener('visibilitychange', reset, true)
  }
}

/** Bytes a second from which a torrent still brings the film. */
const ARRIVING = 64 * 1024

/** Looks at `video` twice a second, and says each time it is `stalled`;
 * `speed` gives the bytes a second its torrent gets. Returns how to stop. */
export function watchStalls(
  video: HTMLVideoElement,
  speed: () => Promise<number>,
  stalled: () => void,
  probe: () => boolean,
  cancel: () => void,
) {
  const sample = recentStops(probe)
  const check = stallWatch(sample)
  const unwatch = watchWaits(video, sample, cancel)
  let arrived = 0
  let asking = false
  let pendingJump = false
  const onSeeking = () => {
    pendingJump = true
  }
  video.addEventListener('seeking', onSeeking)
  const ask = async () => {
    if (asking) return
    asking = true
    if ((await speed()) >= ARRIVING) arrived = performance.now()
    asking = false
  }
  const timer = window.setInterval(() => {
    const at = video.currentTime
    const end = heldUntil(video.buffered, at)
    const waiting =
      !video.paused &&
      !video.ended &&
      !video.error &&
      video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA
    if (waiting) void ask()
    const jumped = pendingJump
    pendingJump = false
    const paused =
      video.paused ||
      video.ended ||
      Boolean(video.error) ||
      video.seeking ||
      document.hidden
    if (
      check(
        performance.now(),
        at,
        end,
        waiting && !document.hidden,
        arrived,
        jumped,
        paused,
      )
    ) {
      // The caller cancels the rescue once it acts on the stall (#5946).
      stalled()
    }
  }, 500)
  return () => {
    cancel()
    unwatch()
    video.removeEventListener('seeking', onSeeking)
    window.clearInterval(timer)
  }
}
