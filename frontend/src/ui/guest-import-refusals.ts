import {
  type GuestImportRefusal,
  type JoinCodeRefusal,
} from '#/content/session-link-address'

/** "3 notas e 2 filmes vistos", or null when nothing came in. */
function broughtParts(ratings: number, seen: number): string | null {
  const parts = [
    ...(ratings > 0 ? [ratings === 1 ? '1 nota' : `${ratings} notas`] : []),
    ...(seen > 0
      ? [seen === 1 ? '1 filme visto' : `${seen} filmes vistos`]
      : []),
  ]
  return parts.length === 0 ? null : parts.join(' e ')
}

export const GUEST_IMPORT = {
  title: 'Traga o seu gosto',
  invite: 'Trazer meu Letterboxd ou Trakt',
  lead: 'Com o que você já viu e deu nota, o filmes acerta mais pra você hoje e nas próximas. Entra direto, sem esperar ninguém aprovar.',
  inviteLead:
    'Tem Letterboxd ou Trakt? Traga o que você já viu e o filmes refaz a lista com o seu gosto.',
  /** On Como foi, once she gave her Nota (#1295, #1356). */
  afterRatingLead:
    'Tem Letterboxd ou Trakt? Traga o que você já viu e o filmes acerta mais pra você nas próximas noites.',
  /** On Meu gosto, right after she claimed her Pessoa (#1295). */
  claimedLead:
    'A conta agora é sua. Tem Letterboxd ou Trakt? Traga o que você já viu e o filmes acerta mais pra você.',
  /** Trakt and the ZIP, folded under the Letterboxd profile (#1295). */
  otherWays: 'Usa Trakt ou tem o arquivo?',
  letterboxd: {
    title: 'Letterboxd',
    user: 'Seu usuário no Letterboxd',
    hint: 'traz o seu diário mais recente',
    send: 'Trazer do Letterboxd',
  },
  trakt: {
    title: 'Trakt',
    user: 'Seu usuário no Trakt',
    hint: 'o perfil precisa ser público',
    send: 'Trazer do Trakt',
  },
  file: {
    title: 'O arquivo exportado',
    label: 'O .zip que o Letterboxd ou o Trakt te mandou',
    send: 'Enviar arquivo',
    wrongType: 'Esse arquivo não é um .zip.',
    copy: {
      pick: 'Escolher o .zip',
      none: 'Nenhum arquivo escolhido',
      change: 'Trocar arquivo',
    },
  },
  sending: 'Trazendo…',
  done: (ratings: number, seen: number) => {
    const brought = broughtParts(ratings, seen)
    return brought === null
      ? 'Pronto, mas nada de novo entrou.'
      : `Pronto: entraram ${brought}. A lista da noite foi refeita com o seu gosto.`
  },
  repeated: 'Esse arquivo já tinha entrado: nada mudou.',
  /** Back on her films after the Sagas picker (#1490). */
  sagaDone: (films: number) =>
    `Pronto: ${films === 1 ? '1 filme da saga entrou' : `${films} filmes da saga entraram`} como visto. A lista da noite foi refeita com o seu gosto.`,
  /** On Como foi's Trazer gosto, after the night (#1356): no list to redo. */
  afterNight: {
    done: (ratings: number, seen: number) => {
      const brought = broughtParts(ratings, seen)
      return brought === null
        ? 'Pronto, mas nada de novo entrou.'
        : `Pronto: entraram ${brought}. O filmes acerta mais pra você nas próximas noites.`
    },
    back: 'Voltar à sua nota',
  },
  /** Right after "Não estou na lista" (#1490): before anything else. */
  startLead:
    'Antes de votar, traga o que você já viu: com isso, o filmes acerta mais pra você hoje. Entra direto, sem esperar ninguém aprovar.',
  /** The step's way out: the Escolha de grupo, the par a par, her films. */
  skip: 'Pular',
  /** Every other source of the Importar, folded under Letterboxd and
   * Trakt (#1490). */
  more: {
    title: 'IMDb, Netflix, TV Time, Simkl ou uma planilha',
    file: {
      title: 'O arquivo de outro site',
      send: 'Enviar arquivo do site',
    },
    refusals: {
      arquivo: 'Escolha o arquivo que o site te mandou.',
      origem:
        'Esse arquivo não é de nenhum desses sites: mande como o site te deu, sem abrir.',
      grande: 'Esse arquivo é grande demais.',
      pedido: 'Escolha as colunas e veja a prévia de novo.',
    },
  },
  notGuest:
    'Só quem entrou pelo link nesta noite traz o próprio gosto por aqui.',
  back: 'Voltar aos filmes',
  refusals: {
    arquivo: 'Escolha o .zip que o Letterboxd ou o Trakt te mandou.',
    grande: 'Esse arquivo é grande demais.',
    origem: 'Esse arquivo não é do Letterboxd nem do Trakt.',
    usuario: 'Não achamos esse usuário no Letterboxd.',
    'trakt-usuario': 'Não achamos esse usuário no Trakt.',
    'trakt-privado':
      'Esse perfil do Trakt é privado: deixe-o público ou mande o arquivo.',
    fonte:
      'O Letterboxd ou o Trakt não respondeu. Tente de novo daqui a pouco.',
    'trakt-off': 'O Trakt não está ligado aqui. Mande o arquivo.',
    pedido: 'Não deu para entender o pedido. Tente de novo.',
    falha: 'Não deu para trazer o seu gosto.',
    indisponivel: 'Não deu para trazer agora. Tente de novo daqui a pouco.',
  } satisfies Record<GuestImportRefusal, string>,
} as const

/** "Tenho um código" on `/participar` (#646). */
export const JOIN_CODE = {
  title: 'Tenho um código',
  lead: 'Digite as 6 letras e números que quem abriu a Sessão vê no Cartaz, junto do QR. Maiúscula ou minúscula, tanto faz.',
  label: 'Código da Sessão',
  /** The code's alphabet leaves out the look-alikes (#646, #1357). */
  hint: 'Só letras e números, sem I, L, O, 0 ou 1.',
  enter: 'Entrar',
  entering: 'Entrando…',
  refusals: {
    contada: 'Esta Sessão já foi contada: o código não vale mais.',
    inexistente: 'Esse código não existe. Confira as letras no Cartaz.',
    espera: 'Muitas tentativas. Espere um minuto e tente de novo.',
  } satisfies Record<JoinCodeRefusal, string>,
} as const

/** The fold's refusals in its own words, by the form that posted. */
export const MORE_REFUSALS: Partial<Record<GuestImportRefusal, string>> =
  GUEST_IMPORT.more.refusals

/** Whether a refusal of the fold's forms is told under them, not over the
 * page. */
export const moreRefusal = (refusal: GuestImportRefusal | undefined) =>
  refusal !== undefined && MORE_REFUSALS[refusal] !== undefined
