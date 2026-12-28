export const APP_PAGE =
  /^\/(?:$|(?:explorar|filme|serie|nome|u|listas|sessoes|casas|lancamentos|amigos|voce|para-ver|entrar|meu-gosto|buscar|pessoas|estatisticas|dica|creditos|na-tv|transmitir|privacidade|exemplo|participar|perfis|voltar)(?:\/|$))/u

/** With no connection, on a page of the app and on the one the service
 * worker keeps. */
export const OFFLINE = {
  title: 'Sem conexão',
  lead: 'A página abre sozinha quando a conexão voltar.',
} as const
