// What a play does when it fails, on the web and on Android (#2092, map
// #2090): a file that will not open gives way to the next compatible source,
// up to AUTOMATIC_SOURCES, saying what switched; a provider that is down or an
// account it refuses is not asked again on its own; a saved position that
// could not be read offers "Tentar de novo" or "Começar do início", and never
// overwrites what was saved. The Android player follows the same table, held
// equal by playback-recovery-golden.json (PlaybackRecoveryTest.kt).

/** Sources one play tries on its own, the first included, before it asks. */
export const AUTOMATIC_SOURCES = 3

/** Why the play stopped:
 * - `file`: the sources tried did not open; the next one may.
 * - `none`: no source within her language, quality and playback settings.
 * - `preparing`: the provider is still preparing the file.
 * - `provider`: the provider or the addons did not answer, or the addons
 *   asked for a pause: not asked again on their own.
 * - `account`: the provider refused the Casa's account or key.
 * - `rules`: the title is past a child's classification.
 * - `session`: this device or browser is no longer signed in.
 * - `profile`: the profile is locked.
 * - `server`: the Finder is busy, down, or behind a gateway page.
 * - `network`: the request did not reach the Finder, or timed out.
 * - `request`: the Finder refused the request as invalid.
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
  | 'server'
  | 'network'
  | 'request'
  | 'unknown'

/** What the screen offers, in order. The hosts carry each out; none changes
 * a preference or the playback method without her tap:
 * - `sources`: Opções › Fonte, the other sources of the title.
 * - `settings`: Você › Reprodução, to review the profile.
 * - `retry`: the same request again, by her hand.
 * - `casa`: the Casa's page, where its account and key are. */
export type RecoveryAction = 'sources' | 'settings' | 'retry' | 'casa'

export type Recovery = {
  kind: RecoveryKind
  message: string
  actions: RecoveryAction[]
  /** The technical line under the message: the code and the HTTP status
   * (#2147), so a screenshot tells the cause. */
  details: string
}

export const RECOVERY_LABELS: Record<RecoveryAction, string> = {
  sources: 'Escolher outra fonte',
  settings: 'Você › Reprodução',
  retry: 'Tentar novamente',
  casa: 'Abrir a Casa',
}

const KINDS: Record<string, RecoveryKind> = {
  no_source: 'none',
  preparing: 'preparing',
  provider_unavailable: 'provider',
  addon_unavailable: 'provider',
  addon_throttled: 'provider',
  provider_denied: 'account',
  invalid_key: 'account',
  age_rating: 'rules',
  unauthorized: 'session',
  locked: 'profile',
  busy: 'server',
  unavailable: 'server',
  gateway_error: 'server',
  network_timeout: 'network',
  network_offline: 'network',
  network_error: 'network',
  invalid_request: 'request',
}

/** The kind of a resolver error code, as the server answers it, or of a
 * transport failure the host named (`network_*`, `gateway_error`,
 * `http_error`). */
export function recoveryKind(error: string | undefined): RecoveryKind {
  return (error !== undefined && KINDS[error]) || 'unknown'
}

/** The code of an answer that carried no error of its own: a gateway's page
 * for a 5xx, anything else for the rest. */
export const httpFailure = (status: number) =>
  status >= 500 ? 'gateway_error' : 'http_error'

/** One cause, one sentence and its next step (#2147). */
const FIXED: Record<string, [string, RecoveryAction[]]> = {
  provider_unavailable: [
    'O Real-Debrid não respondeu. Não tentamos de novo sozinhos: tente daqui a alguns minutos.',
    ['retry'],
  ],
  addon_unavailable: [
    'As fontes de torrent não responderam. Não tentamos de novo sozinhos: tente daqui a alguns minutos.',
    ['retry'],
  ],
  addon_throttled: [
    'As fontes de torrent pediram uma pausa por excesso de pedidos. Tente de novo em um minuto.',
    ['retry'],
  ],
  provider_denied: [
    'O Real-Debrid recusou o acesso da conta ou da rede. Confira a conta na Casa.',
    ['casa'],
  ],
  invalid_key: [
    'A chave do Real-Debrid foi recusada. Atualize a chave na Casa.',
    ['casa'],
  ],
  age_rating: ['Este título passa da classificação do perfil infantil.', []],
  unauthorized: [
    'Este aparelho saiu da sua conta. Entre de novo para assistir.',
    [],
  ],
  locked: [
    'Este perfil está bloqueado. Desbloqueie o perfil e tente novamente.',
    ['retry'],
  ],
  busy: [
    'Muitos pedidos em pouco tempo. Espere alguns segundos e tente novamente.',
    ['retry'],
  ],
  unavailable: [
    'O Finder não conseguiu liberar a reprodução agora. Tente de novo em alguns minutos.',
    ['retry'],
  ],
  gateway_error: [
    'O servidor do Finder está fora do ar. Tente de novo em alguns minutos.',
    ['retry'],
  ],
  invalid_request: [
    'O Finder recusou o pedido. Atualize o app ou a página e tente novamente.',
    ['retry'],
  ],
  network_timeout: [
    'O Finder demorou demais para responder. Confira a conexão e tente novamente.',
    ['retry'],
  ],
  network_offline: [
    'Sem conexão com a internet. Confira o Wi-Fi ou os dados móveis e tente novamente.',
    ['retry'],
  ],
  network_error: ['A conexão com o Finder caiu. Tente novamente.', ['retry']],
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
  /** The HTTP status of the answer, when one came. */
  status?: number
}

const noun = (episode?: boolean) => (episode ? 'episódio' : 'filme')
const sources = (n: number) => (n === 1 ? '1 fonte' : `${n} fontes`)

/** The "Detalhes" line: the code and the HTTP status, as the log has them. */
export const failureDetails = (error: string | undefined, status?: number) =>
  `Detalhes: ${error ?? 'unknown'}${status ? ` · HTTP ${status}` : ''}`

/** What the screen says when the resolver answered `error` (undefined when
 * nothing named the cause), and what it offers. */
export function resolverRecovery(
  error: string | undefined,
  { episode, from = 0, tried = 0, others = false, status }: Context = {},
): Recovery {
  const details = failureDetails(error, status)
  const kind = recoveryKind(error)
  const pick: RecoveryAction[] = others ? ['sources', 'retry'] : ['retry']
  const fixed = error === undefined ? undefined : FIXED[error]
  if (fixed) return { kind, message: fixed[0], actions: fixed[1], details }
  if (kind === 'preparing')
    return {
      kind,
      message:
        'O Real-Debrid está preparando o arquivo. Tente novamente em instantes.',
      actions: pick,
      details,
    }
  if (kind !== 'none')
    return {
      kind,
      message: `Não foi possível buscar a fonte deste ${noun(episode)}.`,
      actions: ['retry'],
      details,
    }
  if (tried > 0)
    return {
      kind: 'file',
      message: `Tentamos ${sources(tried)} deste ${noun(episode)} e nenhuma abriu.`,
      actions: pick,
      details,
    }
  return {
    kind,
    message: from
      ? 'Não há outra fonte que combine com o áudio, a qualidade e a reprodução do perfil.'
      : `Nenhuma fonte deste ${noun(episode)} combina com o áudio, a qualidade e a reprodução do perfil.`,
    actions: others ? ['sources'] : ['settings', 'retry'],
    details,
  }
}

/** A file that did not open, as the player read it: the next compatible
 * source is tried on its own while this play has tried fewer than
 * AUTOMATIC_SOURCES. */
export const tryNextSource = (tried: number) => tried < AUTOMATIC_SOURCES

/** What the loading screen says before its step when the play switched
 * sources on its own; nothing when it did not. */
export function switchedNote(skipped: number) {
  if (skipped <= 0) return undefined
  return skipped === 1
    ? 'Trocamos de fonte: a anterior não abriu'
    : `Trocamos de fonte: ${skipped} fontes não abriram`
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
