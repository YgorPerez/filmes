import type { StremioAnswer } from '#/content/stremio'

/** The Stremio add-on (#698): her ficha and the next-day question. */
export const STREMIO = {
  title: 'Stremio',
  lead: 'Um add-on só seu. No Stremio aparecem os Recomendados pra você, a Sessão de hoje, as suas Prateleiras por Clima, a Aposta e a Minha lista. Quando você abre um filme por ele, o filmes pergunta no dia seguinte se você viu.',
  trakt:
    'Para marcar sozinho o que você termina de ver, ligue o Trakt no Stremio, em Configurações, Trakt, e conecte o mesmo Trakt aqui. O filmes lê o histórico dele e não precisa perguntar.',
  /** On another Pessoa's page (#1101): the Dono reads about her, in the
   * third person, by her name. */
  of: {
    lead: (name: string) =>
      `Um add-on de ${name}. No Stremio de ${name} aparecem os Recomendados, a Sessão de hoje, as Prateleiras por Clima, a Aposta e a Minha lista. Quando ${name} abre um filme por ele, o filmes pergunta no dia seguinte se viu.`,
    trakt: (name: string) =>
      `Para marcar sozinho o que ${name} termina de ver, ligue o Trakt no Stremio de ${name}, em Configurações, Trakt, e conecte o mesmo Trakt aqui. O filmes lê o histórico dele e não precisa perguntar.`,
    ask: (name: string, title: string, when: string) =>
      `${name} viu ${title} ${when}?`,
  },
  connected: (since: string) => `Conectado desde ${since}.`,
  disconnected: 'Ainda não conectado.',
  connect: 'Conectar ao Stremio',
  renew: 'Gerar um link novo',
  renewHint: 'O link antigo para de funcionar.',
  disconnect: 'Desconectar',
  otherOwner: 'Cada Dono conecta o próprio Stremio, em Meu gosto.',
  link: {
    title: 'Seu link do Stremio',
    install: 'Instalar no Stremio',
    copyLabel: 'Endereço do add-on',
    once: 'Este link só aparece agora. Guarde-o ou instale já; se perder, gere um novo.',
    noScript: 'Ative o JavaScript para ver o link.',
  },
  question: {
    title: 'Abriu no Stremio',
    ask: (title: string, when: string) => `Você viu ${title} ${when}?`,
    yesterday: 'ontem',
    on: (day: string) => `em ${day}`,
    rate: 'Dê uma nota',
    rating: 'Nota de 1 a 10',
    submit: 'Salvar',
    notSeen: 'Não vi',
    formLabel: (title: string) => `Se viu ${title}`,
  },
}

/** What the page says after a post (`?stremio=`). */
export const STREMIO_ANSWERS = {
  conectado: 'Stremio conectado. Instale o add-on pelo link abaixo.',
  desconectado: 'Stremio desconectado. O link parou de funcionar.',
  respondido: 'Nota salva. O filme entrou nos Já vistos.',
  'nao-viu': 'Anotado. O filmes não pergunta mais desse filme.',
  'outra-dona': STREMIO.otherOwner,
  'sem-pergunta': 'Essa pergunta já foi respondida.',
  indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
  falha: 'Não deu para salvar. O erro ficou registrado.',
} satisfies Record<StremioAnswer, string>

/** The answers that are good news. */
export const STREMIO_DONE: ReadonlySet<StremioAnswer> = new Set<StremioAnswer>([
  'conectado',
  'desconectado',
  'respondido',
  'nao-viu',
])
