import { ACCOUNT_PAGE, MY_DATA_PAGE } from '#/content/paths'
import { PRIVACY_POLICY, TERMS_PATH } from '#/content/terms'
import { AppLink } from './ds/button'
import type { ScreenBack } from './ds/screen-back'
import {
  LEGAL_LINK as LINK,
  LegalList as List,
  LegalPage,
  type LegalSections,
  PrivacyMail as Mail,
} from './legal-page'

// `/privacidade` (#2532): the privacy policy, open to anyone, in the Festival dos Macacos' shape (a numbered
// version and the day it took effect, `festival-macacos/packages/termos`) and the Termos de uso's layout. Every fact
// here is the code's: the log rotation (`frontend/nginx/logrotate-filmes`), the night's backups
// (`docs/agents/operations.md`), users.sqlite's tables (`DataStore.ts`, `server-env.ts`), the cookies (`owners.ts`,
// `households.ts`), the push subscription (`push.ts`), the sign-up IP sweep (`owners.ts`, in auth.sqlite, which no
// backup copies), the torrent's peers and STUN (`packages/finder/browser-torrent.ts`, the app's and the Motor do
// filmes), the videos' stills (`film-videos.tsx`, #4520), the trailer's frame (`trailer-player.tsx`, and the home's `ds/hero-trailer.tsx` and the TV's `TrailerView.kt`,
// #2971), the photos of the Notícias (`title-news.tsx`, #4537), the Relatórios de falha (`packages/engine/src/failures/`, spec #2923, whose site, app and button the text
// covers whole) and the pages' speed (`page-speed.ts`, `packages/engine/src/speed/`, #3484), and who opens a profile
// (`profile-session.ts`, `shared-browsers.ts`, `finder-personal.ts`, `pin-limit.ts`, ADR 0021, #3681). A change to what is kept, for how long or with whom is a new version: bump `PRIVACY_POLICY`.

function Controller() {
  return (
    <>
      <p>
        O controlador, quem decide o que é feito com os dados, é a Escala as
        Dores, CNPJ 60.431.991/0001-99, microempresa de São Paulo/SP. Nesta
        Política, &quot;nós&quot; é essa empresa, e &quot;você&quot; é quem usa
        o Finder. O Finder é um projeto pessoal, gratuito e sem anúncios. Junto
        com esta Política valem os{' '}
        <AppLink href={TERMS_PATH} className={LINK}>
          Termos de uso
        </AppLink>
        .
      </p>
      <p>
        Para qualquer assunto de dados pessoais, escreva para <Mail />. É o
        nosso canal com o titular dos dados (LGPD, arts. 18 e 41).
      </p>
    </>
  )
}

function DataWeKeep() {
  return (
    <>
      <p>
        <strong>Da sua conta Google.</strong> Você entra só com o Google, e só
        com um e-mail que o Google confirmou. Guardamos o e-mail, o
        identificador da conta Google e o nome. A sua senha do Google nunca
        passa por nós.
      </p>
      <p>
        <strong>O seu gosto.</strong> As notas que você dá, os filmes e
        episódios que você viu e quando, a lista para ver, os Vetos, o que você
        declara gostar ou não, as Listas e as Sessões de que você participa.
        Quando você importa de outro serviço (Letterboxd, Trakt, IMDb, Netflix,
        TV Time, Simkl ou uma planilha), guardamos o arquivo enviado como ele
        chegou, para refazer a importação, e o que ele trouxe. Do AniList, do
        MyAnimeList e do Kitsu, guardamos só os códigos dos animes e o que você
        marcou (episódios, notas, datas, estado e reprises). O arquivo, os
        comentários, os mangás e os títulos identificados como adultos são
        descartados. Favoritos, atividades e mensagens do AniList ficam de fora.
        Se você conectar a sua conta do Simkl, guardamos a lista que ele nos dá:
        o que você viu e quando, as notas, os estados e a lista para ver, com o
        nome e os números de cada título, e um código feito do número da sua
        conta lá com uma chave nossa, que não deixa ler o número, para saber se
        ela é a mesma quando você conecta de novo. Título adulto não entra, nem
        o nome. Se você conectar a sua conta do AniList, guardamos do mesmo
        jeito a sua lista de animes: até que episódio você viu, a nota, o estado
        e as datas, com o nome e os números de cada um, e o código do número da
        sua conta. Os títulos adultos são descartados. Antes de mudar um anime
        lá, olhamos se ele tem anotações, reprises ou listas suas, para não
        mexer nelas, e não as guardamos. Se você conectar a sua conta do Trakt,
        guardamos o histórico, as notas, a lista para ver e as séries largadas
        que ele nos dá, com o nome, os números e as datas de cada título, e isso
        entra no seu gosto. Se você conectar a sua conta do Kitsu, guardamos a
        lista de animes que ele nos dá: os episódios vistos, a nota, o estado e
        as datas, com o nome e os números de cada anime, e o mesmo código feito
        do número da conta. Das suas anotações de lá só vemos se existem, para
        não apagar um anime que tem uma, e não as guardamos. Título adulto não
        entra, nem o nome. Se você conectar a sua conta do MyAnimeList, não
        lemos a sua lista: guardamos o que o seu último arquivo dizia de cada
        anime e o que o Finder enviou depois.
      </p>
      <p>
        <strong>A sua senha do Kitsu.</strong> O Kitsu não tem uma página de
        autorização. Para conectar, você digita aqui a sua senha de lá. Ela
        passa uma vez pelo nosso servidor, que a envia ao Kitsu, recebe uma
        autorização em troca e a descarta. Não guardamos a senha nem o usuário,
        e eles não entram em registro nem em relatório de falha.
      </p>
      <p>
        <strong>O que você publica.</strong> O Perfil, as Resenhas, os
        comentários, as curtidas, quem você segue, e as Denúncias e os Bloqueios
        que você faz.
      </p>
      <p>
        <strong>Dos seus aceites.</strong> O dia em que você declarou ter 18
        anos ou mais, a versão dos Termos de uso que você aceitou e o dia, o dia
        em que escolheu o Perfil público ou privado, e a versão dos Termos de
        reprodução que você aceitou e o dia. Quando você aceita os Termos de
        reprodução num perfil sem conta que você cuida, o aceite fica na sua
        conta.
      </p>
      <p>
        <strong>Da Casa.</strong> Quem está na Casa, os serviços de streaming
        que ela assina, a Coleção e a Lista da Casa. Se a Casa cadastra uma
        chave ou um login de outro serviço (um serviço de debrid, o DeepL, o
        OpenSubtitles) ou o acesso compartilhado da TV, guardamos a credencial
        cifrada, fora dos seus outros dados. Ela não sai em &quot;Baixar meus
        dados&quot;.
      </p>
      <p>
        <strong>Do aparelho.</strong> O ponto em que você parou cada filme ou
        episódio. Se você permitir os avisos, a inscrição de push do navegador
        (o endereço do serviço de push, as chaves dele e um nome do aparelho
        tirado do navegador). De cada celular ou TV que você conecta a uma Casa,
        o nome, o dia em que se conectou, o do último uso e um resumo (hash) da
        identificação que o Android dá ao app nele, para o mesmo aparelho não
        aparecer duas vezes; saem quando ele é desconectado. Se um perfil tem
        PIN, guardamos só um verificador derivado dele, do qual não dá para
        voltar ao PIN, e quantos PINs errados seguidos ele recebeu. De cada
        navegador em que você está com a conta aberta, guardamos também qual
        perfil está em uso.
      </p>
      <p>
        <strong>Da rede.</strong> O servidor anota cada acesso com o endereço
        IP, a data e a hora, o endereço da página sem os parâmetros, a resposta
        e o tempo dela. Quando algo falha, o registro de erros anota também o
        endereço completo. Para limitar quantas contas novas um mesmo IP cria,
        guardamos por uma hora um resumo (hash) do IP de quem se cadastrou.
      </p>
      <Speed />
      <PlaybackStarts />
      <FailureReports />
    </>
  )
}

/** Who opens a profile whole, what takes her own sign-in, and what a PIN does
 * and does not do (#3681, ADR 0021). */
function InTheHousehold() {
  return (
    <>
      <p>
        Numa Casa, o perfil de cada pessoa abre inteiro para as outras, como se
        ela mesma tivesse entrado. Quem pode abrir o seu:
      </p>
      <List>
        <li>quem divide uma Casa com você, no site, com a própria conta;</li>
        <li>quem entrou na Casa pelo navegador, com a senha ou o link dela;</li>
        <li>quem usa um celular ou uma TV conectados à Casa.</li>
      </List>
      <p>
        Essa pessoa vê também o que é privado: o que você marcou como só seu no
        Diário, as Listas privadas, as notas e, no site, o Meu gosto, com os
        Vetos e o que você declarou. O que ela grava fica como seu: uma nota,
        uma Lista, um comentário, o Avatar, a reprodução, seguir alguém e abrir
        ou fechar o Perfil público. Não anotamos quem gravou. No celular e na
        TV, abrem as páginas que o aplicativo tem.
      </p>
      <p>
        Algumas coisas pedem sempre a sua própria conta Google: baixar, exportar
        ou restaurar os seus dados, excluir a conta, mudar o seu PIN, conectar o
        Trakt, o Simkl, o AniList, o Kitsu, o MyAnimeList, um aparelho ou outro
        aplicativo, entregar a alguém um perfil de que você cuida e, em seu
        nome, criar uma Casa, pôr alguém nela e ver ou trocar a senha e o link
        dela. O perfil de uma criança não muda a própria idade. O seu e-mail não
        aparece para quem abriu o seu perfil.
      </p>
      <p>
        Um Dono da Casa pode pôr nela alguém que já tem conta. Se for você, e se
        você permitir os avisos, o Finder avisa quem pôs, em qual Casa, e leva
        você ao PIN.
      </p>
      <p>
        <strong>Um PIN fecha o seu perfil.</strong> Você o cria em Editar
        perfil, e o Finder o pede a cada troca para o seu perfil. Num perfil sem
        conta, quem cuida dele cria o PIN. Sem PIN, o perfil abre num toque, e o
        navegador ou o celular pode reabrir direto nele. O PIN tem limites:
      </p>
      <List>
        <li>
          depois de digitado, o perfil fica aberto ali até alguém trocar de
          perfil, por no máximo 6 horas;
        </li>
        <li>
          fechar o aplicativo ou o navegador também o fecha, inclusive no
          navegador que entrou com a senha ou o link da Casa;
        </li>
        <li>
          ele fecha antes disso se o PIN mudar, se você sair da Casa ou, para
          quem entrou com a senha ou o link, se a senha da Casa mudar;
        </li>
        <li>
          a partir do quinto PIN errado seguido, o perfil espera para aceitar
          outro, de 1 minuto até 6 horas;
        </li>
        <li>
          o PIN não esconde o seu Perfil público nem o que a Casa vê junto, como
          as Sessões e as Estatísticas da Casa.
        </li>
      </List>
    </>
  )
}

/** How fast the pages are (#3484): the four facts that go, and nothing of
 * who. */
function Speed() {
  return (
    <>
      <p>
        <strong>Da velocidade das páginas.</strong> Quando você sai de uma
        página que o navegador abriu, ou troca de aba, o site manda ao nosso
        servidor só quatro coisas sobre ela:
      </p>
      <List>
        <li>
          o tipo da página, como Início ou Filme, sem dizer qual filme nem o
          endereço;
        </li>
        <li>quanto tempo o conteúdo principal levou para aparecer;</li>
        <li>
          quanto tempo ela levou para responder aos primeiros toques ou cliques;
        </li>
        <li>se o aparelho é um celular (ou tablet) ou um computador.</li>
      </List>
      <p>
        A medida não leva a sua conta, cookie nem nada que identifique você ou o
        aparelho. O registro de acessos não anota esse envio, e o servidor só
        soma a medida às outras do mesmo dia: não guarda cada visita. Para
        limitar quantas medidas uma mesma rede manda, ele mantém por até uma
        hora, só na memória, um resumo (hash) do IP.
      </p>
    </>
  )
}

/** Playback timing (#4323, ADR 0010, server/playback-starts.ts and the
 * Android app's StartOutbox in StartReports.kt). */
function PlaybackStarts() {
  return (
    <>
      <p>
        <strong>Do início da reprodução.</strong> Quando você tenta começar ou
        retomar um filme ou episódio, o site ou o app manda ao servidor os
        tempos de cada etapa e sinais de que a imagem se moveu, o som começou ou
        a reprodução travou. Não enviamos a imagem nem o som nessa medida.
      </p>
      <p>
        Guardamos um registro por tentativa, sem a sua conta, o título ou um
        identificador do aparelho. Anotamos o dia, o modo de reprodução (como
        celular, TV ou Chromecast) e se era uma reprodução comum, uma cópia sua
        ou um teste. Guardamos o tempo até começar e o de cada etapa em décimos
        de segundo. Anotamos também o resultado e o motivo, se você desistiu e
        quantas vezes o Finder tentou de novo.
      </p>
      <p>
        Guardamos a ordem em que as tentativas terminaram, sem a hora. Quem
        tiver acesso aos dois registros pode comparar essa ordem com a dos
        pedidos no registro de acessos do servidor, que tem IP e horário, e
        tentar descobrir de quem foi uma tentativa.
      </p>
      <p>
        Um código aleatório vale só para aquela tentativa. Ele junta os envios,
        inclusive os do celular e da TV numa transmissão. Para limitar quantos
        envios recebe por minuto e quantas tentativas ficam abertas por conta ou
        aparelho, o servidor mantém essas contagens só na memória.
      </p>
    </>
  )
}

/** The Relatórios de falha (#2925): what goes, what never does, and how to
 * turn them off. */
function FailureReports() {
  return (
    <>
      <p>
        <strong>Dos relatórios de falha.</strong> Quando algo falha no site ou
        no app do celular e da TV (um filme que não abre, trava, fica sem som ou
        não toca na qualidade ou no idioma que você pediu, um erro numa página,
        uma ação que o servidor recusa ou não consegue fazer), o Finder manda um
        relatório ao nosso servidor, para a gente repetir a falha e consertar. O
        relatório tem:
      </p>
      <List>
        <li>a sua conta;</li>
        <li>
          o título ou episódio, em que ponto estava, e o áudio e a legenda
          escolhidos;
        </li>
        <li>
          quantas vezes e por quanto tempo o filme travou, quanto dele já tinha
          chegado e com que velocidade, e a qualidade que você pediu e a que
          havia;
        </li>
        <li>
          de uma tela que perdeu quadros, quantos foram, há quanto tempo o
          Finder e a tela estavam abertos e a taxa de atualização da tela;
        </li>
        <li>
          o arquivo: nome, tamanho, formato, faixas de áudio e de legenda, de
          que serviço veio, se veio por torrent e qual torrent;
        </li>
        <li>
          a versão do site ou do app, o navegador ou o modelo do aparelho, o
          sistema e o tipo de rede (Wi-Fi, celular ou cabo);
        </li>
        <li>
          o erro, em que parte do programa ele aconteceu, os últimos passos
          antes dele e se o arquivo respondeu a um teste;
        </li>
        <li>
          se a página ou o app estava em segundo plano e sem internet na hora de
          um erro que não é da reprodução.
        </li>
      </List>
      <p>
        O botão &quot;Relatar problema&quot; manda a mesma coisa quando você
        toca nele. Nele você pode escrever um texto e juntar uma imagem, que no
        app pode ser a tela do momento. Os dois são opcionais, e você vê tudo
        antes de enviar.
      </p>
      <p>
        Um relatório nunca leva senha, chave, cookie, link do vídeo nem o seu
        IP. De um arquivo ou link seu (&quot;Usar arquivo ou link próprio&quot;)
        não sai nada. Num perfil infantil, vão só a parte técnica, o título e o
        arquivo, sem conta, sem dizer que era uma criança e sem texto nem
        imagem. O de quem não tem conta vai sem nome. Quando é o nosso servidor
        que falha, ele anota só a parte técnica, sem dizer de quem era o pedido.
      </p>
      <p>
        Para desligar os relatórios automáticos em todos os seus aparelhos, use
        a chave &quot;Relatórios de falha&quot; nos Ajustes de Você (no site, na
        página{' '}
        <AppLink href={ACCOUNT_PAGE} className={LINK}>
          Conta
        </AppLink>
        ). O botão continua funcionando, e só envia quando você pede.
      </p>
    </>
  )
}

function OthersData() {
  return (
    <>
      <p>
        O Finder escolhe filmes para um grupo, e por isso guarda o gosto de quem
        assiste com você, mesmo sem conta. Ao cadastrar alguém, você responde
        por ter o direito de informar esses dados.
      </p>
      <List>
        <li>
          <strong>Pessoa sem conta:</strong> o nome, o e-mail se você der acesso
          a ela, as notas e o histórico que você der ou importar por ela, e os
          Relatos, o que você diz do gosto dela (&quot;o Leo odeia filme
          lento&quot;). Relatos não aparecem no Perfil de ninguém.
        </li>
        <li>
          <strong>Criança:</strong> só o pai, a mãe ou o responsável legal
          cadastra uma criança, e ela nunca tem conta. O ano de nascimento é
          opcional e serve só para limitar os filmes à classificação da idade
          dela. Ao informá-lo, o responsável dá o consentimento específico que a
          LGPD pede (art. 14, § 1º).
        </li>
        <li>
          <strong>Convidado de uma Sessão:</strong> quem entra pelo link da
          Sessão dá só o nome. Se quiser, ele mesmo traz o Letterboxd ou o Trakt
          dele.
        </li>
        <li>
          <strong>Importar o diário de outra Pessoa:</strong> ler o RSS do
          Letterboxd ou o Trakt de outra pessoa pede que você confirme que ela
          concordou.
        </li>
      </List>
    </>
  )
}

function Purposes() {
  return (
    <>
      <List>
        <li>
          <strong>Para o Finder funcionar</strong> (entrar, recomendar, montar a
          Sessão, mostrar o que você viu e onde assistir): execução do contrato
          que são os Termos de uso (LGPD, art. 7º, V).
        </li>
        <li>
          <strong>Com o seu consentimento</strong> (art. 7º, I): o Perfil
          público, que você escolhe ao criar a conta e pode fechar quando
          quiser; a conexão com o Trakt, com o Simkl, com o AniList, com o Kitsu
          e com o MyAnimeList; a importação do diário de outra Pessoa; o ano de
          nascimento de uma criança; e o texto e a imagem que você juntar no
          &quot;Relatar problema&quot;.
        </li>
        <li>
          <strong>Por interesse legítimo</strong> (art. 7º, IX): os registros de
          acesso e de erros, os limites por IP de cadastros e de medidas de
          velocidade e as cópias de segurança, para manter o Finder seguro e
          recuperá-lo de uma falha; e os relatórios de falha, para consertar o
          que quebra. Destes você pode discordar: é só desligar.
        </li>
      </List>
      <p>
        A velocidade das páginas não é dado de ninguém (art. 12) e serve só para
        saber quais precisam ficar mais rápidas.
      </p>
      <p>
        Usamos a ordem das tentativas para conferir, nas últimas 100 com
        resultado definido em cada modo de reprodução, quantas começaram em até
        8 segundos e seguiram sem travar por 10 segundos. Os tempos de cada
        etapa ajudam a localizar a demora.
      </p>
      <p>Não vendemos dados e não mostramos anúncios.</p>
    </>
  )
}

/** Who sees the IP without working for us: the torrent's peers and STUN,
 * YouTube's frame and stills (#2531, #4520), and the Guardian's photos
 * (#4537). */
function OutsideServices() {
  return (
    <>
      <p>
        Algumas funções ligam o seu aparelho a terceiros que não trabalham para
        nós. Eles veem o seu IP, e cada um trata esse dado pelas próprias
        regras:
      </p>
      <List>
        <li>
          <strong>Assistir por torrent.</strong> O aparelho que reproduz (o
          navegador, o app ou o Motor do filmes no computador) entra no grupo de
          pessoas que compartilham o mesmo arquivo. Essas pessoas, os
          rastreadores públicos que as apresentam e os servidores que oferecem o
          arquivo veem o IP do aparelho e qual arquivo ele pede, e podem estar
          em qualquer país. No navegador, para achar o próprio endereço público,
          o navegador pergunta também a um servidor STUN do Google (Estados
          Unidos).
        </li>
        <li>
          <strong>O trailer e os vídeos.</strong> O player é do YouTube (Google,
          Estados Unidos), pelo endereço youtube-nocookie.com. Num computador e
          na TV, dois trailers carregam e tocam sozinhos, sem som, depois de
          alguns segundos: o do filme em destaque no Início e o do topo da
          página de um filme ou de uma série. O YouTube recebe então o seu IP e
          qual trailer foi pedido. Num celular, com pouca memória ou com o
          aparelho pedindo menos movimento ou economia de dados, eles não
          carregam sozinhos. Na página de um filme ou de uma série, a seção
          &quot;Vídeos&quot; mostra a imagem de cada vídeo, que vem direto do
          YouTube (i.ytimg.com): quando você chega perto da seção, ele recebe o
          seu IP e quais imagens foram pedidas, mesmo que você não toque em
          nada. Os vídeos dessa seção e o trailer de um filme numa Sessão só
          carregam quando você toca neles.
        </li>
      </List>
      <p>
        No celular, quando você toca em &quot;Traduzir no Google Tradutor&quot;
        numa resenha do Trakt, o texto dela abre no aplicativo do Google
        (Estados Unidos) que está no seu aparelho. Vai só o texto: não dizemos
        quem você é nem de que título é a resenha.
      </p>
      <p>
        Na página de um filme, a foto de cada matéria em &quot;Notícias&quot;
        vem direto do The Guardian (Reino Unido), do endereço guim.co.uk. Quando
        você chega perto da seção, no site, no celular ou na TV, ele recebe o
        seu IP e quais fotos foram pedidas, mesmo que você não toque em nada.
      </p>
    </>
  )
}

function Sharing() {
  return (
    <>
      <p>
        Estes serviços trabalham para o Finder e recebem os dados que o trabalho
        deles pede. Os marcados como fora do Brasil recebem os dados lá; essa
        transferência é necessária para o Finder funcionar ou foi consentida por
        você (LGPD, art. 33, VIII e IX).
      </p>
      <List>
        <li>
          <strong>Hostinger</strong> (São Paulo, no Brasil): o servidor em que o
          Finder e os bancos de dados rodam.
        </li>
        <li>
          <strong>Cloudflare</strong> (Estados Unidos): todo acesso ao site
          passa por ela antes de chegar ao servidor, e por isso ela vê o seu IP.
          Também encaminha os e-mails enviados a <Mail />.
        </li>
        <li>
          <strong>Google</strong> (Estados Unidos): o login.
        </li>
        <li>
          <strong>GitHub</strong> (Estados Unidos): guarda, num repositório
          privado, a cópia de segurança da noite dos dados de usuário. O código
          do Finder também fica no GitHub, num repositório aberto a todos:
          quando consertamos uma falha, vai para lá só a parte técnica dela,
          nunca quem você é nem o que assistia.
        </li>
        <li>
          <strong>Trakt</strong> (Estados Unidos): se você conectar a sua conta,
          lemos o seu histórico, as suas notas e a sua lista para ver, de filmes
          e séries, e as séries que você largou, e, com a autorização dada ao
          conectar, enviamos o que já está aqui, inclusive o que veio de outros
          serviços. Depois, enviamos as mudanças nos filmes e episódios vistos,
          nas notas, na lista para ver e nas séries largadas.
        </li>
        <li>
          <strong>Simkl</strong> (fora do Brasil): se você conectar a sua conta,
          lemos a sua lista de filmes, séries e animes e, com a autorização dada
          ao conectar, enviamos o histórico que já está aqui, inclusive o que
          veio de outros serviços. Depois, enviamos as mudanças nos filmes e
          episódios vistos, nas notas, nos estados e na lista para ver.
        </li>
        <li>
          <strong>AniList</strong> (fora do Brasil): se você conectar a sua
          conta, lemos a sua lista de animes e, com a autorização dada ao
          conectar, enviamos os animes que já estão aqui, com os episódios
          vistos, as notas, os estados e a lista para ver, inclusive o que veio
          de outros serviços. Depois, enviamos as mudanças neles.
        </li>
        <li>
          <strong>Kitsu</strong> (fora do Brasil): se você conectar a sua conta,
          enviamos a sua senha de lá uma vez, para receber a autorização, e
          lemos a sua lista de animes. Com a autorização dada ao conectar,
          enviamos os animes que já estão aqui, inclusive o que veio de outros
          serviços, e depois as mudanças nos episódios vistos, nas notas e nos
          estados.
        </li>
        <li>
          <strong>MyAnimeList</strong> (fora do Brasil): se você conectar a sua
          conta, com a autorização dada ao conectar, enviamos até que episódio
          você viu, a nota e o estado dos animes como aparecem no Finder,
          inclusive o que veio de outros serviços e arquivos, menos a nota que o
          Finder calcula pelas notas dos episódios. Um anime que o seu arquivo
          não tem só vai depois que você confirmar. Título adulto não vai. A sua
          lista de lá não é lida.
        </li>
        <li>
          <strong>O serviço de push do seu navegador</strong> (do Google, da
          Apple, da Mozilla ou da Microsoft, nos Estados Unidos): entrega os
          avisos, se você permitir. O aviso vai cifrado.
        </li>
        <li>
          <strong>Os serviços que a Casa cadastrar</strong> (debrid, DeepL,
          OpenSubtitles): recebem a credencial da Casa quando o Finder fala com
          eles em nome dela.
        </li>
        <li>
          <strong>O serviço de debrid do Finder</strong> (fora do Brasil): uma
          Casa que o administrador autorizar pode usar a conta que o Finder tem
          num desses serviços, quando não tem chave própria ou quando as chaves
          dela falham. Os arquivos que ela assiste ou baixa desse jeito são
          abertos por essa conta. O serviço fica sabendo qual arquivo foi aberto
          e vê o IP do aparelho que o recebe. O Finder não diz a ele qual é a
          Casa nem quem está assistindo.
        </li>
        <li>
          <strong>Assistentes de inteligência artificial</strong> (o Claude, da
          Anthropic, e o ChatGPT, da OpenAI, ambos nos Estados Unidos): os dois
          se conectam ao Finder pelo conector MCP. O administrador consulta o
          banco de dados por um deles, para manter e corrigir o serviço, e o
          resultado da consulta, que pode ter nomes e notas, passa pelo
          assistente. O Claude também lê os relatórios de falha, com o texto e a
          imagem, para repetir e consertar cada uma. Se você conectar o seu
          próprio assistente à sua conta, ele recebe os seus dados que você
          pedir a ele.
        </li>
      </List>
      <OutsideServices />
      <p>
        Também entregamos dados a uma autoridade quando a lei obriga, como numa
        ordem judicial.
      </p>
    </>
  )
}

function Retention() {
  return (
    <>
      <List>
        <li>
          <strong>A conta e o seu gosto:</strong> enquanto a conta existir.
          &quot;Excluir minha conta&quot; os apaga na hora.
        </li>
        <li>
          <strong>A conexão com o Simkl ou com o Kitsu:</strong> enquanto você a
          mantiver. Ao desconectar, apagamos na hora a autorização, a lista do
          serviço e o que veio só de lá. Nos 30 dias depois de você conectar,
          guardamos também o que o Finder enviou e o que havia lá antes, para
          poder desfazer. Se você desconectar antes disso, esse registro é
          apagado na hora, e não dá mais para desfazer.
        </li>
        <li>
          <strong>A conexão com o AniList:</strong> enquanto você a mantiver,
          por até um ano, que é quanto dura a autorização dele. Se ela acabar
          sozinha, o que veio de lá fica aqui até você conectar de novo ou
          apagar. Ao desconectar, apagamos na hora a autorização, a lista dele e
          o que veio só de lá. O que o Finder enviou e o que havia lá antes
          ficam guardados por 30 dias, para poder desfazer, ou só até você
          desconectar. O AniList não nos deixa cancelar a autorização de lá:
          você pode remover o Finder nas configurações da sua conta dele.
        </li>
        <li>
          <strong>A conexão com o Trakt:</strong> enquanto você a mantiver. Ao
          desconectar, apagamos na hora a autorização. O que veio do Trakt faz
          parte do seu gosto e fica, até você tirar em Importar. O que o Finder
          enviou fica guardado pelos mesmos 30 dias, para poder desfazer, ou só
          até você desconectar, se for antes.
        </li>
        <li>
          <strong>A conexão com o MyAnimeList:</strong> enquanto você a
          mantiver. Ao desconectar, apagamos na hora a autorização e o registro
          do que o Finder enviou, que também serve para desfazer o envio por 30
          dias. O MyAnimeList não tem como receber a autorização de volta: a que
          ele deu ao Finder acaba sozinha lá. O que veio do seu arquivo fica,
          até você tirar em Importar.
        </li>
        <li>
          <strong>As cópias de segurança:</strong> uma cópia por noite, e a mais
          velha tem menos de 30 dias. Uma conta excluída pode ficar nelas até 30
          dias. A cópia no GitHub é trocada a cada noite.
        </li>
        <li>
          <strong>O registro das exclusões:</strong> para que uma cópia
          restaurada não traga de volta uma conta excluída, guardamos um resumo
          (hash) da conta e de cada arquivo apagado, sem prazo. Não dá para
          voltar do resumo ao dado.
        </li>
        <li>
          <strong>O registro de acessos:</strong> 14 dias.
        </li>
        <li>
          <strong>O registro de erros:</strong> 14 dias, com o endereço IP e o
          endereço completo da página.
        </li>
        <li>
          <strong>Os relatórios de falha:</strong> 30 dias, com a imagem.
          &quot;Excluir minha conta&quot; apaga os seus antes disso. Eles não
          entram nas cópias de segurança. De cada falha guardamos, sem prazo, um
          registro técnico (o erro, a parte do programa, as versões e quantas
          vezes aconteceu), sem dado de ninguém.
        </li>
        <li>
          <strong>A velocidade das páginas:</strong> 30 dias, só como contagens
          por dia. Ela não entra nas cópias de segurança.
        </li>
        <li>
          <strong>As tentativas de reprodução:</strong> 30 dias no servidor.
          Elas não entram nas cópias de segurança. Depois de 5 minutos sem
          novidades, na próxima verificação, o servidor troca os envios pelo
          registro da tentativa. Guarda o código à parte por 3 dias, contando o
          dia em que fechou a tentativa, para não contar a mesma duas vezes.
        </li>
        <li>
          <strong>O resumo do IP de um cadastro:</strong> 1 hora. O servidor o
          apaga em até 10 minutos depois disso, e ele não entra nas cópias de
          segurança.
        </li>
        <li>
          <strong>A inscrição de push:</strong> até você desligar os avisos ou
          excluir a conta.
        </li>
        <li>
          <strong>A Pessoa sem conta:</strong> enquanto quem a cuida a mantiver.
        </li>
      </List>
    </>
  )
}

function Cookies() {
  return (
    <>
      <p>
        O Finder usa só cookies necessários, e por isso não pede permissão para
        eles:
      </p>
      <List>
        <li>o da sessão, que mantém você na conta por até 30 dias;</li>
        <li>o do login com o Google, que dura 10 minutos;</li>
        <li>
          o do navegador que entrou numa Casa com a senha ou o link dela, que
          dura 1 dia, e outro que acaba quando esse navegador fecha, para o PIN
          ser pedido de novo;
        </li>
        <li>
          o que diz que o PIN de um perfil foi digitado, que acaba quando o
          navegador fecha e vale por no máximo 6 horas.
        </li>
      </List>
      <p>
        O navegador também guarda no aparelho as suas preferências e as páginas
        para abrir sem internet. Um relatório de falha feito sem conexão espera
        no aparelho e sai quando ela volta. Não usamos cookies de anúncio nem de
        estatística. A medida de velocidade das páginas não usa cookies.
      </p>
      <p>
        Se o envio da medida de reprodução falhar, o navegador pode tentar de
        novo enquanto a página estiver aberta. Enquanto um filme está aberto, o
        navegador guarda no aparelho uma marca com o código da reprodução, por
        no máximo 7 dias. Se a página fechar de repente, a próxima avisa o
        servidor de que aquela reprodução foi interrompida. No Android, o app
        guarda a medida no aparelho, fora da cópia de segurança, para tentar de
        novo mesmo se você fechar o app. Se ele fechar de repente, na próxima
        abertura avisa o servidor de que aquela reprodução foi interrompida. Ao
        tentar enviar, descarta o que já passou de 47 horas desde a última
        atualização.
      </p>
    </>
  )
}

function Rights() {
  return (
    <>
      <p>A LGPD (art. 18) garante, sem custo, que você pode:</p>
      <List>
        <li>saber se tratamos dados seus e ter acesso a eles;</li>
        <li>corrigir um dado errado;</li>
        <li>
          pedir que um dado desnecessário seja apagado ou tornado anônimo;
        </li>
        <li>levar os seus dados para outro serviço;</li>
        <li>saber com quem os compartilhamos;</li>
        <li>retirar um consentimento, como fechar o Perfil;</li>
        <li>
          opor-se a um uso que não depende do seu consentimento, como desligar
          os relatórios de falha;
        </li>
        <li>reclamar à Autoridade Nacional de Proteção de Dados (ANPD).</li>
      </List>
      <p>
        Muita coisa você faz sozinho:{' '}
        <AppLink href={MY_DATA_PAGE} className={LINK}>
          Baixar meus dados
        </AppLink>{' '}
        entrega tudo num arquivo ZIP, com os seus relatórios de falha, e{' '}
        <AppLink href={ACCOUNT_PAGE} className={LINK}>
          Excluir minha conta
        </AppLink>{' '}
        apaga a conta e o seu gosto. Para o resto, ou para os dados de uma
        Pessoa sem conta, escreva para <Mail /> do e-mail da sua conta.
        Respondemos em até 15 dias; como agente de tratamento de pequeno porte,
        a lei nos permite contar esse prazo em dobro.
      </p>
    </>
  )
}

function Security() {
  return (
    <>
      <p>
        Todo acesso é por HTTPS. As credenciais de outros serviços e as do
        Trakt, do Simkl, do AniList, do Kitsu e do MyAnimeList ficam cifradas, e
        dos links e tokens de acesso guardamos só um resumo. Se acontecer um
        incidente de segurança que possa causar risco ou dano relevante a você,
        avisamos você e a ANPD (LGPD, art. 48).
      </p>
    </>
  )
}

/** What each version changed; the first had nothing before it. */
const VERSIONS: ReadonlyArray<readonly [version: number, change: string]> = [
  [
    2,
    'no computador e na TV, o Início passou a tocar sozinho o trailer do filme em destaque, com o player do YouTube.',
  ],
  [
    3,
    'o Finder passou a guardar relatórios de falha. Quem já tinha conta vê um aviso na visita seguinte, e nenhum relatório automático sai antes dele.',
  ],
  [
    4,
    'de cada aparelho conectado a uma Casa, passamos a guardar o dia do último uso e um resumo (hash) do que o identifica, para ele aparecer uma vez só.',
  ],
  [
    5,
    'o registro de erros do Finder passou a ficar guardado por 14 dias, para a gente conseguir consertar as falhas. A parte dele com o endereço IP e o endereço completo continua em 3 dias.',
  ],
  [
    6,
    'a parte do registro de erros com o endereço IP e o endereço completo também passou a ficar guardada por 14 dias.',
  ],
  [
    7,
    'uma Casa que o administrador autorizar abre os arquivos pela conta do Finder no serviço de debrid, quando não tem chave própria ou quando as chaves dela falham.',
  ],
  [
    8,
    'o site passou a medir quanto tempo cada tipo de página leva para aparecer e para responder, sem dizer de quem é a medida.',
  ],
  [
    9,
    'quem é da sua Casa, e quem tem a senha dela, passou a abrir o seu perfil inteiro no site, no celular e na TV, com o que é privado. Um PIN o fecha. Passamos a guardar também quantos PINs errados um perfil recebeu e qual perfil está em uso em cada navegador.',
  ],
  [
    10,
    'os relatórios de falha passaram a dizer também quantas vezes e por quanto tempo um filme travou, e quando ele não tocou na qualidade ou no idioma que você pediu.',
  ],
  [
    11,
    'no celular, uma resenha do Trakt em outra língua passou a abrir no Google Tradutor, quando você pede.',
  ],
  [
    12,
    'na página de um filme ou de uma série, as imagens da seção "Vídeos" vêm direto do YouTube, e as fotos da seção "Notícias", do The Guardian. Cada um recebe o seu IP quando você chega perto da seção dele. Esta página passou a dizer também que, no computador e na TV, o trailer do topo da página de um título toca sozinho.',
  ],
  [
    13,
    'você pode conectar a sua conta do Simkl. O Finder lê a lista de lá, guarda essa lista enquanto a conexão durar e envia para lá o seu histórico e as mudanças. A sua conta do AniList se conecta do mesmo jeito, só com os animes. Também dá para conectar a do Kitsu, só com os animes. Para isso você digita a sua senha de lá, que passa uma vez pelo nosso servidor e não é guardada. Quem conecta a conta do Trakt autoriza o mesmo: o Finder lê de lá e envia o histórico, as notas, a lista para ver e as séries largadas, e não só o filme da Sessão. Quem conecta a conta do MyAnimeList autoriza só o envio: o Finder não lê a lista de lá e manda o que muda aqui depois do último arquivo. Ao importar uma lista do AniList, do MyAnimeList ou do Kitsu, o Finder guarda os códigos e as marcações dos animes e descarta o arquivo original.',
  ],
  [
    14,
    'o Finder passou a medir o início da reprodução. Guardamos cada tentativa por 30 dias. A ordem das tentativas pode ajudar a identificar quem assistiu quando comparada ao registro de acessos do servidor.',
  ],
  [
    15,
    'os relatórios de falha passaram a dizer também se a página ou o app estava em segundo plano e sem internet na hora do erro, quanto do filme já tinha chegado quando ele travou e os quadros que uma tela perdeu.',
  ],
]

const Changes = () => (
  <>
    <p>
      Uma mudança no que guardamos, para quê ou com quem compartilhamos vira uma
      versão nova, com número e data no alto desta página.
    </p>
    {VERSIONS.map(([version, change]) => (
      <p key={version}>
        <strong>Versão {version}:</strong> {change}
      </p>
    ))}
  </>
)

const SECTIONS: LegalSections = [
  ['Quem cuida dos seus dados', Controller],
  ['Que dados guardamos', DataWeKeep],
  ['Dados de outras pessoas que você nos passa', OthersData],
  ['Quem abre o seu perfil na Casa', InTheHousehold],
  ['Para que usamos, e com que base na lei', Purposes],
  ['Com quem compartilhamos', Sharing],
  ['Por quanto tempo guardamos', Retention],
  ['Cookies', Cookies],
  ['Os seus direitos', Rights],
  ['Segurança e incidentes', Security],
  ['Mudanças nesta Política', Changes],
]

/** The page: the title, the version and the sections. */
/** `back`: the way back to Você, for a Dono (#2837). */
export function PrivacyPolicy({ back }: { back?: ScreenBack | undefined }) {
  return (
    <LegalPage
      title="Política de privacidade"
      lead="O que o Finder guarda sobre você e sobre as pessoas com quem você assiste, por quanto tempo, com quem compartilha e como pedir uma cópia ou a exclusão."
      version={PRIVACY_POLICY}
      back={back}
      sections={SECTIONS}
    />
  )
}
