import { resolverRecovery } from '@filmes/finder/playback-recovery'
import type { NoSource } from './sources'

// Why a title does not play on this TV, and what to do about it (#4025).
// Nothing is fixed on the TV itself, so each says where.

const WORDS: Record<string, string> = {
  torrent_only:
    'Para assistir neste navegador, a Casa precisa de um serviço de debrid. No celular, abra a Casa, entre em Serviço de debrid e toque em “Pedir a Chave do Finder”.',
  playback_terms:
    'Falta aceitar os Termos de reprodução. No celular, abra um título, toque em Assistir e aceite os termos. Depois, mande de novo.',
  playback_off:
    'A reprodução não está liberada nesta Casa. Peça a quem cuida do Finder para liberar.',
  unknown:
    'Esta TV não está na Casa de quem mandou o título. Confira a Casa no celular.',
  unauthorized: 'Esta TV saiu da Casa. Conecte de novo pelo código.',
  place:
    'Não deu para carregar onde você parou. O progresso salvo continua guardado. Mande o título de novo.',
}

export function whyNot(
  { error, tried }: NoSource,
  { episode }: { episode: boolean },
): string {
  if (WORDS[error]) return WORDS[error]
  const { message } = resolverRecovery(error, { episode, tried })
  return tried > 0 && error === 'no_source'
    ? message.replace(/\.$/, ' nesta TV. Tente no celular ou no computador.')
    : message
}
