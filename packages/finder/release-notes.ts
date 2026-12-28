// What is new in the Finder, for whoever uses it (#2945): Sobre o Finder
// shows this one list on the site, the phone and the TV. A release that
// changes what a person sees adds an entry at the top, dated the day it goes
// live; one day is one entry.

export type ReleaseNote = {
  /** `YYYY-MM-DD`. */
  date: string
  title: string
  notes: readonly string[]
}

/** The newest first. */
export const RELEASE_NOTES: readonly [ReleaseNote, ...ReleaseNote[]] = [
  {
    date: '2026-12-27',
    title: 'Menos espera na tela',
    notes: [
      'Na TV e no celular, um arquivo que abre sem som dá lugar ao próximo, no mesmo ponto do filme.',
      'Na TV e no celular, se uma fonte tem outra qualidade que a anunciada, o Finder diz isso em vez de dizer que ela não abriu.',
      'Na TV e no celular, o Finder aproveita a próxima imagem disponível para trocar de qualidade e mostra no botão a resolução do vídeo que abriu.',
      'Na TV, o cartão em foco fica no mesmo lugar enquanto você percorre as fileiras do Início.',
      'Na TV e no celular, veja os filmes de quem participou de um título e volte ao ponto em que estava.',
      'Na TV, abra o QR de uma notícia para ler a matéria no celular.',
      'Enquanto o aplicativo ainda procura uma fonte, Assistir em outro idioma e Cancelar continuam na tela, no celular e na TV.',
      'No aplicativo, um torrent que para de carregar tenta de novo antes de o filme trocar de fonte ou desistir.',
      'No aplicativo, com Wi-Fi ou cabo, um filme que abre em 1080p pode passar para um torrent em 4K logo no começo, quando a conexão aguenta.',
      'No aplicativo, uma troca de Qualidade, Voz ou Fonte termina em até cerca de um minuto: abre a sua escolha ou avisa o que continua tocando.',
      'No aplicativo, se você pausa durante uma troca, o filme continua pausado quando o arquivo novo abre.',
      'Quando o filme trava ou abre abaixo do 4K ou do áudio original que você prefere, o Finder guarda um relatório para corrigirmos.',
    ],
  },
  {
    date: '2026-12-26',
    title: 'Trocar de perfil num toque',
    notes: [
      'No celular, seu rosto é a aba Você. Ela abre com os rostos de quem é da Casa e Editar perfil. No computador, seu rosto fica no alto da página.',
      'Na TV, seu rosto é o primeiro item do menu e abre a mesma lista.',
      'Toque em outro rosto e o Início dessa pessoa abre. Se ela tem PIN, você digita ali mesmo.',
      'Para ver com mais gente, escolha Assistir em grupo na mesma lista.',
      'No celular que ainda não está numa Casa, sua conta leva a criar uma ou a entrar em uma.',
      'No aplicativo do celular, Amigos, Diário, Listas e Estatísticas agora são de quem está assistindo, em qualquer perfil.',
      'Editar perfil e Reprodução também abrem no perfil em que você está. O PIN só muda com a conta de quem é dono dele.',
      'No celular com a sua Conta, o aplicativo reabre na última pessoa que usou. Se ela tem PIN, ele pergunta quem vai assistir.',
      'No aplicativo, pular para outro ponto do filme não troca mais de fonte enquanto a que toca ainda recebe o vídeo.',
      'No Wi-Fi, cerca de 2 minutos de filme ficam carregados à frente, no aplicativo e no site. Nos dados móveis, nada muda.',
      'No aplicativo, a imagem de um filme pesado volta mais rápido depois de um pulo. Nos dados móveis, ele não lê mais o arquivo inteiro para preparar legendas.',
      'As miniaturas da barra chegam antes, sem travar o filme, e continuam lá quando a fonte muda.',
      'O aviso de troca de fonte diz se a anterior parou de carregar, e não conta mais as que nem chegaram a abrir.',
      'Ao arrastar a barra do player, o filme só pula quando você solta. Uma marca mostra onde você estava, e o tempo diz quanto você avança ou volta.',
      'Se você solta a barra perto dessa marca, o filme fica onde estava. Um toque na barra sempre vai para lá.',
      'Em Detalhes, o filme vem primeiro: sinopse, notas, direção e elenco. O que está tocando fica num cartão curto, e o resto abre em Dados técnicos.',
      'Com um filme na TV, o controle abre com os botões do player, no celular e no computador. “Controle completo” traz as setas.',
      'Pelo controle, você muda Voz, Legenda, Qualidade e episódio e pula a abertura, sem abrir painel sobre o filme na TV.',
      '“Ver na TV”, nas Opções do player, leva o filme para a TV do ponto em que você está. “Ver aqui”, nas Opções do controle, traz de volta.',
      'No controle do celular, a barra vibra de leve quando você volta ao ponto em que o filme estava.',
      'Enquanto a TV abre um título, o controle mostra “Carregando” em vez das setas.',
      '“Usar um código” agora conecta o celular à sua Conta e à sua Casa na mesma confirmação.',
      'Quando a TV demora para achar uma fonte, o controle no celular mostra os mesmos botões dela: Assistir em outro idioma e Cancelar.',
      'Cada episódio guarda o ponto em que você parou.',
      'Qualidade, Voz e Fonte respondem na hora: o botão mostra a escolha, e o filme continua até o arquivo novo ficar pronto.',
      'Se a escolha não abre, o filme não para, e um aviso diz o que continua tocando.',
      'No aplicativo, um arquivo que o aparelho não consegue mostrar não fica mais em tela preta com som: o próximo toca no lugar.',
      'Voltar à página de um filme não o começa mais sozinho.',
      'Os compositores têm página.',
      'Em “O que assistir?”, o nome da Casa aparece inteiro no celular, e os títulos que você escolhe aparecem pelo nome, com pôster.',
    ],
  },
  {
    date: '2026-12-24',
    title: 'Filtros por toque e telas novas',
    notes: [
      'Nos Filtros, toque uma vez para incluir, duas para excluir e três para limpar. Os rápidos do Explorar também estão lá.',
      'Filmes, Séries e Anime combinam entre si, e Ano é um filtro só.',
      'A página de um ator ou diretor mostra os filmes numa grade de pôsteres, e as séries têm as fotos do elenco.',
      'O Diário mostra sua Nota no pôster e o dia embaixo.',
      'No celular, a tela cheia do site deita o vídeo, e os botões ficam no meio da imagem.',
      'Voz lista só os idiomas que podem tocar, com nomes simples.',
      'Enquanto o filme carrega, a tela é calma. O jogo de espera só começa quando você toca ou aperta OK.',
      'Uma página lenta mostra o esqueleto dela e, se não chegar, diz o que houve.',
      '“O que assistir?” é o novo nome de Pedir filme: cabe numa tela só, e Parecido com mostra pôsteres.',
      '“Quem vai assistir?” é um toque: o rosto entra direto, e Assistir em grupo escolhe vários.',
      'Na votação, arraste o cartaz para votar, no celular também, com um treino e um desfazer.',
      'As Estatísticas têm gráficos e pôsteres que você toca, com Tudo, Filmes, Séries e Anime.',
      'A Retrospectiva conta o ano inteiro, com os mesmos tipos e outros anos à mão.',
      'A Casa tem um link e um QR para entrar sem digitar nada. Fica nos Ajustes técnicos dela.',
      'Um link seu faz um amigo e você se seguirem com um toque, em Amigos.',
      'No aplicativo do celular, entrar com a sua Conta abre o Google e volta sozinho.',
      'Na TV, o menu e o destaque acompanham o controle, e Voltar devolve ao mesmo título.',
      'O filme começa na primeira fonte boa no seu idioma, sem esperar as outras. As que chegam depois entram na lista.',
      'No aplicativo, um torrent parado não segura mais os outros: o filme começa antes e trava menos.',
      'No aplicativo, com Wi-Fi ou cabo, a imagem pode melhorar sozinha no começo do filme.',
      'Nos dados móveis, o aplicativo não baixa nada do vídeo antes de você tocar em Assistir.',
      'Nos Filtros, Tags mostra todas as tags em grupos, e País e idioma lista tudo por letra, sem repetir variantes.',
      'As buscas mostram que estão procurando desde a primeira letra.',
      'Personalizar a legenda mostra o resultado na hora, no site, no celular e na TV.',
      'Dragon Ball, Dragon Ball Z e Sailor Moon aparecem uma vez só, com pôster e fotos dos episódios.',
      'Os episódios que não batiam com a foto perderam a foto errada ou ganharam a certa.',
      'Uma TV tirada da Casa sai dela na hora.',
      'Na TV, o Início abre num pôster e só tem títulos: OK abre a página, e em Continuar assistindo já toca.',
      'Na TV, segure OK num pôster para dar nota, marcar Já vi, guardar na Minha lista ou parar o trailer.',
      'Na TV, as Prateleiras se renovam sozinhas, sem botão, e nada muda de lugar enquanto você escolhe.',
      'Na TV, o menu tem Início, Explorar, Sessões, Buscar e Você. Conectar celular e Relatar problema ficam em Você.',
      'Na TV, o que espera uma resposta sua fica no alto de Você, e um “!” no menu avisa.',
    ],
  },
  {
    date: '2026-12-23',
    title: 'O Finder redesenhado',
    notes: [
      'A página de um filme ou série abre com o que você mais usa: Assistir, Minha lista, Já vi e a nota. O resto fica em abas.',
      'Cada episódio é um card com imagem e toca ali mesmo, no site. No ⋯ dele, marque até onde você viu ou baixe.',
      'Parecidos, a última aba, mostra filmes e séries como o que está aberto.',
      'Pedir filme cabe numa tela: quem vai ver, o clima e o tempo. Editar o pedido usa a mesma.',
      'No Cartaz, cada filme é uma linha com um motivo. Abra a linha para ver o resto.',
      'O Diário mostra o que você viu em pôsteres, e as Listas têm capas.',
      'Seu rosto em Você abre o seu Perfil, com seus Favoritos no alto, e Meu gosto ficou numa página só.',
      'Em Amigos, os filmes que alguém viu na mesma semana vêm juntos, e dá para curtir ali mesmo.',
      'A Casa abre em quem está nela, nos serviços e nos filmes. Avatar e PIN ficam em Meu perfil, em Ajustes.',
      'No computador e na TV, o destaque do Início toca o trailer, e dá para parar quando quiser.',
      'No Explorar, Dar notas vem primeiro. No ⋯ de um card, dê nota, marque Já vi ou guarde na Minha lista.',
      'Relatar problema conta o que deu errado, no site, no celular e na TV.',
      'O celular vira o controle da TV: leia o QR de Conectar celular, em Você, e use setas, volume e teclado.',
      'Com o Finder fechado na TV, o mesmo controle comanda a TV toda, no mesmo Wi-Fi: toque em Controlar a TV toda.',
      'Assistir na TV, na página de um filme ou episódio, manda o título do celular para a TV.',
      'No computador, Controlar TV fica na página da Casa, em Ajustes técnicos, Aparelhos.',
    ],
  },
  {
    date: '2026-12-22',
    title: 'O mesmo Finder em toda tela',
    notes: [
      'O site, o celular e a TV têm as mesmas páginas, os mesmos cards e os mesmos filtros.',
      'Explorar abre em Todos, tem Anime e reúne os Lançamentos.',
      'Voz e Legenda têm um botão cada no player.',
    ],
  },
  {
    date: '2026-12-21',
    title: 'Áudio e legenda no seu idioma',
    notes: [
      'O Finder procura o áudio no idioma que você escolheu.',
      'A legenda acerta o tempo pela fala.',
      'Os Termos de uso e a Política de privacidade estão no ar.',
    ],
  },
  {
    date: '2026-12-20',
    title: 'Melhor com internet ruim',
    notes: [
      'As páginas que você abriu ficam guardadas para ver sem conexão.',
      'O que você muda sem conexão fica guardado até você enviar ou descartar.',
      'O voto na Sessão tem quatro gestos, com um treino antes.',
    ],
  },
  {
    date: '2026-12-19',
    title: 'Mais do site no celular e na TV',
    notes: ['Sessões, Amigos e Listas abrem no aplicativo.'],
  },
  {
    date: '2026-12-16',
    title: 'Assistir no Finder',
    notes: ['Filmes e séries tocam no celular, na TV e no navegador.'],
  },
]

/** The site's version: how many releases it has had. The app's is its APK's. */
export const SITE_VERSION = RELEASE_NOTES.length
