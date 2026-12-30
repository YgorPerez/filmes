import {
  RECOVERY_MESSAGES,
  recoveryFallback,
} from '@filmes/finder/playback-recovery'
import type { NoSource } from './sources'

// Why a title does not play on this TV, and what to do about it (#4025).
// Nothing is fixed on the TV itself, so each says where.

/** By the server's word. */
export type Words = Partial<Record<string, string>>
const WORDS: Words = {
  torrent_only:
    'Para assistir neste navegador, a Casa precisa de um serviço de debrid. No celular, abra a Casa, entre em Serviço de debrid e toque em “Pedir a Chave do Finder”.',
  playback_terms:
    'Falta aceitar os Termos de reprodução. No celular, abra um título, toque em Assistir e aceite os termos. Depois, mande de novo.',
  no_conversion:
    'Esta TV não abriu nenhum arquivo deste título, e o serviço de debrid da Casa não converte vídeos. Só o Real-Debrid converte. Tente no celular ou no computador.',
  conversion:
    'Esta TV não abriu nenhum arquivo deste título, e a versão convertida pelo Real-Debrid também não abriu. Tente de novo em alguns minutos, ou no celular ou no computador.',
  unknown:
    'Esta TV não está na Casa de quem mandou o título. Confira a Casa no celular.',
  unauthorized: 'Esta TV saiu da Casa. Conecte de novo pelo código.',
  place:
    'Não deu para carregar onde você parou. O progresso salvo continua guardado. Mande o título de novo.',
}

export const readMessages = () => ({ tv: WORDS, shared: RECOVERY_MESSAGES })
export type Messages = typeof readMessages

/** The document carries plain text, parsed only on the first failure. */
export function pageMessages(
  element: Pick<HTMLElement, 'textContent'>,
): Messages {
  let cached: ReturnType<Messages> | undefined
  return () =>
    (cached ??= JSON.parse(element.textContent!) as ReturnType<Messages>)
}

export function whyNot(
  { error, tried, notAired, conversionMessage }: NoSource,
  read: Messages,
  { episode, words = {} }: { episode: boolean; words?: Words },
): string {
  if (notAired) return notAired.message
  if (error === 'conversion' && conversionMessage) return conversionMessage
  const { tv, shared } = read()
  const said = words[error] ?? tv[error] ?? shared[error]
  if (said) return said
  const message = recoveryFallback(error, { episode, tried })
  return tried > 0 && error === 'no_source'
    ? message.replace(/\.$/, ' nesta TV. Tente no celular ou no computador.')
    : message
}
