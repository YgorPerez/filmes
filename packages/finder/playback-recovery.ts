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
 * - `provider`: the provider or the addons did not answer: not asked again on
 *   their own.
 * - `account`: the provider refused the Casa's account or key.
 * - `rules`: the title is past a child's classification.
 * - `unknown`: anything else. */
export type RecoveryKind =
  | 'file'
  | 'none'
  | 'preparing'
  | 'provider'
  | 'account'
  | 'rules'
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
  provider_denied: 'account',
  invalid_key: 'account',
  age_rating: 'rules',
}

/** The kind of a resolver error code, as the server answers it. */
export function recoveryKind(error: string | undefined): RecoveryKind {
  return (error !== undefined && KINDS[error]) || 'unknown'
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
}

const noun = (episode?: boolean) => (episode ? 'episódio' : 'filme')
const sources = (n: number) => (n === 1 ? '1 fonte' : `${n} fontes`)

/** What the screen says when the resolver answered `error` (undefined when
 * the request itself failed), and what it offers. */
export function resolverRecovery(
  error: string | undefined,
  { episode, from = 0, tried = 0, others = false }: Context = {},
): Recovery {
  const kind = recoveryKind(error)
  const pick: RecoveryAction[] = others ? ['sources', 'retry'] : ['retry']
  switch (kind) {
    case 'none':
      return tried > 0
        ? {
            kind: 'file',
            message: `Tentamos ${sources(tried)} deste ${noun(episode)} e nenhuma abriu.`,
            actions: pick,
          }
        : {
            kind,
            message: from
              ? 'Não há outra fonte que combine com o áudio, a qualidade e a reprodução do perfil.'
              : `Nenhuma fonte deste ${noun(episode)} combina com o áudio, a qualidade e a reprodução do perfil.`,
            actions: others ? ['sources'] : ['settings', 'retry'],
          }
    case 'preparing':
      return {
        kind,
        message:
          'O Real-Debrid está preparando o arquivo. Tente novamente em instantes.',
        actions: pick,
      }
    case 'provider':
      return {
        kind,
        message:
          (error === 'addon_unavailable'
            ? 'As fontes de torrent não responderam.'
            : 'O Real-Debrid não respondeu.') +
          ' Não tentamos de novo sozinhos: tente daqui a alguns minutos.',
        actions: ['retry'],
      }
    case 'account':
      return {
        kind,
        message:
          error === 'invalid_key'
            ? 'A chave do Real-Debrid foi recusada. Atualize a chave na Casa.'
            : 'O Real-Debrid recusou o acesso da conta ou da rede. Confira a conta na Casa.',
        actions: ['casa'],
      }
    case 'rules':
      return {
        kind,
        message: 'Este título passa da classificação do perfil infantil.',
        actions: [],
      }
    default:
      return {
        kind,
        message: `Não foi possível buscar a fonte deste ${noun(episode)}.`,
        actions: ['retry'],
      }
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
