// The words of "Instalar o app" (#1302, map #1209): the invite on Início,
// the row in Você and the sheet with the steps of each phone.

export const INSTALL_APP = {
  action: 'Instalar o app',
  /** The row in Você, under "Conta e aparelhos". */
  rowHint: 'O filmes na tela de início',
  invite: {
    title: 'O filmes na tela de início',
    lead: 'Instalado, ele abre como um app, com um toque, sem a barra do navegador.',
    later: 'Agora não',
  },
  sheet: {
    title: 'Instalar o app',
    ios: 'No Safari do iPhone ou do iPad, são três toques.',
    androidMenu: 'O navegador guarda o instalar no menu dele.',
    inApp:
      'Dentro do Instagram, do WhatsApp ou do Facebook o celular não instala apps. Abra esta página no navegador e instale de lá.',
  },
  /** Each step: what to tap, and where it is. */
  steps: {
    share: {
      title: 'Toque em Compartilhar',
      detail: 'O quadrado com a seta para cima, na barra do Safari.',
      picture: 'Compartilhar',
    },
    addToHome: {
      title: 'Escolha Adicionar à Tela de Início',
      detail: 'Se não estiver na lista, role para baixo.',
      picture: 'Adicionar à Tela de Início',
    },
    confirmIos: {
      title: 'Toque em Adicionar',
      detail: 'O filmes aparece entre os seus apps.',
      picture: 'Adicionar',
    },
    androidMenu: {
      title: 'Abra o menu do navegador',
      detail: 'Os três pontos no canto de cima da tela.',
      picture: 'Menu',
    },
    androidInstall: {
      title: 'Escolha Instalar app',
      detail: 'Em alguns navegadores, Adicionar à tela inicial.',
      picture: 'Instalar app',
    },
    confirmAndroid: {
      title: 'Confirme em Instalar',
      detail: 'O filmes aparece entre os seus apps.',
      picture: 'Instalar',
    },
    inAppMenu: {
      title: 'Abra o menu do app',
      detail: 'Os três pontos, no canto de cima ou de baixo da tela.',
      picture: 'Menu',
    },
    inAppOpen: {
      title: 'Escolha Abrir no navegador',
      detail: 'Ou Abrir no Safari. Lá, toque de novo em Instalar o app.',
      picture: 'Abrir no navegador',
    },
  },
  openInBrowser: 'Abrir no navegador',
  copyLink: 'Copiar o link',
  copied: 'Link copiado. Cole no Safari e instale de lá.',
} as const
