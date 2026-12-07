import type { StremioAnswer } from '#/content/stremio'

/** The Stremio add-on (#698): her ficha and the next-day question. */
export const STREMIO = {
  title: 'Stremio',
  lead: 'Um add-on só seu: no Stremio aparecem os Recomendados pra você, a Sessão de hoje, as suas Prateleiras por Clima, a Aposta e a Minha lista. Quando você abre um filme por ele, no dia seguinte o filmes pergunta se você viu.',
  trakt:
    'Para marcar sozinho tudo o que você termina de ver, ligue também o Trakt no Stremio (Configurações → Trakt) e conecte o mesmo Trakt aqui no filmes: o filmes lê o histórico dele, e aí nem precisa perguntar.',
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
    submit: 'Gravar nota',
    notSeen: 'Não vi',
    formLabel: (title: string) => `Se viu ${title}`,
  },
}

/** What the page says after a post (`?stremio=`). */
export const STREMIO_ANSWERS = {
  conectado: 'Stremio conectado. Instale o add-on pelo link abaixo.',
  desconectado: 'Stremio desconectado: o link parou de funcionar.',
  respondido: 'Nota gravada, com o filme entre os Já vistos.',
  'nao-viu': 'Certo, não perguntamos mais desse filme.',
  'outra-dona': STREMIO.otherOwner,
  'sem-pergunta': 'Essa pergunta já foi respondida.',
  indisponivel: 'Não deu agora. Tente de novo daqui a pouco.',
  falha: 'Algo deu errado do nosso lado.',
} satisfies Record<StremioAnswer, string>

/** The answers that are good news. */
export const STREMIO_DONE: ReadonlySet<StremioAnswer> = new Set<StremioAnswer>([
  'conectado',
  'desconectado',
  'respondido',
  'nao-viu',
])
