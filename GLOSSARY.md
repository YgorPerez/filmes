# Glossário

O vocabulário do recomendador de filmes: quem assiste, o que se pede, e de onde vem cada motivo de uma recomendação.

Cada termo traz, entre colchetes, o nome que ele tem no código, em inglês ([ADR 0001](docs/adr/0001-code-in-english.md)): o nome em prosa, o identificador e, quando o termo tem uma lista fechada, os valores dela. Um tipo usa o identificador em PascalCase; um campo, uma coleção ou um valor usa camelCase no TypeScript e snake_case nas chaves de arquivo (frontmatter do filmes-dados e `config/*.toml`). Texto da interface, URLs e prosa continuam em português, com o termo daqui.

## Pessoas

**Pessoa** [person, `Person`]:
Alguém cujo gosto o sistema guarda: o Dono ou qualquer pessoa que assiste com ele.
_Evitar_: usuário, amigo, perfil (o Perfil é a página pública dela)

**Avatar** [avatar, `Avatar`]:
A figura da galeria do Finder que uma Pessoa escolhe em Editar perfil (#1951): um dos Bichos ou dos Retratos, desenhos nossos em `frontend/src/ui/avatars/`. Aparece no lugar da inicial em "Quem está assistindo?" e no menu, no navegador, no celular e na TV. Fica em `avatar:` no arquivo dela, pelo id da galeria (`fox`, `anime/amber`); sem ele, ou com um id que a galeria não tem mais, fica a inicial na cor dela.

**Menu do rosto** [profile menu, `profileMenu`]:
O que abre no rosto de quem assiste, no topo do site a partir de 900px (#3674) e no primeiro item do menu da TV (#3673), e que no celular, no site (#3685) e no aplicativo (#3686), fica aberto no alto de Você, em "Quem está assistindo": os rostos da Casa, para trocar de perfil ali mesmo, com o PIN digitado no próprio menu, e "Assistir em grupo". No site em que uma Conta entrou, são os rostos de todas as Casas dela (#3678), sem "Assistir em grupo", porque ali o perfil em uso é sempre o de uma Pessoa só. No site, vêm depois as linhas da página. As palavras e a ordem são as mesmas em todo cliente (`packages/finder/profile-menu.ts`).

**Editar perfil** [my profile, `MyProfile`]:
A página, aberta por Você, com o que é da Pessoa e não da reprodução: o Avatar, o PIN do perfil e o tema. O Perfil é outra coisa: a página pública dela.
_Evitar_: Meu perfil, o nome dela até o #3671

**Reprodução** [playback settings, `PlaybackSettings`]:
A página de Ajustes onde a Pessoa ajusta seu Perfil de reprodução. Com a opção de pular automaticamente [`autoSkip`] ligada, o player pula o resumo e a abertura pelos Marcadores do episódio.

**Perfil de reprodução** [playback profile, `PlaybackProfile`]:
As preferências de uma Pessoa no Finder para o áudio que aceita, em ordem (original ou um idioma [`audioLanguages`]), o áudio de animes [`animeAudio`] (dublado ou legendado) e as exceções por série [`animeVoices`], as legendas (idiomas em ordem [`subtitleLanguage`, `subtitleFallbacks`], regra de exibição e Aparência da legenda), o "Só estes" de cada uma das duas listas [`onlyAudioLanguages`, `onlySubtitleLanguages`], com o qual nenhum outro idioma começa sozinho, a reprodução automática do próximo episódio [`autoplay`] e o salto automático de resumos e aberturas. Fica em `audio_profile:` no arquivo da Pessoa; quem cuida dela também pode editar.

**Linha do idioma** [language line, `LanguageLine`; cada versão [`LanguageVersion`]]:
A linha de um idioma em Legenda ou em Voz, no player e no controle remoto. O toque nela liga a melhor versão do idioma, ou mantém a que já toca. Uma versão é uma faixa ou uma legenda daquele idioma; com duas ou mais, elas ficam atrás da seta da linha. A ordem e o que "Só estes" esconde estão em `packages/finder/language-lines.ts` (#3938, #3939).

**Pergunta do idioma** [asked language, `AskedLanguage`; cada idioma oferecido [`OfferedLanguage`]]:
O que o player pergunta quando "Só estes" está ligado e nada do título toca nos idiomas de áudio da Pessoa: a frase, que diz o que foi procurado, e um botão para cada outro idioma que o título tem. Um oferecido sem código aceita qualquer idioma. O servidor a escreve, e a resposta vale só para aquele título (#3940).

**Continuar no app** [handoff, `HandoffPlace`]:
O lugar de um filme ou Episódio que o navegador deixa para o player do Finder no Android: o áudio escolhido, a posição, a pausa e a legenda, desligada inclusive. O servidor o guarda por 30 minutos, preso à Casa e ao perfil, e o app o toma uma vez só, depois de conferir de novo o acesso. O link que abre o app leva só o código dele, nunca o link do vídeo nem uma credencial (#2571).

**Aparência da legenda** [subtitle appearance, `SubtitleAppearance`]:
Como a legenda aparece para uma Pessoa, parte do Perfil de reprodução: tamanho [`subtitleScale`], altura [`subtitlePosition`], fonte, cor do texto [`subtitleColor`], borda (contorno, sombra, relevo ou nenhuma) com a espessura e a cor dela [`subtitleEdgeWidth`, `subtitleEdgeColor`] e fundo com a opacidade e a cor dele [`subtitleBackground`, `subtitleBackgroundColor`]. As medidas são porcentagens e as cores, `#RRGGBB`. Os prontos são Padrão (amarelo-alaranjada `#FFB52E`, com contorno preto e sem fundo), Branca, Grande e legível, Amarelo clássico e Com fundo; o resto é Personalizada. Vale na web, no celular e na TV, e se muda no player, em Legenda ou em Opções, ou em Reprodução (#2045, #3550, #3944). `subtitleSize` e `subtitleStyle` são os nomes que só os apps de antes leem.
_Evitar_: posição da legenda

**Volume do filme** [title volume, `TitleVolume`]:
O nível do som do próprio título no player do celular e da TV, de 0% a 200%, guardado no aparelho para o perfil e o título; uma Série de TV tem um só. Não é o volume do aparelho, que o controle e os botões do lado mudam (#3556).

**Dono** [owner, `owner`]:
A Pessoa que opera o sistema: pede recomendações, descreve as outras Pessoas e registra o Feedback das Sessões dela. Toda Conta é Dono da própria Pessoa, e por isso pode haver muitos (#131, mapa #458); cada Sessão tem um Dono, e online é quem está logado (mapa #72).
_Evitar_: usuário, admin

**Conta** [account, `Account`]:
Quem entra no site e no conector com o Google, identificada pelo `sub` do Google, não pelo e-mail. O cadastro é aberto: criar a Conta cria também a Pessoa dela, de quem ela é Dono (`self`). A Conta fica em `users.sqlite` ([ADR 0010](docs/adr/0010-user-data-in-sqlite-on-the-vps.md)).
_Evitar_: usuário, login, perfil

**Perfil em uso** [profile in use, `profileInUse`; quem entrou [`signed`], de quem são as páginas [`actor`], aberto por outra Pessoa [`borrowed`]]:
A Pessoa de quem são as páginas e o que se grava num navegador em que alguém entrou com o Google. Em geral é a própria Conta que entrou; pode ser quem divide uma Casa com ela, aberto com o PIN dessa Pessoa, se houver (#3676). No navegador que entrou com a senha da Casa, é o de quem está assistindo ou, num grupo, o de quem escolhe, e ninguém entrou (#3679). Quem entrou continua sendo a Conta do Google, e só ela faz o que é da entrada: baixar ou restaurar os dados, excluir a Conta, o PIN, conectar apps, entregar uma Pessoa e Operações. No celular e na TV, é o perfil da Casa em que o aparelho está, com a mesma regra (#3680).
_Evitar_: conta trocada, personificação

**Aceite** [consent, `giveConsent`; passo [step, `ConsentStep`]]:
O passo obrigatório do cadastro (#2534): a Conta declara que tem 18 anos ou mais, aceita os Termos de Uso e a Política de Privacidade da versão em vigor (`TERMS`) e escolhe Perfil público ou privado (#2535). A Conta guarda o dia da declaração, a versão aceita, com o dia, e o dia da escolha. Sem ele, a Conta não entra no app; uma versão nova dos Termos pede outro.
_Evitar_: consentimento, termo de adesão

**Acesso** [access, `PersonAccess`; papel [role: `self`, `keeper`]]:
Quais Contas veem e editam uma Pessoa: `self` é a Conta que é ela, `keeper` uma Conta que cuida dela (quem a criou, como o Dono da Sessão de um convidado, ou um Dono de antes do cadastro aberto). Uma Sessão fica visível para quem tem Acesso ao Dono dela e para a Conta `self` de cada Presente (#516). Antes do cadastro aberto, o Acesso era o e-mail que um admin dava a uma Pessoa para ela ser Dono (`grantAccess`, `revokeAccess`, #166).
_Evitar_: permissão, compartilhamento

**Reivindicar** [claim, `claim`]:
Uma Conta passar a ser a Pessoa (`self`) que já existia sem Conta, um convidado ou alguém que um Dono descreveu: pelo e-mail verificado igual no cadastro (#518) ou por um Link de reivindicação (#521). Quem cuidava dela continua `keeper`, e ela pode tirá-lo. Uma Conta cuja Pessoa já tem Notas não reivindica outra.
_Evitar_: vincular, mesclar

**Link de reivindicação** [claim link, `ClaimLink`]:
O link assinado que um `keeper` faz para alguém Reivindicar uma Pessoa: vale uma vez, por 7 dias, e pode ser revogado (#521).
_Evitar_: convite

**Exclusão da conta** [account deletion, `deleteMyAccount`; Apagamento [erasure, `erasures`]]:
A Conta apaga a si mesma, de vez (LGPD art. 18, #606): a Pessoa dela, as Pessoas que só ela cuida, as Sessões em que só elas estavam, a Conta e os Acessos. Cada documento apagado deixa em `erasures` só o hash do caminho, para uma cópia restaurada esquecê-la de novo.

**Pessoa excluída** [deleted Pessoa, `pessoa-excluida`]:
Quem fica no lugar de uma Pessoa da Exclusão da conta numa Sessão que outra Conta vê: conta como Presente, sem nome, reações nem Votos.
_Evitar_: anônimo

## Lado público

**Perfil** [profile, `Profile`]:
A página pública de uma Pessoa que tem Conta própria (`self`), no endereço `/u/<slug>`: o nome, desde quando ela está no Finder, o Diário e as Listas que ela marcou como públicas, quem ela segue e quem a segue. Ela escolhe no cadastro se é público, e pode mudar em Meu gosto. Com o interruptor dela ligado (o padrão), mostra também tudo o que ela viu, com a Nota: o Já viu (#1677). Nunca mostra o e-mail, os Vetos, os Relatos, os números de Como o app escolhe, os Declarados, os Presentes de uma Sessão nem a Nota prevista. Convidado, criança e Pessoa sem Conta não têm Perfil (mapa #459, [ADR 0012](docs/adr/0012-a-claimed-pessoa-has-a-public-profile.md)).
_Evitar_: conta, página da Pessoa (é a de Meu gosto e das Pessoas, privada)

**Visibilidade** [visibility, `canSee`; item social [social item, `SocialItem`]; quem olha [viewer, `Viewer`]]:
A regra única que diz se quem olha (a Pessoa dela, ou ninguém logado) vê um item social: uma vez do Diário, uma Lista, um Seguir, um Comentário público ou o próprio Perfil. Quem o escreveu sempre o vê; os outros, só se o Perfil dela é público, o item é público e não está Oculto. O Bloqueio entra na mesma regra (#591, #603). Quem abre o perfil dela na Casa olha como ela (#3671).
_Evitar_: permissão, privacidade

**Diário** [history; entrada do Diário, ou uma vez [history item, `HistoryItem`]]:
Cada vez que a Pessoa viu um filme, com o dia, venha de onde vier: o diário do Letterboxd, o histórico do Trakt, o TV Time, o Simkl, um CSV, a Netflix, uma Sessão, o Já vi ou a Nota dados no app e o antigo Diário (que ele substitui, mapa #1740). Os Fatos de um filme no mesmo dia são uma vez só; o Fato que não diz o dia em que ela viu entra na vez daquele filme de antes dele, e o filme sem nenhum dia é uma vez "não lembro". A vez que tem outra antes do mesmo filme é uma Reprise. O Declarado, o Relato e a Nota da Pergunta par a par não são vezes. Ela vê todo o dela; os outros, o que o Perfil, o interruptor "Mostrar meu Diário no Perfil" (`showHistory`) e o "só eu" deixam (#1741, #1743). A página é `/diario`, em pôsteres por mês, com as vezes sem dia num grupo no fim, e o Perfil o mostra na seção dele. O código e os endereços de cada vez guardam o nome de antes, Histórico (#2983). Cada vez tem a página dela, `/u/<slug>/historico/<id>`, com Curtidas e comentários (#1747).
_Evitar_: histórico (o nome dele até o #2983), log, timeline

**Filmes vistos** [films, `SeenCounts.films`]:
Quantos filmes têm ao menos uma vez no Diário, cada um contado uma vez, com ou sem dia. É a contagem de Meu gosto, do Diário, do Perfil, das Estatísticas e do MCP (#2959, mapa #2937). O Já visto é mais largo: o filme que ela só declarou amar, ou escolheu num par a par, é Já visto para a Recomendação e não é Filme visto. A Série de TV fica em Séries vistas.
_Evitar_: Já vistos (na contagem), títulos vistos

**Vezes** [viewings, `SeenCounts.viewings`]:
Quantas vezes ela viu os Filmes vistos: as vezes de filme do Diário, uma por filme e dia, mais uma para cada filme sem nenhum dia. A vez de uma Série de TV não entra (#2959, mapa #2937).
_Evitar_: visualizações, sessões

**Séries vistas** [shows, `SeenCounts.shows`]:
Quantas Séries de TV têm uma vez no Diário (a Nota, o Já vi, um import) ou um Episódio visto, cada uma contada uma vez. Ficam sempre à parte de Filmes vistos e Vezes (#2959, mapa #2937).
_Evitar_: séries nos filmes

**Dia de import** [import day, `HistoryDay`]:
As vezes do Diário que um import (Letterboxd, Trakt, um CSV...) trouxe para um mesmo dia em que ela viu, com a página dele (`/u/<slug>/historico/<fonte>.<dia>`), as Curtidas e os comentários. Foi item do Feed até o Bloco do Feed (#2960). As vezes sem dia se juntam pelo dia em que entraram (#1747, mapa #1740).
_Evitar_: lote, importação

**Antigo Diário** [diary; entrada do antigo Diário [diary entry, `DiaryEntry`]]:
O registro, que a própria Pessoa fazia, de cada vez que viu um filme. Saiu (#1744): cada entrada virou uma vez do app no Diário, com o mesmo Fato (`diario:...`) e o mesmo Alvo (`diary:<id>`), e "diário" ficou só o nome da Fonte dela. O de hoje junta todas as Fontes.
_Evitar_: diário sozinho (é o de hoje), log

**Revisão** [rewatched, `rewatched`]:
A marca, numa vez do Diário (antes, numa entrada do antigo Diário), de que a Pessoa já tinha visto o filme antes. A revisão é uma entrada a mais, com o próprio Já visto; se as duas têm Nota, vale a mais recente, e a Evidência continua com uma linha só. Não é o Já vi, mas reveria [rewatch], que diz que ela veria de novo.
_Evitar_: rewatch (é o Já vi, mas reveria), reprise

**Resenha** [writeup, `writeup`]:
O texto que a Pessoa escreve sobre o filme numa vez do Diário (o Já vi ou a Nota com o texto; antes, a entrada do antigo Diário). Não é Evidência nem tem Força: o motor lê a Nota, não o texto.
_Evitar_: review (é o Tipo de Evidência de terceiros), crítica, comentário

**Spoiler** [spoiler, `spoiler`]:
A marca de que uma Resenha ou um Comentário público de Episódio conta o que acontece. O texto fica escondido até quem lê pedir para abrir. No Perfil de reprodução, ocultar spoilers [`hideSpoilers`] esconde a imagem, o nome e a sinopse de cada Episódio ainda não visto, até a Pessoa pedir para revelar aquele Episódio.

**Lista** [film list, `FilmList`]:
Uma coleção de filmes que a Pessoa monta e nomeia, numerada ou não, com uma nota de texto por filme, pública ou só dela. Copiar a Lista de outra Pessoa cria uma cópia privada que lembra de onde veio. Não é Evidência.
_Evitar_: watchlist (é a lista de para ver de um serviço), lista curada (é a do Criterion e dos festivais), coleção

**Seguir** [follow, `follow`; seguidores [followers]; quem ela segue [following]]:
Uma Pessoa passar a acompanhar o Perfil público de outra, sem pedir licença e sem que a outra a siga de volta. Só se segue um Perfil público, e só com a própria Conta.
_Evitar_: amizade, adicionar

**Convite de amizade** [friend invite, `FriendInvite`]:
O link, ou o QR dele, que uma Pessoa manda para que as duas passem a se Seguir. Abrir só mostra quem convida; Aceitar faz as duas seguirem, ou só quem aceita, se o Perfil dela continua fechado. Vale por 7 dias, para quantas pessoas ela quiser, até ela cancelar. Só um Perfil aberto convida (#3201).
_Evitar_: convite (sozinho é o Aviso da Sessão), pedido de amizade

**Feed** [feed, `feed`; item do Feed [feed item, `FeedItem`]]:
O que chega de quem a Pessoa segue: as vezes do Diário, no dia em que ela viu (#1746), as Listas públicas, no dia em que foram criadas ou mudaram pela última vez, e as Escolhas da Sessão, no dia da Sessão, das mais novas para as mais velhas; embaixo, os outros vistos dela, sem dia (#1677). Do que acontece numa Sessão, só entra o filme de cada um.
_Evitar_: timeline, mural

**Bloco do Feed** [feed block, `FeedBlock`]:
O que uma Pessoa viu perto, num item só do Feed: "Ana viu 12 filmes". É tudo que um import trouxe, ou o que ela viu numa semana. Tem página (`/u/<slug>/historico/<id>`), Curtidas e comentários. Uma vez sozinha não é Bloco (#2960).
_Evitar_: grupo (é o da Sessão), lote

**Já viu** [watched mark, `WatchedMark`]:
Um filme que uma Pessoa de Perfil público viu, com a Nota dela, na página `/u/<slug>/viu/<tconst>`, onde ele recebe Curtidas e comentários. Some com o Diário quando ela o esconde do Perfil (`showHistory`, #1743); antes, era a grade do Perfil, que o Diário substituiu (#1677, mapa #1676).
_Evitar_: histórico, atividade

**Escolha da Sessão** [session pick, `SessionPick`]:
No lado público, o filme de uma Sessão de que a Pessoa foi Presente (o Filme escolhido, ou o Hoje é este confirmado), no dia da Sessão: só ela e o filme, nunca os outros Presentes (#1677).

**Notícias** [film news, `filmNews`]:
As manchetes do The Guardian sobre um filme, cada uma com a foto da matéria, na página dele no site, no celular e na TV (#3850, #4537). Não são Evidência nem Fato: a Recomendação não as lê.

**Resenhas** [public writeups, `publicWriteups`]:
A aba de Amigos com as vezes públicas que têm Resenha, de qualquer Perfil público, não só de quem a Pessoa segue: primeiro as Populares da semana, pelas Curtidas e Comentários públicos dos últimos 7 dias, depois as mais novas. A resenha importada do Letterboxd não entra. A página de um título mostra as dele (`titleWriteups`), também para quem não tem Conta.
_Evitar_: críticas, reviews (review é o Tipo de Evidência de terceiros)

**Amigos que viram** [friends watched, `friendsWatched`]:
Na página de um filme, a vez mais recente do Diário com ele de cada Pessoa que quem olha segue, das que ela pode ver, com a média das Notas quando há duas ou mais. "Amigo" aqui é só quem ela segue, sem reciprocidade.
_Evitar_: amigos (fora deste bloco é Seguir)

**Curtida** [heart, `heart`]:
O coração que uma Pessoa dá a uma vez do Diário, a um filme do Já viu ou a uma Lista de outra.
_Evitar_: like, gostei (são Reações)

**Comentário público** [public comment, `PublicComment`]:
O que uma Pessoa escreve embaixo de uma vez do Diário, de um filme do Já viu, de uma Lista pública ou de um Episódio, que o Perfil mostra a quem pode vê-la. A autora do item também responde ali.
_Evitar_: comentário (é o que um Presente diz no Feedback), resposta

**Alvo** [target, `target`]:
Um item social nomeado por `<tipo>:<id>`: `diary:2026-11-20-1` (uma vez do Diário que foi uma entrada do antigo Diário), `list:0123456789` (uma Lista), `comment:2026-11-21-1` (um Comentário público), `profile:ana` (um Perfil), `seen:ana.tt0000001` (um filme do Já viu dela), `episode:tt9050701.1.2` (um Episódio por série, temporada e número, ou `episode:tt9050712` quando falta temporada ou número). A Curtida, o Comentário público, a Denúncia e o Oculto dizem do que tratam por ele.
_Evitar_: objeto, referência

**Denúncia** [flag, `flag`]:
O aviso que uma Pessoa manda aos admins sobre uma Resenha, uma Lista, um Comentário público ou um Perfil que fere as regras. Nomeia o alvo [target] (`profile:beto`) e um motivo de uma lista fixa (spam, assédio, ódio, conteúdo sexual, spoiler, direito autoral, outro), com texto. Fica aberta até um admin a dispensar ou ocultar o alvo (#603).
_Evitar_: relato (é o que o Dono diz do gosto de outra Pessoa), reclamação

**Bloqueio** [block, `block`]:
O que uma Pessoa faz para não ter mais contato com outra. Vale nos dois sentidos: nenhuma das duas vê o Perfil, o Diário, as Listas e os Comentários públicos da outra, nem a segue, curte ou comenta, e quem seguia a outra deixa de seguir.
_Evitar_: silenciar, veto (é sobre filmes)

**Oculto** [hidden, `hidden`]:
O que um admin tirou de vista depois de uma Denúncia ou por conta própria, um item ou o Perfil inteiro, com quem, quando e por quê. Some para todos, menos para quem o escreveu, que o vê com um aviso, e para os admins. O Perfil Oculto leva junto todos os itens dela (#603).
_Evitar_: apagado, removido

**Termos de uso** [terms, `TERMS`]:
As regras de quem usa o Finder, na página `/termos`, aberta sem login. Cada versão tem um número e a data em que passa a valer (`TERMS` em `packages/engine/src/people/terms.ts`, que `frontend/src/content/terms.ts` reexporta), para o aceite guardar qual versão a Pessoa aceitou (#2533).

**Reprodução liberada** [playback enabled, `household_playback`; a regra, `playbackGate`]:
A marca que um admin põe numa Casa, em Operações, para ela receber fontes de reprodução. Fica em `users.sqlite`, fora do documento da Casa, e só um admin a liga ou desliga. Casa sem ela não assiste, não baixa e não manda para a TV (#2610).
_Evitar_: Casa ativa, reprodução habilitada

**Falha** [failure, `Failure`]:
O que quebrou para quem usava o Finder, com um código do próprio cliente (`no_source`, `media_error_4`). Uma recusa que o Finder faz de propósito, como a de uma Casa sem reprodução liberada, não é falha (#2924). Um erro numa página ou no servidor também é (#2929), e no app também um Download que não termina e o app que fecha sozinho (#2935). Uma tela que demora também (#3167). Relatórios com o mesmo cliente, operação, código, motor do navegador e lugar no código são uma Falha só; o título e a Conta nunca entram nisso. A Falha guarda quantas vezes aconteceu, a primeira e a última versão e o estado, sem dado de ninguém, e fica depois que os relatórios somem (#2927). Guarda também se o próprio servidor ou uma Conta já a relatou [`vouched`], ou se só veio de quem não tem nome (#2923).

**Tela lenta** [slow screen, `slow`]:
O código da Falha de uma tela ou lista que não ficou pronta em 3 segundos, contados de quando a pessoa a pediu. A operação é `page`, e o relatório leva a rota, com o nome dos parâmetros, e quanto demorou [`took`]. Da leitura mais demorada, ele diz também o tempo até a resposta [`answer`], quanto disso foi espera pelo servidor ocupado [`serverWait`] e quanto foi trabalho dele [`server`], e o que a tela levou depois dela [`after`], cada um só quando se sabe (#4867). O que passou antes de pedir a própria página, como um redirecionamento [`redirect`], fica fora da resposta (#5288). Sai um por abertura [opening], quando a tela abre ou a pessoa desiste dela. O tempo com a página escondida ou sem conexão não conta. A mesma rota no mesmo cliente é uma Falha só. Reprodução, Download, import e gravar uma mudança nunca a geram (#3167).

**Fim da troca** [pick ending, `PickEnding`, `ending`]:
Como terminou uma troca em Qualidade, Voz ou Fonte que não achou fonte (`no_source`). Veio o próprio arquivo do filme [`same_file`], a qualidade achada não toma o lugar do filme [`not_better`], a fonte saiu da lista [`left_list`], as fontes no idioma acabaram [`no_language`] ou nada que abra foi achado [`nothing_found`]. Vai no Relatório de falha e não separa Falhas (#4866).

**Fim da reprodução** [play end, `playEnd`]:
Como terminou uma reprodução no player do site quando o último arquivo falhou e não havia outro: o código e o status da última resposta, ou só `no_source` quando a lista acabou no navegador. O código da Falha continua o do arquivo, e este vai ao lado dele no Relatório de falha, sem separar Falhas (#5287). É outra coisa que o Fim da troca [`ending`], que é de uma troca com o filme na tela.

**Arquivo deixado antes da imagem** [left file, `LeftFile`, `left_file`]:
O arquivo que começou a abrir e saiu antes de mostrar a imagem. É um dos Últimos passos do Relatório de falha e diz o motivo, de uma lista fixa, e quanto tempo o arquivo teve (#5013). O que falhou depois da imagem não é um.

**Arquivo deixado por último** [set-aside file, `SetAsideFiles`]:
O arquivo que o app ou o navegador abriu e que não tinha o idioma pedido. O aparelho guarda o id dele e o idioma, e as próximas reproduções que pedem esse idioma só o tentam quando nenhum outro sobra (#4865, #4891). Não é o que faltou para repetir uma Falha [`lacking`].
_Evitar_: arquivo lembrado, arquivo ruim, lista negra

**Travada** [stutter, `Stutter`]:
O filme que não corre liso, mesmo quando o player se recupera sozinho. São duas Falhas: a pausa para carregar [`media_paused`], em que o filme para e depois segue, e a imagem que trava [`picture_stutter`], em que ele segue e os quadros se perdem ou congelam. A abertura e um pulo não contam. O relatório diz quantas vezes, quanto tempo e quantos quadros (#4057) e, da primeira pausa, quando foi, o que veio antes dela, quanto filme estava guardado e com que velocidade ele chegava (#5290). A parada em que o player age continua sendo `media_stalled`.
_Evitar_: lag, engasgo

**Fora do pedido** [missed preference, `Missed`]:
A reprodução que não ficou como a pessoa pediu: abaixo da qualidade [`missed_quality`] ou em outro idioma [`missed_audio`]. O relatório diz o que ela pediu, a maior qualidade encontrada e a maior no idioma dela (#4057). Um arquivo que ela mesma escolheu nunca é. Se o arquivo prometia o idioma e não tocou nele, é `wrong_audio`.

**Estado da falha** [failure state, `FailureState`]:
Em que pé a Falha está: Nova [`new`], Em análise [`investigating`], Corrigida numa versão [`fixed`], Não deu para repetir [`not_repeated`], Ignorada [`ignored`] ou Voltou [`returned`], que é a corrigida que falhou de novo numa versão posterior à da correção (#2927). O que faltou para repetir, ou a decisão do Dono que ela espera, fica junto [`lacking`, `FailureLack`] (#2933).

**Relatório de falha** [failure report, `FailureReport`]:
O que o servidor guarda de uma Falha para que se possa repeti-la: a Conta, o título, o arquivo, a versão, o navegador ou aparelho e os Últimos passos. Só tem os campos de uma lista fixa, nunca chave, senha, cookie, link de vídeo nem endereço IP. O de um Perfil infantil e o de quem não tem Conta saem sem nome, e nada distingue um do outro. Só um admin o lê, em Operações, e ele some depois de 30 dias (#2923).
_Evitar_: Relato (é o que a Pessoa disse de um filme), Denúncia, log

**Relatar problema** [report by the button, `ReportProblem`]:
O botão que manda um Relatório de falha quando a pessoa quer, com um texto e uma imagem se ela quiser. Serve para o que não dá erro, como a legenda fora de tempo. Sem uma falha na tela, o código é `reported` e a Falha se chama "Problema relatado" (#2928).
_Evitar_: Relato, feedback, suporte

**Faixa da Política** [failure notice, `FailureNotice`]:
A faixa que conta, uma vez, a uma Conta de antes da versão 3 da Política de privacidade que o Finder passou a mandar Relatórios de falha. Nenhum relatório automático sai pela Conta antes de a faixa aparecer na tela dela; fechar a faixa não é aceite (#2925).
_Evitar_: aviso (é o push), aceite

**Últimos passos** [failure steps, `FailureStep`]:
O que o player ou a página fez logo antes da Falha, do mais antigo ao mais novo, cada um com o tempo que faltava para ela.

**Velocidade das páginas** [page speed, `PageSpeed`]:
Quanto a página que o navegador abriu demorou para mostrar o conteúdo principal [`content`] e para responder aos primeiros toques [`answer`]. O site manda só isso, o tipo da página [page, `SpeedPage`] e se é um celular ou um computador [device, `SpeedDevice`]. O servidor guarda contagens por dia, por 30 dias, sem nada que diga de quem são, e um admin as lê em Operações: a metade [`median`] e a cauda lenta [`slow`], que 1 em cada 10 passa (#3484). Não é a Tela lenta, que é uma Falha e tem relatório.
_Evitar_: performance, métrica, analytics

**Velocidade da rede** [network speed, `networkSpeed`]:
Quantos bytes por segundo a rede em que o aparelho está costuma entregar, medidos pelo próprio aparelho quando a rede foi o limite. Vai com a busca como um número só, sem dizer qual é a rede, e põe os arquivos que cabem nela antes dos pesados demais (#5448).
_Evitar_: banda, conexão

**Termos de reprodução** [playback terms, `PLAYBACK_TERMS`]:
O aviso curto que quem assiste aceita antes da primeira reprodução numa Casa liberada: responde pelo que assiste e só reproduz o que tem direito de assistir. Cada perfil que assiste precisa do aceite, na Conta que responde por ele. A Conta guarda a versão aceita e o dia; uma versão nova pede outro aceite (#2611).

## Sessão

**Cinema** [cinema, `Cinema`]:
O local de exibição, com uma ou mais salas. Em Cinemas, a Programação [cinema schedule, `CinemaSchedule`] reúne os horários publicados pelo shopping, inclusive os filmes fora do Catálogo (#4393). Se a leitura do Mooca Plaza falhar, vale a programação pública do mesmo cinema na Ingresso.com (#4663).

**Ponto de partida** [trip origin, `TripOrigin`]:
A localização atual ou um endereço escolhido na busca de Cinemas. O Raio [`radius`] em quilômetros inclui o limite em linha reta. Um Cinema favorito [`favoriteCinema`] do Dono além desse limite aparece em separado (#4394).

**Característica de cinema** [cinema feature, `CinemaFeature`]:
Um atributo do idioma, formato, sala ou assento. O Dono pode exigir [`required`], preferir [`preferred`], deixar indiferente [`indifferent`] ou excluir [`excluded`]. D-BOX é do assento, mesmo quando anunciado para a sala (#4395).

**Bloco de assentos** [seat block, `SeatBlock`]:
Assentos disponíveis e contíguos na mesma fileira física, sem corredor ou espaço entre eles. O Mapa de assentos [seat map, `SeatMap`] conta as fileiras a partir da tela, começando em 1. A fileira mínima [`minimumRow`] vale inclusive e o número de pessoas [`partySize`] vale só para a busca (#4396).

**Sessão de cinema** [showtime, `Showtime`]:
Uma exibição de um filme em uma sala de um Cinema, com data e hora locais. Pode estar em pré-venda [`preSale`]. Não é a Sessão de Recomendação. Um horário publicado não confirma assentos disponíveis (#4393).

**Sessão** [session, `Session`]:
Um encontro para ver um filme. Nasce no pedido do Dono, guarda os Presentes, o contexto, a Recomendação e o Filme escolhido, e fecha quando o Feedback é registrado. Sessão sem Feedback fica aberta.
_Evitar_: pedido, noite, rolê

**Sessão excluída** [deleted session, `deletedOn`; Manter o gosto [keep taste, `keep_taste`, `keepTaste`]; Apagar tudo [erase, `erase`]]:
Sessão que saiu da lista, da Satisfação e do Histórico de apostas. Só um Dono entre os Presentes a exclui. Com Fatos da Sessão, ele escolhe entre Manter o gosto e Apagar tudo. Manter o gosto deixa o arquivo com `deleted_on`, e os Fatos que guardam o gosto continuam valendo com a Sessão como Fonte. Apagar tudo tira o arquivo, os Fatos da Sessão e o Já visto e o Declarado marcados no Cartaz, e deixa no lugar do arquivo o marcador `<id>.deleted`, que reserva o ID. O Link da Sessão avisa da exclusão nos dois casos (#370).

**Link da Sessão** [session link, `sessionLink`]:
O endereço que o Dono da Sessão compartilha com os Presentes. Cada Presente se identifica pelo nome e pode participar enquanto a Sessão estiver aberta, sem login. O link dá acesso aos filmes da versão atual e às interações da Sessão, sem expor o gosto das Pessoas, nem o de quem tem Perfil público (#180, mapa #459).

**Código da Sessão** [join code, `join_code`, `joinCode`, `sessionByCode`]:
Seis letras e números de uma Sessão aberta, que se digitam em `/participar` no lugar do Link da Sessão (numa TV, num celular emprestado) e levam a ele. Sem letras que se confundem (I, L, O, 0, 1), sem diferença de maiúscula, único entre as Sessões abertas. A Sessão contada ou excluída o libera (#646).

**Convidado do link** [guest, `guests`, `joinSession`]:
Quem entrou na Sessão pelo "Não estou na lista" do Link da Sessão: deu o nome, virou Pessoa no filmes-dados e Presente da Sessão, que é refeita com ela. A Sessão guarda o slug dela em `guests:`. Só ela, enquanto a Sessão está aberta e ela continua entre os Presentes, traz o próprio Letterboxd ou Trakt pelo link, sem o sim do Dono; o Dono pode tirá-la dos Presentes depois (#399).

**Presentes** [attendees, `attendees`]:
As Pessoas de uma Sessão. Cada Sessão tem os seus Presentes; uma Sessão pode começar de uma Casa, que os traz preenchidos, e o Dono tira ou põe quem quiser (#489).
_Evitar_: grupo, turma

**Casa** [household, `Household`; `household:` na Sessão, `defaults:` dos padrões]:
Um grupo de Pessoas com nome que dura entre as Sessões, como "Casa da Iara" ou "Amigos do vôlei". Uma Pessoa pode estar em várias. Qualquer Dono que é membro a cuida (nome, membros, Serviços, padrões); quem não é membro não a vê; o último Dono não sai, e excluir a Casa guarda as Sessões dela (#485). Os padrões dela são os campos de um Programa e enchem a Sessão nova como um, e o pedido vence (#489). Numa Sessão da Casa, a Satisfação só conta as Sessões dela (#492).
_Evitar_: grupo, turma, família

**Pareamento da TV** [TV pairing, `tvPairing`]:
Quem está na Casa confirma em `/tv` o código que a TV mostra: um Dono membro, que escolhe a Casa, ou um navegador que entrou com a senha dela, para essa Casa (#4068). O QR abre a página com o código preenchido (#1810).

**Página da TV** [TV page, `tvPage`, `web-tv`]:
A página que o navegador da própria TV abre em `/tv` quando ninguém entrou nele, nem com a senha de uma Casa, e o endereço não traz um código. Mostra o QR do Pareamento da TV e, depois de conectada, espera um título e o toca no perfil de quem mandou (#4025), convertido pelo debrid se a TV não abre o arquivo (#4026). A TV conta como receptor e aparece em Aparelhos como "Navegador da TV <marca>" (#4024).
_Evitar_: app da TV, site da TV

**Receptor do Chromecast** [Cast receiver, `castTv`, `chromecast`]:
A página em `/receptor` que o Chromecast abre quando alguém escolhe Transmitir no site: a Página da TV com o canal do Google Cast no lugar do Pareamento. Só existe com `FILMES_CAST_RECEIVER` (#4029).
_Evitar_: app do Chromecast, TV pareada

**Página de transmitir** [cast page, `CastPage`, `castPath`]:
A página em `/transmitir` que o app do celular abre no Chrome quando alguém escolhe Transmitir no player: o mesmo título, no mesmo ponto, com um botão que o manda ao Chromecast. Depois ela vira o controle. Só existe com o Receptor do Chromecast (#4030).
_Evitar_: página do Chromecast, receptor

**Permissão de transmissão** [Cast grant, `cast_grants`]:
O que o Receptor do Chromecast recebe em troca de um código de uso único: tocar um título, numa Casa, por um perfil. Acaba com a transmissão, com o login que a criou ou em 6 horas (#4029).
_Evitar_: token do Chromecast, pareamento

**Finder na sua TV** [TV guide, `tvGuide`]:
O guia em `/na-tv` que pergunta qual é a TV e mostra o caminho que funciona nela (#4021). Com nenhuma TV aberta, é também uma linha de Opções no player [`guide`] (#4027).
_Evitar_: tutorial da TV

**Tipo de TV** [TV kind, `TvKind`]:
Uma TV pelo caminho que o Finder tem nela: Fire OS, Vega OS, Android TV ou Google TV, Samsung ou LG de 2020 em diante, Chromecast sem Google TV, e outra (#4021).
_Evitar_: modelo da TV, marca

**Em teste** [`inTesting`; no motor, `proven_tv_kinds`]:
O que Finder na sua TV diz de um Tipo de TV em que ninguém assistiu ainda a um título inteiro pelo caminho que o guia dá. Sai sozinho e para sempre com o primeiro (#4028).
_Evitar_: beta, experimental

**Controle remoto** [controller, `Controller`]:
Um celular ou navegador que comanda a TV de uma Casa enquanto o Finder está aberto nela. Os dois conectam por Conectar celular e agem como o controle da própria TV: o PIN de um perfil continua a ser pedido nela (#3035, #3040). O que toca na TV para os Presentes é a exibição [viewing, `viewing`], e ela acaba quando o player fecha ou um deles sai da Casa. A TV que recebe os comandos é o receptor [target, `target`].

**Conectar celular** [`invite`, `claim`]:
A TV mostra um QR com um código de um uso só, que vence em minutos. O celular da mesma Casa que o lê [claim, `claim`] vira um controle remoto dela, sem aprovação na TV (#3034). No site, a pessoa digita o código em Controlar TV, em Aparelhos, nos Ajustes técnicos da Casa (#3040).
_Evitar_: parear o celular, Receber do celular

**Controle lembrado** [remembered remote, `RememberedRemote`, `remotes`]:
Um celular que leu o QR de Conectar celular e que a TV aceita de novo sem outra leitura, até alguém o remover em "Controles conectados", o celular ou a TV sair da Casa, ou quem leu o QR deixar de ser membro. Vale para uma Casa (#3035). Um navegador também: cada login dele no site é um controle lembrado [`isBrowserRemote`], que sair do site encerra (#3040); no que entrou com a senha da Casa, cada entrada é um, que sair da Casa encerra (#4068).
_Evitar_: celular pareado, controle aprovado

**Face do controle** [remote face, `RemoteFace`]:
O que o controle remoto mostra: o player [`player`], com a imagem e os botões do que a TV toca, ou o controle completo [`keys`], com as setas, o OK e o volume. Num computador largo, o site mostra as duas (#3764).
_Evitar_: modo do controle, aba

**Painel no controle** [remote panel, `RemotePanel`, `PanelFrame`]:
Um painel do player da TV aberto no controle remoto: Voz, Legenda, Qualidade, Episódios, Detalhes ou Opções. O controle o pede pelo nome, e a TV responde com as linhas do próprio player e uma amostra [`sample`], que diz de que linhas são os números. Uma linha de amostra antiga é recusada, e a TV manda o painel de novo (#3765).
_Evitar_: lista do controle, menu remoto

**Assistir na TV** [`watchOnTv`, `SendToTv`, `sending`; no app, `sender`]:
O título vai da página dele, no celular ou no site, para uma TV, sem tocar aqui antes. Se o Finder está fechado nela, o celular ou o Motor do filmes o abre. A TV começa de onde o servidor sabe (#3037, #4023, #4937).
_Evitar_: transmitir, espelhar

**Ver na TV** [`handToTv`, `HandToTv`, `toTv`]:
O título que toca neste aparelho continua numa TV, do ponto em que está. O filme para aqui enquanto a TV decide, e este player só fecha quando ela aceita [accepted, `accepted`] (#3768).
_Evitar_: transmitir, espelhar

**Ver aqui** [`here`, `watchHere`, `fromTv`]:
O título que toca na TV continua no player do aparelho que a controla, do mesmo ponto. A TV toca até a imagem aparecer no aparelho; então guarda o ponto e larga o título [let go, `letGo`] (#3767). É o contrário de Ver na TV.
_Evitar_: puxar da TV, transferir para o celular

**Controle da TV toda** [whole TV, `WholeTv`, `wholeTv`]:
O controle remoto do celular fora do Finder: o início da TV, os outros apps e desligar, pelo protocolo do controle remoto do Google na rede local. Cada celular configura a TV uma vez [setup, `TvSetups`], com o código do Google que ela mostra. O caminho de uma tecla [path, `tvPath`] é o do Finder enquanto ele está aberto na TV, e o do Google fora dele (#3145).
_Evitar_: controle do Google, pareamento do Google

**Chamado da TV** [TV call, `tvCall`; na TV, `called`]:
O pedido do celular para o Finder abrir numa TV em que ele está fechado. Leva um código do servidor que vale uma vez e por 60 segundos. O Finder da TV devolve o código, e só isso diz ao celular qual TV da Casa ele abriu [tie, `tie`]: nunca o nome (#4924).
_Evitar_: convite (é o de Conectar celular), pareamento

**QR do Finder** [Finder QR, `FinderQr`]:
Um endereço do próprio site que o Finder põe num QR: o do Pareamento da TV (`tv`), o de Conectar celular (`control`), o da autorização de administração (`admin`) e o Link da Sessão (`session`). O leitor do app recusa qualquer outro (#3034).

**TV pareada** [TV device, `TvDevice`, `deviceToken`]:
Uma instalação do Finder TV ligada a uma Casa por um token revogável. Os perfis da TV [`tvProfiles`] são os membros atuais da Casa, cada um com o perfil de áudio e legenda dele (#1811). Qualquer Dono membro pode desconectar a TV (#1810).

**Entrada pessoal** [personal sign-in, `personal`: `personalRequest`, `personalClient`, os tipos `Personal*`; `FINDER_SCOPE`]:
O celular Android entrando com a Conta da própria Pessoa, pelo mesmo Google do site, ao lado do pareamento com a Casa. Dá ao app o Perfil, o Diário e as outras partes pessoais do site, com as mesmas regras de quem vê o quê, e nada além disso: não é o MCP nem a sessão do navegador. Os outros perfis da Casa abrem as mesmas páginas sem ela, com o acesso da Casa; ela é o que abre a Conta, os dados e a senha da Casa (#3671). A TV nunca entra assim (#2102).
_Evitar_: login do aparelho, conta do celular

**Serviço** [streaming service, `StreamingService`]:
Um serviço de streaming do Brasil, como vem nos dados da JustWatch pelo TMDB (Netflix, Max, Globoplay), que uma Casa diz ter. Fica gravado na Casa e é o que o Só o que temos lê (#494).
_Evitar_: plataforma, assinatura, provedor

**Quem escolhe** [chooser, `chooser`]:
O Presente indicado pelo grupo para usar sua Posição de reprodução e seu Perfil de reprodução. Ao receber um filme do celular, a TV mantém a escolha feita nela.

**Acertar o corte** [cut game, `CutGame`]:
Jogo opcional durante a abertura do vídeo, no app e na web. Ele espera parado: o primeiro toque numa parte vazia da tela, OK na TV, ou um clique ou Espaço na web o começa e não conta como tentativa (#3181). Os seguintes marcam o corte. A tentativa acerta quando o marcador está dentro do alvo (#2257). Cada acerto aumenta a Sequência, acelera o marcador e estreita o alvo, até um piso; um erro zera a Sequência e volta à velocidade e ao alvo do começo. O Recorde fica no aparelho. O mesmo jogo segue até o primeiro quadro, também quando a fonte muda (#3237, #3238). Com as animações desligadas, o jogo não aparece (#2721).

**Posição de reprodução** [playback position, `playbackPosition`]:
O ponto em milissegundos em que uma Pessoa parou um filme ou um Episódio na Casa. Retomar dali não marca o título como visto. Continuar assistindo mostra as posições em aberto, independentemente das Assistidas. Cada atualização, inclusive a conclusão, avança a revisão da Pessoa naquele filme ou Série de TV. Na série, cada Episódio, pelo ID do IMDb, guarda a sua (#3993); Continuar assistindo mostra a do último que ela viu, e a revisão vale para a série inteira.

**Remover de Continuar assistindo** [hide progress, `hiddenProgress`]:
Ocultar uma obra no Início da Pessoa até ela voltar a assistir ou marcar outro Episódio. A obra fica em Para ver com todas as posições, marcações e listas preservadas (#5188).

**Marca da barra** [mark, `mark`]:
O ponto do filme em que a Pessoa estava quando começou a procurar outro na barra do player. Aparece na barra até ela soltar ou, na TV, enquanto as setas andam: um ponto pequeno, no site (#3942) e no app (#3943). Um arrasto que termina nela não pula (#3762).
_Evitar_: Posição de reprodução, que é o ponto salvo na Casa

**Evento de reprodução** [playback event, `PlaybackEvent`, `playbackEvents`]:
Uma pausa, conclusão ou Nota registrada no aparelho para uma Pessoa. O identificador acompanha o evento até o Finder confirmar que o recebeu, mesmo que o aparelho fique dias sem conexão.

**Para ver** [to watch, `toWatch`; situação [situation: começado `started`, minha lista `list`, pausada `paused`, larguei `left`]]:
O que falta uma Pessoa ver, numa grade só: a Watchlist dela sem o Já visto e o que ela começou, mesmo que tenha tirado de Continuar assistindo, cada título uma vez. O que está nos dois conta como começado. Uma Série de TV da lista fica enquanto há um Episódio para continuar. As pausadas e as que ela largou têm cada uma a sua situação, e só aparecem ali (#4190). O que ela já terminou é do Diário (#3539). É uma página própria, em `/para-ver` no site, aberta de Você no site e no celular e do menu na TV (#3671). Não é a Coleção, que é o que uma Casa tem, nem os Downloads, que no código do aplicativo são `library`.
_Evitar_: biblioteca (o nome de antes, #3539), pendentes, salvos

**Download** [download, `Download`]:
Uma cópia local de um título para uma Pessoa assistir sem internet em um aparelho compatível, fora do cache temporário.

**Fonte de reprodução** [playback source, `PlaybackSource`]:
Uma opção de mídia autorizada para um filme ou episódio de uma Casa. O Finder resolve uma opção por vez e entrega ao aparelho o link direto para reproduzir.

**Fonte lenta** [slow file, `SlowFileWatch`]:
A Fonte de reprodução cujo vídeo chega mais devagar do que toca, e que por isso pararia o filme. Dá lugar a outra da mesma qualidade antes de parar (#4998).

**Cartão da Fonte** [source card, `SourceCard`]:
O que se diz de uma Fonte de reprodução em duas linhas: qualidade, HDR e tamanho; depois idiomas, "Dublado" e canais. É cada linha da lista de Fontes (#3645) e o "Em reprodução" de Detalhes, onde um Download também tem o seu (#3760, #3761). O número, o codec, os add-ons e o nome do arquivo ficam em "Dados técnicos", em Detalhes.

**Direct HTTP** [Direct HTTP, `DirectHttp`, `direct`]:
Uma Fonte de reprodução que um add-on já entrega como endereço `https://`, sem torrent nem debrid. O servidor confere o link antes de entregá-lo ao aparelho (#3602).
_Evitar_: link direto (na interface), HTTP stream

**Proxy de vídeo** [video proxy, `issueVideo`, `streamVideo`; no player [`proxy`]]:
O caminho do próprio Finder por onde a página lê um arquivo que o servidor de origem não deixa nenhuma página ler. O servidor repassa os trechos pedidos sem guardar nem converter nada, e a página só conhece uma senha que vale para aquela Conta ou Casa, nunca o endereço de origem. Vale para o TorBox e o Direct HTTP, só depois que a leitura direta é recusada (#3619), e para o Real-Debrid, só depois que o conversor dele também falha (#3620) ou passa 7 segundos sem mandar nada (#5751).
_Evitar_: remux (é do Motor), conversor (é do Real-Debrid)

**Conversor** [converter, `converted`; estado [`converterIsDown`, `ConverterVerdict`]]:
O serviço do Real-Debrid que entrega um arquivo em H.264 e AAC, na faixa de áudio pedida, para quem não consegue abrir ou ler o arquivo: o site sem o Motor nem a Extensão, a página da TV e o Chromecast (#2879, #4026). O servidor sabe se ele funciona agora, para todas as Casas, e põe as fontes em ordem por isso (#4917). Um arquivo que ele falhou, conferido pelo servidor, vai para o fim por 1 hora [`converterFailedFile`] (#4918).
_Evitar_: transcodificador, remux (é do Motor)

**Qualidade escolhida** [picked quality, `exactQuality`]:
A Qualidade exata que a Pessoa escolheu no player para um título: as fontes dela vêm primeiro, depois a qualidade de baixo. Fica guardada no aparelho, por perfil e título, até ela voltar para Automática. A Qualidade do perfil é só um limite e não conta como escolhida (#3240, #3652). Ela é procurada toda no idioma pedido antes de outro (#4669). [`anyAudio`] diz que ela a escolheu nesta mesma reprodução, e [`marksAudio`] que o cliente diz em `audio` o idioma de uma linha "só em", que vale só nela. Um app antigo manda só `pickedQuality`: a maior até o limite vem primeiro.
_Evitar_: qualidade preferida

**Prova da qualidade** [quality proof, `QualityProof`; cópia esgotada [`spent`]]:
O que esta reprodução sabe de cada qualidade da lista de Qualidade: "já tocou" [`played`], quando a imagem dela apareceu; "preparando" [`preparing`], quando o Serviço de debrid ainda prepara todas as cópias que sobram; e "a confirmar" [`announced`], quando só o anúncio das fontes diz que ela existe. Uma cópia recusada ou que não abriu está esgotada, e a qualidade sai da lista com a última cópia dela. Vale para um título ou Episódio e nada é procurado para saber (#4672).
_Evitar_: qualidade verificada

**Escolha no player** [player pick, `PlayerPick`]:
O que a Pessoa pede em Qualidade, Voz ou Fonte com um filme tocando, quando está em outro arquivo. Começa no toque e acaba quando o arquivo novo toca, quando nada abre ou quando ela toca no que já toca; até lá o filme de antes continua. Uma voz do próprio arquivo muda na hora e não é uma (#3914).
_Evitar_: troca pendente

**Via** [route, `PlaybackRoute`: debrid `debrid`, pares do aparelho `torrent`]:
Por onde um arquivo chega ao aparelho: pelo Serviço de debrid da Casa ou pelos pares que o próprio aparelho alcança (o motor do app, o Motor do filmes ou os pares WebRTC do navegador). Um link Direct HTTP não tem via: o endereço vem do add-on, sem debrid nem pares (#3602). Quem assiste nunca vê a via; a ordem das fontes e o histórico anônimo a usam (#2578, mapa #2567).

**Fonte independente** [independent source, `independent`]:
Uma Fonte de reprodução que o aparelho toca sozinho, pela via dos pares dele, sem passar pelo debrid da Casa. Com o Real-Debrid ligado, ela concorre com o debrid pela melhor via; um arquivo que o debrid já guarda, com 1080p ou mais, vem antes de uma qualidade maior (#3240). Sem debrid, os pares são a única via (#2568, #2578). Um link Direct HTTP também dispensa o debrid, mas não é uma Fonte independente: não usa os pares e vem antes deles (#3602). `directOrPeerFile` escolhe entre os dois.
_Evitar_: fonte P2P, torrent (na interface)

**Histórico anônimo** [playback aggregates, `playbackAggregates`, `aggregates`; desfecho [`PlaybackOutcome`]; contexto [`PlaybackContext`]]:
As contagens que o servidor guarda, em memória, de como os arquivos de cada provedor tocaram: tentativas, sucessos e tempo até o primeiro quadro, por provedor, Via, classe do aparelho, tipo de rede e dia, dos últimos 14 dias. Nunca guarda o título, o arquivo, o link, o IP, a Conta, a Casa, o perfil nem o aparelho. Desempata fontes equivalentes na ordem (#2576, mapa #2567).

**Etapas da reprodução** [playback stages, `playbackStages`, `PLAY_STAGES`; no player [`playTimer`, `PlayStages`]]:
Quanto tempo leva cada parte da espera entre o toque e o primeiro quadro: no servidor, cada add-on, a contagem de seeds e o Real-Debrid; no player, lista, primeiro par, primeiros bytes, player pronto e primeiro quadro, ou a falha, ou a desistência dela antes dele. O servidor guarda só contagens por faixa de tempo, com as mesmas proibições do Histórico anônimo, e o operador lê as medianas com `data:playback` (#3236).

**Linha do tempo da reprodução** [playback timeline, `PlaybackTimeline`]:
Observações de uma reprodução até a saída, pelo código aleatório do Início. A ordem é a de observação em cada aparelho. Os tempos contam da intenção local e as etapas podem se sobrepor. Só a reprodução conhece os números que representam os arquivos (#6265).

**Reprodução interrompida** [cut off play, `cutOff`]:
A que o app Android, uma aba do site ou a página da TV deixou sem fim porque fechou de repente. Quem conta é a abertura seguinte, sem dizer quando foi (#6308, #6328). Uma Linha do tempo sem fim e sem esse aviso pode ser de uma reprodução ainda aberta.

**Reprodução sem notícia** [silent play, `silent`]:
A que não tem fim, não foi contada como interrompida e cujo player passou uns 5 minutos sem mandar relatório. Não prova que foi interrompida: o aparelho pode estar suspenso ou sem rede, e um relatório novo a tira desse estado. No Chromecast é o máximo que se sabe (#6328).

**Início da reprodução** [playback start, `playback-start.ts`, `StartEvent`, `startOutcome`; no Chromecast, `castStartOutcome`]:
Uma única espera por um filme ou episódio, contada num relógio só: da intenção [`StartTrigger`: a escolha da TV, Assistir, Continuar, a confirmação de um arquivo, o fim da contagem do próximo episódio, o toque que a pula ou pedir de novo, no mesmo player, o título que falhou ali] até a imagem andar com o som tocando [onset], mais os 10 segundos seguintes. Trocar de arquivo, tentar de novo ou tocar em Assistir outra vez durante a espera não abre outro. Passa [`passed`] quem começa em até 8 segundos e não para nos 10 seguintes; perde [`missed`], uma vez só, quem demora, falha, é cancelado na espera ou para. As Etapas da reprodução se sobrepõem e nunca se somam para dar o tempo dele (#4324, spec #4323). O player conta cada um ao servidor num relatório [`StartReport`, `tellStart`], que tem sempre o início inteiro até ali; o que o servidor guarda é uma linha sem dono [`KeptStart`], e o operador lê os últimos 100 conclusivos de cada modo com `data:starts` [`lastStarts`] (#4329).
_Evitar_: tentativa, que é cada arquivo tentado dentro de um início (`playbackAttempt`)

**Abertura** [opening, `PLAY_OPENINGS`: início `start`, retomada `resume`, reabertura `reopen`]:
Como a pessoa abriu a reprodução, pelo primeiro gesto do Início. A resposta a uma pergunta do player não muda a Abertura. Reabertura é pedir de novo, no mesmo player, o título que falhou ali; abrir o título outra vez pela página dele é início ou retomada (#6270).

**Coorte de reprodução** [playback cohort, `playbackCohort`]:
Os Inícios da reprodução de semanas UTC inteiras, somados por modo, versão, rota e Abertura. Um grupo pequeno dá lugar a um maior, e a resposta nomeia os filtros que soltou. Os controles são contados à parte, e as cópias próprias ficam fora (#6270, ADR 0010).
_Evitar_: segmento

**Início inconclusivo** [inconclusive start, `inconclusive`]:
O Início da reprodução que não prova nem que passou nem que perdeu: a pessoa pausou, pulou, trocou algo ou saiu durante os 10 segundos, ou o aparelho não conseguiu medir [`unmeasured`]. Guarda o tempo até começar, fica fora dos 100 conclusivos e aparece à parte. Nunca apaga uma perda já vista (#4324, spec #4323).

**Modo de reprodução** [playback mode, `PLAYBACK_MODES`: Chromecast `cast`, Fire TV `fire-tv`, Android TV `android-tv`, navegador da TV `tv-browser`, celular `phone`, computador `computer`]:
Onde o filme toca, para contar os Inícios da reprodução em separado. O que vai para o Chromecast é sempre `cast`, seja qual for o aparelho que mandou. O tablet conta como celular (#4324, spec #4323).

**Contagem das retomadas** [resume count, `resumeCount`]:
Por que uma retomada automática numa TV (navegador ou Chromecast) ficou no primeiro arquivo da lista ou foi para uma cópia equivalente, e o que faltava às outras. São só palavras de listas fixas e números por dia, ao lado das Etapas da reprodução e com as mesmas proibições; o operador as lê com `data:playback` (#4962).

**Contagem das conversões** [conversion count, `conversionCount`, `recordConversion`]:
Quanto tempo o conversor do debrid levou para dar o primeiro trecho de um filme numa TV (navegador ou Chromecast), ou como a espera acabou, e se outra cópia já podia ser convertida. São só palavras de listas fixas e faixas de tempo por dia, ao lado das Etapas da reprodução e com as mesmas proibições; o operador as lê com `data:playback` (#4758).

**Faixas do arquivo** [file tracks, `FileTracks`]:
As faixas de áudio de um arquivo, na ordem dele, cada uma com idioma, codec, canais e se é comentário ou audiodescrição, e o codec e o tamanho da imagem. O servidor as aprende quando a reprodução de qualquer cliente (o app no celular e na TV, o site, a página da TV e o Chromecast) abre um arquivo de um Serviço de debrid: lê até 256 KB do começo dele e, se isso não basta, usa a lista do Real-Debrid, quando é ele que abre. O que o cliente diz das faixas não entra (#5010). O idioma que o arquivo não declara é desconhecido, nunca inglês. Valem por arquivo, para todas as Casas, e não guardam Pessoa, Casa, título, link nem hora (#3314, spec #3110). As de um MKV de Direct HTTP saem do começo do arquivo antes de ele tocar e ficam só na memória, por 2 horas (#3661); as de uma lista HLS são as que ela declara (#3662).

**Idioma não declarado** [unstated language, `unstatedAudio`, `isUnstated`]:
O de uma Fonte de reprodução cujo anúncio não diz idioma nenhum, quando o título não é em inglês e o pedido também não. Só as Faixas do arquivo dizem qual é, e o servidor as lê antes de tocar. Até lá, a fonte vem depois das que declaram o idioma pedido na mesma qualidade, e antes das de qualidade menor. Num título em inglês, ou de idioma original desconhecido, o mesmo anúncio conta como inglês, por suposição [`assumedAudio`] (#3778).

**Arquivo autossuficiente** [self-sufficient file, `selfSufficient`]:
Um arquivo que toca sozinho no site, no idioma pedido, sem o Conversor, o Motor nem o app: o navegador abre o link do Serviço de debrid, a primeira faixa de áudio é comprovadamente do idioma, ele decodifica essa faixa e a imagem, e a imagem tem 720p ou mais. Depende do navegador e do idioma, então é julgado a cada pedido, pelas Faixas do arquivo (#3315, #3316, spec #3110).

**Conferência do arquivo** [track check, `checkTracks`; na página [`TitleCheck`, `CheckAnswer`]]:
O servidor abre arquivos de Faixas ainda desconhecidas, na ordem das fontes, até achar um Arquivo autossuficiente, com no máximo 5 arquivos e 20 segundos. Usa todas as Chaves da Casa, ou a Chave do Finder quando é ela que atende a Casa; pelo TorBox, só arquivos em cache (#3456), NZBs também (#3604). Depois remove de cada conta só o que ela mesma acrescentou (#3316). O site a pede com a página do título aberta e, durante um episódio, para o próximo (#3318). O app a pede com a página do título aberta [`lookAhead`, `ahead`]: ali ela procura o primeiro arquivo que tem o idioma e abre, na ordem da reprodução (#5015).

**Marcadores do episódio** [episode markers, `EpisodeMarkers`]:
Os trechos de um episódio que o player oferece pular, em segundos desde o começo: o resumo [`recap`] e a abertura [`intro`], com "Pular resumo" e "Pular abertura" enquanto passam, e os créditos [`credits`], cujo começo abre a contagem do próximo episódio. Um encerramento [ending, `ending`] antes de outra cena oferece "Pular encerramento" até o fim do trecho. Valem por trecho, nesta ordem: Capítulo do arquivo [chapter, `chapter`], AniSkip [`aniskip`], IntroDB [`introdb`] e Impressão do áudio [`fingerprint`]. Um episódio sem marcador não mostra botão nenhum (mapa #1932, #1946, #1947).

**Impressão do áudio** [audio fingerprint, `Fingerprint`]:
O áudio de um arquivo de episódio reduzido a um número de 32 bits a cada oitavo de segundo, mais ou menos (uns 80 KB em 45 minutos). Quem lê é o aparelho que toca: o Motor do filmes no PC, pelo ffmpeg, e o app Android, do som que sai. Só a impressão vai ao servidor, que compara as da temporada: o trecho repetido no começo de dois episódios é a abertura, o repetido no fim são os créditos, e o começo que cita o meio de um episódio anterior é o resumo. Valem por arquivo, para todas as Casas, e outra versão do mesmo episódio recebe os marcadores alinhando as duas impressões. Nada vai ao IntroDB (#1947).

**Legenda** [subtitle, `SubtitleCandidate`, `SubtitleQuery`; origem [`SubtitleOrigin`]]:
O texto de um filme ou episódio que o player mostra por cima da imagem, num idioma. Vem embutida no arquivo, de uma fonte de fora casada pelo hash do arquivo ou pelo ID do IMDb (OpenSubtitles, Subdl, SubSource), sincronizada pelo texto ou pelo áudio, ou traduzida pelo DeepL da Casa. Quando o áudio não está no idioma do Perfil de reprodução, o player escolhe sozinho, nessa ordem. O atraso que alguém acerta à mão vale por arquivo [`subtitleDelay`] (mapa #1932, #1942–#1945, #1956).

**Sincronização automática** [subtitle autosync, `subtitleAutosync`; desfazer [`undo`]; sincronizar de novo [`again`]; o acerto [`Fit`], a parte de um corte com o próprio acerto [`Piece`]; os tempos da Legenda do próprio arquivo [`FileLines`], e a faixa que serve de comparação [`Reference`]; a fala ouvida do filme [`FilmSpeech`], em trechos [`SpokenStretch`], e a leitura dos que ainda não tocaram [`SpeechAhead`]; o tempo guardado para o arquivo [`KeptTime`]]:
O acerto que o servidor faz no tempo de uma Legenda achada só pelo título: ela vem alinhada à Legenda casada pelo hash do arquivo, à faixa embutida ou à fala que o aparelho leu; sem nenhuma delas, às Legendas do mesmo tipo de lançamento pelo nome, quando ao menos duas independentes têm o mesmo tempo [`agreement`]. É só um palpite: não ganha a marca, e o áudio ainda a acerta (#2640, #5461). Alinhada a outra Legenda, a de outro corte é acertada parte por parte (#5459). No app, os tempos das Legendas do próprio arquivo, lidos no índice dele, vêm antes da fala (#5460), que é a última referência e, sem outra, é ouvida também em trechos do filme que ainda não tocaram (#5438). Na página da TV e no Chromecast, e no site quando a página não consegue, quem lê esse índice é o servidor, pelo nome que deu ao arquivo aberto [`fileLines`] (#5449, #5487). O tempo confirmado fica guardado para o arquivo e serve a todas as Casas (#5463). O player a marca "sincronizada automaticamente", ou "sincronizada pelo áudio" quando o acerto veio da fala, que sem o Motor o próprio navegador lê (#2641). Desfazer volta ao tempo com que ela chegou; Sincronizar de novo alinha outra vez pelo trecho que está passando. O atraso feito à mão soma por cima e continua valendo por arquivo. Fica no Perfil de reprodução, ligada por padrão (#2048, mapa #2041).

**Perfil infantil** [child profile, `ChildLimit`]:
Uma Pessoa com Idade da criança, no Finder: o seletor a marca "Infantil", e o Finder só mostra e toca o que a "Classificação até" da idade dela deixa, nas prateleiras, em Continuar assistindo, na busca e na reprodução. Num grupo, vale a criança mais nova, também nas prateleiras de Quem escolhe (#1957).

**Motor do filmes** [PC service, `packages/pc-service`]:
O programa que roda no PC de quem assiste no site e toca torrent sem debrid: escuta só no loopback e só atende a origem do site. No celular, o mesmo papel é do servidor local dentro do app (#1938, #1940).
_Evitar_: motor (o motor é o `packages/engine`)

**Extensão do Finder** [browser extension, `packages/extension`]:
A extensão do Chrome, do Edge e do Brave no computador que deixa a página do Finder ler os links do Real-Debrid. Com ela, a própria página toca qualquer faixa de áudio do arquivo, sem o Motor do filmes e sem o conversor do Real-Debrid (#3116).

**Qualidade de reprodução** [playback quality, `resolution`]:
A altura em pixels da imagem de uma Fonte de reprodução, como 480p ou 1080p. Duas fontes do mesmo filme podem oferecer qualidades diferentes. O limite de Qualidade [`maxResolution`] é a maior altura que o player pode escolher. Auto (0) mantém o limite do aparelho.

**Serviço de debrid** [debrid service, `DebridService`: Real-Debrid `real-debrid`, TorBox `torbox`, AllDebrid `alldebrid`, Premiumize `premiumize`]:
O serviço que abre para a Casa, pela conta dela, os arquivos que os aparelhos tocam e baixam. Uma Casa pode ter vários, cada um com a sua Chave da Casa. Um Dono membro guarda, ordena, troca ou tira cada chave nos Ajustes técnicos; ela fica criptografada em `users.sqlite` com `FILMES_DEBRID_CHAVE`, nunca volta à tela (só "TorBox configurado em <dia>"), não vai em "Baixar meus dados" e sai com a Casa (#1812).
_Evitar_: Serviço (é o de streaming), provedor

**NZB** [`nzb`; como tipo de fonte, `usenet`]:
O arquivo que diz onde estão, na Usenet, as partes de um filme ou episódio. Um add-on do Stremio o lista ao lado dos torrents, por um link. Só um Serviço de debrid que aceita Usenet o abre, hoje o TorBox no plano Pro; nenhum aparelho tem pares para ele (#3603).

**Chave da Casa** [household key, `householdKey`]:
A chave de um Serviço de debrid que um Dono membro guardou para a Casa dele. A Casa tem no máximo uma por serviço, na ordem que o Dono membro escolhe (#3434).

**Chave do Finder** [platform key, `platformKey`; a autorização de uma Casa, `household_platform_key`]:
A chave de um Serviço de debrid que um admin guarda em Operações e várias Casas usam. Só a usa a Casa que um admin autorizou, e só quando ela não tem Chave da Casa ou quando todas as dela foram recusadas, estão sem premium ou fora do ar (#3434). A autorização começa desligada, só vale numa Casa com Reprodução liberada e sai quando a reprodução é bloqueada (#3448).
_Evitar_: pool, debrid compartilhado, chave do admin

**Pedido da Chave do Finder** [key request, `platformKeyRequest`; no motor, `platform_key_requests`]:
O que um Dono membro faz, com um toque, para uma Casa sem Chave da Casa usar a Chave do Finder. A Casa tem no máximo um em aberto, só com o dia. Um admin o aprova, o que libera a reprodução e a Chave do Finder de uma vez, ou o recusa; nos dois casos ele sai (#4022).
_Evitar_: solicitação, convite

**Abertura** [open, `platformOpens`; no motor, `platform_key_opens`]:
Um link que a Chave do Finder deu a uma Casa para assistir ou para um Download. Uma reprodução conta uma vez, mesmo quando tenta vários arquivos. Operações mostra quantas cada Casa teve por dia, por 90 dias, sem título, arquivo, Pessoa nem hora (#3452). A Conferência do arquivo não é uma Abertura: tem uma conta à parte [`checks`], no mesmo lugar e pelo mesmo prazo (#3456).
_Evitar_: uso, play, acesso

**Descanso da chave** [key rest, `KeyFailure`]:
O tempo em que o servidor deixa por último uma chave de Serviço de debrid que falhou por inteiro: 15 minutos se foi recusada ou está sem premium, 1 minuto se o serviço está fora do ar, e o que o serviço pedir, ou 1 minuto, se ele pediu menos pedidos (#3451). Também descansa 1 minuto a chave que ficou em silêncio sobre dois arquivos seguidos [`keySilent`]; esse descanso acaba na primeira resposta do serviço, qualquer que seja (#4673).

**Alinhamento de arquivos** [`PreviewEvidence`]:
Prova, no ponto da troca [`PreviewPlace`], de que dois arquivos têm a mesma edição e mostram a mesma cena com o mesmo som original e a mesma legenda ativa nos mesmos instantes. Perde a validade ao pular ou trocar de faixa. Sem legenda ligada, bastam edição, cena e som (#6245).

**Arquivo lento** [`file_stalled`, `isStalled`]:
Um arquivo que o Serviço de debrid não abriu na metade do tempo que restava da reprodução, quando outro arquivo ou outra chave podia tocar no lugar dele. O próximo entra, a busca automática não volta a ele, e a qualidade dele continua na lista: ninguém o recusou. Sozinho, ele nunca descansa a chave (#4673).
_Evitar_: arquivo recusado, arquivo parado

**Arquivo a baixar** [`toFetch`]:
Um arquivo que o Serviço de debrid não tem pronto e baixaria para esta reprodução. Vem depois do que está pronto no mesmo idioma e antes de qualquer outro idioma (#4669).
_Evitar_: arquivo sem cache

**Preparação do arquivo** [`preparing`, `Preparation`]:
O tempo em que o Serviço de debrid baixa o arquivo que a reprodução espera. Vale enquanto o serviço a confirma. `unsure` é uma consulta que não disse nada, e `unknown`, o ponto em que ninguém sabe e ela escolhe (#4669).
_Evitar_: arquivo lento, carregando

**Referência da chave** [debrid reference, `debridRef`; no motor, `reference`]:
O que a resposta de uma reprodução diz da chave que abriu o arquivo: um código que não mostra a chave nem de quem ela é. A página o devolve quando pede a versão convertida do arquivo, e o servidor o recusa se a Casa não pode mais usar aquela chave (#3450).

**Coleção** [collection, `household-collections/<slug>.json`; formato [format: disco `disc`, arquivo `file`]]:
Os filmes que uma Casa tem em disco (DVD, Blu-ray) ou em arquivo, cada um com o formato. Qualquer Dono membro a edita. O Só o que temos deixa passar o filme da Coleção mesmo sem oferta no Brasil, com a linha "na coleção da Casa"; não é Fato e não soma utilidade (#656).
_Evitar_: acervo, estante; e biblioteca, que já foi o nome de Para ver

**Onde assistir** [watch providers, `watchProviders`; tipo [kind: assinatura `flatrate`, grátis `free`, com anúncios `ads`, aluguel `rent`, compra `buy`]]:
As ofertas de um filme no Brasil, do TMDB com dados da JustWatch: por assinatura, grátis, com anúncios, aluguel e compra, com o link para a página do TMDB que leva à JustWatch. Pedido sob demanda e guardado 7 dias. Filme que o TMDB conhece sem nada no Brasil tem todos os tipos vazios e nenhum link; filme que o TMDB não conhece, ou sem a chave, não tem (#478). No Cartaz, na ficha do filme e em Hoje é este, um bloco com uma linha por tipo (grátis e com anúncios juntos), a logo de cada Serviço e "dados: JustWatch" (#482).
_Evitar_: disponibilidade, streaming, onde ver

**Veto** [veto, `Veto`]:
A recusa permanente de uma Pessoa a um tipo de filme, como "Leo nunca vê terror". Vale em toda Sessão em que ela está entre os Presentes e tira o filme antes de qualquer ordenação. O alvo é um filme, uma entidade (gênero, diretor, ator) ou um grupo de tags com nome, como "comédia boba".
_Evitar_: filtro, bloqueio

**Nunca mais** [never again, `never`, `NeverAgain`]:
O Veto de um filme dado num toque, cada um por si: o Dono no Cartaz, cada Presente no Link da Sessão e na ficha do filme. O filme sai da lista como Trocado dela, e o Veto é gravado nela na hora, sem esperar o sim do Dono, porque ela fala por si (#400).
_Evitar_: bloquear, nunca

**Ajuste** [adjustment, `Adjustment`; elo [link: `director`, `writer`, `cast`, `series`, `genre`, `cinematography`, `producer`, `creator`]; nível [level: `none`, `low`, `normal`, `high`]]:
O nome antigo do peso de um Elo para uma Pessoa (nada, pouco, normal ou muito), que hoje é o peso do Elo em Como o app escolhe (#1300). Um Ajuste ainda gravado num arquivo (`adjustments:`) vale como o passo dele (nada 0, pouco metade, muito 1,5 vez) e vira `settings:` na próxima gravação. Não se grava Ajuste novo.
_Evitar_: o Ajuste como coisa à parte de Como o app escolhe

**Como o app escolhe** [choice settings, `ChoiceSettings`; parte [part: `film`, `show`, `links`, `bonuses`]]:
Os números do `config/weights.toml` que cada Pessoa muda para ela mesma (#1000): a nota e os votos mínimos do IMDb para um filme ou uma Série de TV virar Candidato, o peso de cada Elo e os bônus do filme (nota do IMDb, crítica, Época do grupo). O arquivo dela guarda só o que difere do padrão (`settings:`). Numa Sessão em grupo vale o mínimo mais alto entre os Presentes e a média dos bônus; o peso de cada Elo é de cada uma e vale só nas Evidências dela (#1300). "Pro Lopo ator não importa" é o peso do elenco dele em "Não conta". O que a Pessoa disse sobre um ator ou diretor nomeado continua valendo.
_Evitar_: preferências, configurações, peso da Pessoa

**Pergunta aberta** [open question, `OpenQuestion`]:
Pergunta de gosto que o Claude fez sobre um Presente e ele pulou ("a Ana curte terror psicológico?"). Fica no arquivo da Pessoa com o assunto (entidade do Catálogo ou grupo de tags), a data e quantas vezes foi pulada; volta uma vez, quando o assunto aparece na tela, e pulada duas vezes, sai. Não é Fato: a resposta, quando vem, vira Declarado ou Relato.

**Guia de início** [setup guide, `SetupGuide`; passo [setup step, `SetupStep`: `taste`, `import`, `connector`]]:
Os três passos que a home mostra ao Dono que ainda não terminou de começar: Meu gosto (feito com as Notas do mínimo da régua, `[rating_percentile] min_ratings`, ou um import), Importar do Letterboxd ou do Trakt (feito com um import) e Conector no Claude (feito quando o Claude se conectou ao Finder com o e-mail dele). Nunca bloqueia: O que assistir? vale desde o primeiro dia. Some quando cada passo está feito ou pulado (mapa #140).
_Evitar_: onboarding, tutorial, cadastro

**Meu gosto** [my taste, `MY_TASTE`]:
A página do que move a Recomendação do Dono que está logado (`/meu-gosto`, a primeira linha de Você): do que ele mais gosta, os Vetos, os Declarados ("O que você disse"), os Relatos ("O que contaram de você") e a Compatibilidade, com os caminhos para dar Notas, importar, as Notas, Como o app escolhe e os Programas. Também é o nome do primeiro passo do Guia de início.
_Evitar_: perfil, minha conta

**Passo pulado** [skipped setup step, `skippedSetup`]:
Um passo do Guia de início que o Dono pulou. Fica no frontmatter do arquivo dele (`skipped_setup: [import]`), e por isso vale em todo aparelho. No guia da home ele tem estado próprio, "pulado", com "Retomar", e não conta como feito; só para dar o guia por encerrado ele vale como feito.

**Restrição** [constraint, `Constraint`]:
Um limite que vale só numa Sessão, como "tem criança" ou "sem legenda". Tira o filme antes de qualquer ordenação, como o Veto.
_Evitar_: filtro, veto da sessão

**Idade da criança** [child age, `birth_year`, `childBirthYearSet`]:
O ano em que uma Pessoa que não é Dono nasceu, que quem cuida dela grava na página dela; a idade sai dele no ano de Hoje, a que ela com certeza já fez (o ano menos o de nascimento, menos 1), e deixa de valer aos 18. Com ela entre os Presentes, a Sessão liga a Restrição de criança pela mais nova. Só quem tem Acesso a vê; nunca está no Perfil.
_Evitar_: idade da Pessoa, aniversário

**Exceção** [exception, `exceptions`]:
Um filme que a Sessão traz de volta por cima das Restrições de tag (nada triste, nada lento, nada violento, nada de um Clima): ele passa por todas elas, mas não por um Veto nem pelo "só filmes que ninguém viu". Fica em `contexto.restricoes` da versão e os refazeres a herdam.
_Evitar_: liberado, perdão

**Trazer de volta** [bring back, `bringBack`]:
O gesto do Cartaz que pede um filme que uma Restrição de tag tirou da versão (`trazer:` no texto do Cartaz). O refazer o põe nas Exceções e o acrescenta depois dos filmes da tela; o resto fica.
_Evitar_: desfazer, restaurar

**Série na ordem** [series order, `series_order`; modo [mode: `previous`, `all`, `off`]]:
A Restrição, ligada por padrão, que tira a continuação de uma série de filmes quando algum Presente não viu o filme antes dela. A série é a do Wikidata com classe "série de filmes"; franquia (Marvel, Star Wars) não conta. A ordem vem da data de estreia, e data igual ou ausente não põe um filme antes do outro. Três modos: só se viram o anterior (o padrão), só se viram todos os anteriores, ou tanto faz. O filme só sai; o anterior não é empurrado para a lista.
_Evitar_: sequência, franquia, saga (a Saga conta a franquia também)

**Saga** [saga, `saga`, `Saga`]:
Uma série de filmes ou uma franquia do Wikidata (`series_de_filmes`, qualquer raiz) com 2 filmes ou mais no Catálogo, oferecida inteira para a Pessoa dizer de uma vez o que viu dela ("vi todos do Harry Potter", "os da Marvel"). A lista vem pelos votos do IMDb somados dos filmes, os filmes de uma pela estreia, e o que ela marca vira Já visto com a Fonte "saga <nome>" (#1489). O nome é o do Brasil (`config/saga_labels.toml`, senão o rótulo pt do Wikidata), e a parte de outra Saga ("Fase Três" do Universo Cinematográfico Marvel) não é oferecida à parte (#1559). Não mexe na Recomendação: a Série na ordem continua só com a série de filmes. Na página do título, a seção Sagas e coleções (`TitleSaga`, `about.sagas`) conta também a Coleção do TMDB (#4535).
_Evitar_: coleção, franquia (no código)

**Coleção do TMDB** [TMDB collection, `TmdbCollection`, `tmdbCollection`, `colecoes_tmdb`; elo `colecao_tmdb`]:
O grupo de filmes que o TMDB junta como uma franquia (`belongs_to_collection`), pedido junto com os extras de cada Candidato (#1403). Não é a Coleção de uma Casa nem a série de filmes do Wikidata, que continua a da Série na ordem.
_Evitar_: coleção (sozinho), série

**Duração mínima** [minimum duration, `min_duration`, `minDuration`]:
A Restrição que tira o filme mais curto que o tempo pedido ("nada curto", "filme longo", "pelo menos 2h"). O filme sem duração no Catálogo passa, ao contrário da duração máxima, e uma lista curta nunca a afrouxa.

**Nada de um Clima** [no mood, `no_mood`, `noMoods`]:
A Restrição que tira os filmes de um Clima que o Dono não quer hoje ("nada de terror", "sem comédia"): um dos gêneros do Clima ou uma das tags dele com o mínimo do Veto por grupo. O Clima puxa a ordem; esta só tira. Um Clima de popularidade não entra: "nada muito conhecido" é o Clima desconhecido.
_Evitar_: clima negativo, anticlima

**Nada violento** [no violence, `no_violence`, `noViolence`]:
A Restrição que tira o filme violento ("nada violento", "sem tiroteio", "sem sangue"), de qualquer gênero: uma das tags do grupo `violent` de `config/tag_vetoes.toml` com o mínimo do Veto por grupo. O mesmo grupo serve de alvo de Veto, que é como ela passa de uma Sessão para outra.

**Só de um Clima** [only mood, `only_mood`, `onlyMoods`]:
A Restrição que deixa só os filmes de um Clima ("só terror", "só comédia"): um dos gêneros do IMDb do Clima (o assustador é Horror) ou, no Clima sem gênero do IMDb, uma Tag própria dele. O Clima pedido assim também puxa a ordem. Um Clima de popularidade não tira nada.
_Evitar_: só clima, filtro de gênero

**Tag pedida** [tag, `tag`, `tags`; vocabulário de tags [tag vocabulary, `searchTags`]]:
Uma tag ou subgênero fora dos Climas que o pedido nomeia ("tipo enemies to lovers", "com a tag heist"). O vocabulário junta, pelo nome sem acento nem maiúscula, as tags do Tag Genome, as do MovieLens com usuários bastantes e os gêneros do Wikidata e do IMDb, com o rótulo em português quando há um. A tag sustenta o filme como a do Clima (Tag própria, aresta de gênero) e só puxa a ordem; nunca é Fato.
_Evitar_: palavra-chave, etiqueta

**Grupo das tags nos Filtros** [tag group, `tag_groups`, `browseTags`]:
O título sob o qual a página Tags dos Filtros mostra uma tag ("Temas", "Personagens", "Lugares e países"). A lista fica em `config/tag_groups.toml`, feita à mão pelo rótulo em português; a tag que ela não tem vai para "Outras tags". Só arruma a página: não puxa a ordem nem tira filme, ao contrário do grupo de tags do Veto (`config/tag_vetoes.toml`).
_Evitar_: categoria de tag

**Conjunto de um idioma ou país** [origin, `origins`; variante [variant, `variants`]]:
O valor dos filtros País e Idioma original que reúne as variantes de um idioma ou os itens de um mesmo país: "inglês" com o americano e o britânico, "China" com a República de 1912. A tabela é `config/origins.toml`, feita à mão; qualquer variante vale pelo conjunto. Não muda o Fato: o filme continua com o idioma que a Fonte deu.
_Evitar_: grupo de idiomas, família de línguas

**Palavra-chave do TMDB** [TMDB keyword, `TmdbKeyword`, `palavras_chave_tmdb`]:
Um termo que o TMDB põe no filme ("dystopia", "found family"), em inglês, pedido junto com os extras de cada Candidato (#1403). É uma Fonte de tags, não a Tag pedida: entra no vocabulário de tags pelo nome, e num filme sem genoma é uma Tag própria dele, sempre fraca (#1404).

**Recomendação do TMDB** [TMDB recommendation, `recommendations`, `recomendacoes_tmdb`]:
Os filmes que o TMDB recomenda a partir de um filme, na ordem dele e sem contagens, pedidos junto com os extras de cada Candidato (#1403). Ficam só os que têm ID do IMDb e estão no Catálogo. Não é a Recomendação do filmes.
_Evitar_: recomendação (sozinho), vizinho

**Só de uma tag** [only tag, `only_tag`, `onlyTags`]:
A Restrição que deixa só os filmes que uma das tags pedidas sustenta ("só heist"). Nunca afrouxa: a Falta diz qual tag acabou.
_Evitar_: filtro de tag

**Nota mínima** [min rating, `min_rating`, `minRating`]:
A Restrição que tira o filme abaixo de uma nota do IMDb acima do piso de 7 que todo Candidato já tem ("só coisa nota 8", "bem avaliado"), de 7,5 a 9,5, de meio em meio ponto. Filme sem nota sai.
_Evitar_: filtro de nota, nota de corte

**Nota abaixo de** [below rating, `belowRating`]:
O filtro que deixa só o título com Nota do IMDb menor que um valor. O sem nota sai. É o segundo toque num valor da Nota mínima em Explorar e nunca vale junto com ela (#3173).
_Evitar_: nota máxima, teto de nota

**Votos mínimos** [min votes, `min_votes`, `minVotes`]:
A Restrição que tira o filme com menos votos no IMDb do que o pedido, acima do piso de 1.000. Não é o Clima conhecido, que só puxa a ordem.
_Evitar_: popularidade mínima

**Menos votos que** [below votes, `belowVotes`]:
O filtro que deixa só o título com menos votos no IMDb do que um número. O sem voto nenhum sai. É o segundo toque num número de Votos em Explorar e nunca vale junto com os Votos mínimos (#3175).
_Evitar_: votos máximos, teto de votos

**Acima da Classificação** [above age rating, `aboveAgeRating`]:
O filtro que deixa só o título com classificação maior que uma. O sem classificação sai, como na "Classificação até", e o título adulto do IMDb também. É o segundo toque num valor da Classificação em Explorar (#3175).
_Evitar_: classificação mínima, só para adultos

**Ano do filtro** [release years, `releaseYears`]:
"Este ano" (`this`) e "Ano passado" (`last`), contados de Hoje. Com as décadas (`decades`) formam um filtro só, Ano: os incluídos se somam, os excluídos saem (#3175).
_Evitar_: lançamento (é o que ainda vai estrear), ano corrente

**Com fulano** [with person, `with_person`, `withPeople`]:
A Restrição que deixa só os filmes com uma das pessoas pedidas ("algo do Kubrick", "um com a Fernanda Torres") na direção, no roteiro, no elenco (qualquer crédito), na fotografia ou na produção. Não é o Parecido, que olha o filme, nem o peso de um Elo em Como o app escolhe, que é gosto.
_Evitar_: filtro de elenco, filtro de diretor
**Só o que temos** [only ours, `only_ours`, `onlyOurs`]:
A Restrição que deixa só os filmes que um dos Serviços da Casa tem no Brasil por assinatura, grátis ou com anúncios ("só o que temos", "só na Netflix"); aluguel e compra não contam. Filme sem dado do Brasil, ou além do alcance de 200, não se confirma e sai. Os refazeres a herdam, e ela nunca afrouxa (#496). Numa Sessão da Casa, o filme da Coleção dela também passa (#656).
_Evitar_: filtro de streaming, disponível

**Clima** [mood, `Mood`]:
O que uma Sessão quer sem excluir nenhum filme: a energia ("algo leve"), a ocasião ("aniversário da Ana"), a vontade do momento. Puxa a ordem, nunca tira um filme. Quase todo Clima é um grupo de tags e gêneros; o de popularidade (conhecido, desconhecido; `popularity`) é uma medida do filme, os votos do IMDb.
_Evitar_: desejo, mood, preferência

**Tag própria** [own tag, `OwnTags`, `posicoes_das_tags`]:
Uma tag que está entre as que mais distinguem o filme: no Tag Genome, pela relevância acima da média da tag; no MovieLens, pelos usuários que a deram ao filme. Só uma tag própria sustenta um Clima. A relevância sozinha não basta, porque quase todo filme muito votado tem relevância alta em quase tudo.
_Evitar_: tag forte, tag principal

**Linha por tema** [similar theme, `SimilarTheme`]:
Os Parecidos de um título que têm em comum com ele uma Tag própria, na ordem do Parecido, sob o rótulo da tag em português ("Cidade pequena"). As linhas são a escolha "Por tema" da aba Parecidos. Depois delas vêm as de dois ou três temas juntos ("Natal, comédia"), com os títulos que têm todos.
_Evitar_: categoria, prateleira, coleção

**Tags do modelo** [model tags, `model_tags`, `tags_do_modelo`]:
O tom de um filme que não tem genoma, lido do enredo da Wikipedia ou da sinopse do TMDB por subagentes do Claude Code, com a rubrica do #388. Cada tag traz uma confiança de 0 a 1. Entram no Clima e na Parecença como o genoma e tiram filme só com confiança alta (Veto por grupo, Nada de um Clima). Não são Fato nem Evidência: nenhuma linha do filme as cita. O motor nunca chama um modelo; o arquivo é gerado fora dele.
_Evitar_: tags da IA, tags geradas

**Vetor do enredo** [plot embedding, `vetores_do_enredo`, `EmbeddingVector`]:
O enredo de um filme (o da Wikipedia em inglês, senão a sinopse do TMDB, com as palavras-chave do TMDB) como um vetor de 1024 números, que um modelo aberto escreve fora do motor, numa máquina com GPU (#1412). Os filmes de enredo parecido têm vetores próximos, mesmo sem genoma nem vizinhos. Não é Fato nem Evidência. O motor nunca chama o modelo; o arquivo é gerado fora dele.
_Evitar_: embedding (sozinho, na tela), vetor da IA

**O que assistir?** [ask, `ASK_FILM`]:
Pedir uma Recomendação, e a tela em que se pede (`/sessoes/nova`): quem vai assistir, Filme, Série ou Anime, o Clima, o tempo, Parecido com, Gênero e Onde assistir, e o resto em Mais ajustes. Recomendar abre a Sessão. Mudar o pedido de uma Sessão aberta é Editar o pedido, na mesma tela (#3191).
_Evitar_: Pedir filme, Nova Sessão (na tela)

**Programa** [preset, `Preset`]:
Um nome com Climas e Restrições, para uma noite que se repete: um fixo de `config/presets.toml` ("Noite com as crianças", "Encontro") ou um que a própria Pessoa salvou (Programa pessoal [`programSave`], em `programs/<slug>.json` do filmes-dados, que só o perfil dela vê e usa, depois dos fixos). Na nova Sessão, o chip do Programa marca os dele por cima do que o Dono já marcou; a Leitura do pedido lê o nome. Um dela com o nome de um fixo é a versão dela, que fica no lugar do fixo só para ela, e ela esconde um fixo que não quer; "Restaurar padrões" desfaz os dois (#1154). Não fica gravado na Sessão: o que vale são os Climas e as Restrições que ele marcou.
_Evitar_: preset, modelo, atalho

**Painel** [panel, `Panel`, `panelSliders`]:
As réguas de 5 passos do pedido, como as do DJ do Wave (mapa #455): Conhecido ↔ Desconhecido, Leve ↔ Pesado e as que vierem. Cada régua [slider, `SliderName`] de `config/panel.toml` dá o rótulo e o número de cada passo e o passo padrão; o número só empurra a ordem, nunca tira filme. A versão da Sessão guarda em `context.panel` só os passos fora do padrão (#481).
_Evitar_: DJ, filtros, sliders

**Grade de sementes** [seed grid, `seedGrid`, `SeedTile`, `expandSeed`]:
Os até 24 filmes de "filmes como o de hoje" que o Dono escolhe para virar as referências do Parecido, até 5 (mapa #455). Vêm das Notas de percentil mais alto e da Watchlist dos Presentes, cada um seguido do filme de maior Parecença que nenhum Presente viu ("novo pra vocês", `newToThem`); o resto, e tudo quando ninguém tem Nota, são os Candidatos mais votados. Escolher um filme abre os 3 mais parecidos que a grade ainda não mostra. Só Candidatos, com os Vetos dos Presentes (#498).
_Evitar_: grid, sementes do DJ

**Contexto** [context, `context`]:
Tudo o que o pedido diz além dos Presentes: as Restrições e o Clima. Vale só para a Sessão; o que diz como uma Pessoa é sempre (Veto, Declarado, Relato) é gosto, e só é gravado com um sim do Dono.

**Catálogo** [catalog, `Catalog`]:
Todos os Títulos que o sistema conhece, e os Episódios das Séries de TV.

**Título** [title, `kind`: `film`, `show`]:
Um filme ou uma Série de TV do Catálogo. O código antigo diz filme (a tabela `filmes` guarda os dois, com a coluna `kind`); o código novo que serve aos dois diz título (#507).
_Evitar_: obra, item

**Série de TV** [show, `kind = 'show'`]:
Um `tvSeries` ou `tvMiniSeries` do IMDb, com o mesmo mínimo de votos de um filme. Não é a série de filmes da Série na ordem (`series`, do Wikidata). Telefilme, especial, curta de TV e vídeo (`tvMovie`, `tvSpecial`, `tvShort`, `video`) só entram quando são Anime, e aí são filmes, como um OVA (#4185).
_Evitar_: seriado (no código), programa

**Música de anime** [anime theme, `AnimeTheme`]:
A abertura ou o encerramento que o AnimeThemes associa a uma parte do anime, com a música, quem canta, os números dos episódios daquela parte e links externos quando disponíveis (#4219).

**Anime** [anime, `FilterKind` `anime`, `titleWord`]:
Um Título, filme ou Série de TV, que o IMDb diz animação (`Animation`) e que é em japonês, chinês ou coreano, ou do Japão, da China, de Taiwan, de Hong Kong ou da Coreia do Sul (o País do filme): o donghua e o aeni também são Anime (#4186). É um dos três tipos do Explorar, com Filmes e Séries, que se incluem, se excluem e se combinam (#3172). O motor diz `anime: true` em cada Título que devolve e o é, e o `kind` dele continua `film` ou `show`: ele se chama Anime em todo cliente, e conta e aparece também entre os filmes ou as séries (#3188). A regra mora só em `packages/engine/src/catalog/title-kind.ts`, e a palavra, em `titleWord`. Num Lançamento, que o IMDb e o Wikidata podem ainda não descrever, vale também o que a lista do TMDB diz: animação em japonês ou do Japão (`isListedAnime`, #4084). Pedir um anime é a Restrição `anime`, sobre uma lista toda de séries ou toda de filmes (#3190). O Diário, as Listas e a página do nome se cortam pelos três tipos com `KindSides`: os incluídos somados, menos os excluídos (#3189).
_Evitar_: animação japonesa (no código)

**Ordem para assistir** [watch order, `watchOrder`]:
A sequência de Títulos de uma história de anime. Distingue a história principal [main], as histórias paralelas [side] e os resumos [recap]. Destaca o primeiro da história principal que a Pessoa ainda não viu.

**Lista de anime** [anime list, `importAnimeFile`]:
O arquivo que a Pessoa exporta do MyAnimeList ou do Kitsu. Cada parte traz o progresso, a Nota e o estado dela, as datas de início e fim, quantas vezes reviu (`rewatches`) e se está revendo (`rewatching`).

**Ficha do anime** [anime facts, `AnimeFacts`]:
Os Fatos que dizem de qual obra veio o Anime [source work, `sourceWorks`], a autoria [`authors`], o tipo de obra [`animeSources`], as tags de anime [`animeTags`], para qual público [demographic, `demographics`], de qual estúdio [studio, `studios`] e quem dá voz a cada personagem [voice, `voices`] (#4214).

**Episódio** [episode, `Episode`]:
Um `tvEpisode` do IMDb, de uma Série de TV do Catálogo, com a temporada e o número do `title.episode`; a temporada 0 é a dos especiais. Entra sem mínimo de votos (#507). O de uma série que é Título acrescentado vem do TMDB enquanto o IMDb não o tem no Catálogo (#4083).

**Data de estreia do Episódio** [original air date, `airDate`]:
O dia da primeira exibição do Episódio, independente do serviço ou do país de quem assiste. O ano sozinho não confirma o dia (#4414).
_Evitar_: premiere (no código), que é a Estreia de série

**Episódio retido** [withheld, `stillToAir`]:
O próximo Episódio que ficou fora da reprodução automática porque ainda ia estrear quando o atual abriu. No fim do atual, o player pergunta de novo se o dia chegou (#4691).
_Evitar_: indisponível, que é o Episódio sem arquivo

**Último que estreou** [last aired, `LastAired`]:
O Episódio mais recente da Série de TV que já estreou, oferecido no lugar de um que não tem fonte porque ainda não estreou (`notAired`, #4920).

**Temporada por vir sem Episódios** [placeholder, `placeholder`, `placeholdersIn`]:
Uma das últimas Temporadas de uma Série de TV que o IMDb lista com um Episódio só, sem dia, e que o TMDB ainda não tem. Fica fora do que se lista e se conta, menos para quem marcou o Episódio (#4950).
_Evitar_: Temporada vazia, que é a de um Lançamento sem Episódio no Catálogo

**Calendário da Temporada** [season calendar, `EpisodeCalendar`]:
O dia de estreia de cada Episódio de uma Temporada, lido do TMDB em português do Brasil e guardado. Uma Temporada pode não ter sido lida: só depois da leitura a falta de um dia quer dizer “Data a confirmar” (#4413).

**ID provisório** [provisional id, `isProvisional`]:
O ID de um Episódio do TMDB que ainda não tem o do IMDb: `tt0` e o número dele no TMDB com nove dígitos. Não muda num `rebuild`, e nenhum ID do IMDb é igual a ele. Quando o do IMDb chega, as marcas, as Notas e o lugar em que ela parou passam para ele, e o provisório ainda serve para quem o tinha aberto (ADR 0018, #4083). Nunca vai para o Trakt.
_Evitar_: ID falso, ID temporário

**Cena do Episódio** [scene, `scene`]:
A imagem que o TMDB tem do Episódio que o cartão de Continuar assistindo nomeia, no lugar da imagem larga da Série de TV, na TV. Só vem das temporadas que o motor já leu, e nunca é a de outro Episódio (#3962).
_Evitar_: still, frame

**Faixa de episódios** [episode range, `EpisodeRange`, `episodeRange`]:
Até 100 Episódios seguidos de uma Temporada com mais de 100, contados pelo número deles: 1–100, 101–200… É como se anda numa Temporada longa, que abre na faixa do próximo Episódio; a de 100 ou menos não tem faixas. A regra é uma só, `packages/finder/episode-ranges.ts`, para o site, o celular e a TV (#3474).
_Evitar_: página, bloco; Faixa sozinha (é a do arquivo de vídeo)

**Episódio visto** [watched episode, `WatchedEpisode`; tabela `episodios_vistos`]:
Um Episódio que uma Pessoa viu, com a data (ou sem data), a Fonte e, se ela deu, a nota do episódio, de 1 a 10. Fica no arquivo `episodes/<slug>.md` do repo de dados, pelo DataStore. Um episódio é um Fato só, por mais vezes que seja marcado. A nota do episódio não é Nota: sem Nota da própria Série de TV nem Nota da parte, 3 ou mais episódios com nota dão à série uma Nota derivada, a mediana delas (#513).

**Parte** [show part, `ShowPart`, `showParts`]:
Um trecho de uma Série de TV que os sites de anime (AniList, MyAnimeList…) contam como uma obra só, como a segunda metade de uma Temporada: um nome sobre os Episódios que ela já tem, que não muda o que está guardado. Só existe quando o mapa de IDs a liga com certeza aos Episódios e a série tem duas ou mais. O nome vem da temporada do TMDB; sem ele, a parte se chama pelo lugar dela ("Temporada 3, parte 2") (#4189).
_Evitar_: cour, arco, temporada (é a do IMDb)

**Nota da parte** [part rating, `PartRating`, `ratePart`]:
O que uma Pessoa achou de uma Parte, de 1 a 10. Guarda os Episódios que a Parte tinha, e por isso sobrevive a uma mudança do mapa. Não é a Nota da Série de TV, que continua a que ela deu; sem essa, a média das Notas das partes, com o peso dos Episódios de cada uma, é a Nota derivada da série, antes da mediana dos Episódios (#4189).

**Filler** [filler, `filler`]:
Um Episódio de Anime fora da história principal. A classificação [`episodeKind`] distingue Filler, Misto [`mixed`, com trechos da história principal] e Canônico [`canon`]. Pular fillers [`skipFiller`] vale por Pessoa e Série de TV (#4206).

**Número absoluto** [absolute number, `absolute`]:
O lugar de um Episódio na série inteira, contado do primeiro, sem os especiais: o primeiro da segunda Temporada de uma série com 25 na primeira é o 26. Só um Anime o diz, e a tela só o mostra numa série de mais de uma Temporada (#4189).

**Pausado** [paused, `paused`] e **Larguei** [left, `left`; os dois são o estado da série [show state, `ShowState`]; desde quando, a marca dele [`ShowStateMark`]]:
O que uma Pessoa diz de uma Série de TV que parou de ver: Pausado, para voltar um dia, ou Larguei, porque não quer mais. Uma série tem um só. Os dois a tiram de Continuar assistindo, sem apagar onde ela parou nem os Episódios vistos. A que ela largou também não lhe é recomendada, nem num grupo com ela; a pausada pode ser. Ver outro Episódio depois disso acaba com qualquer um deles. Para ver e o Perfil listam as duas (#4190).
_Evitar_: abandonado, dropado, `dropped` (é a Saída), Remover de Continuar assistindo, que só oculta a obra no Início

**Progresso** [progress, `ShowProgress`]:
Onde uma Pessoa está numa Série de TV: o Episódio visto mais adiante por temporada e número, sem a temporada 0, e o próximo Episódio do Catálogo depois dele. A série sem próximo acabou e sai do Progresso (a página da Pessoa a lista à parte, #520); a que só tem especiais vistos não começou (#513).

**Calendário de episódios** [episode calendar, `episodeCalendar`]:
Os Episódios da semana ou de uma temporada de anime do Japão, com o dia e, quando conhecido, o horário de exibição no fuso de quem consulta.

**Lançamento** [release, `Release`, `releases`]:
Um filme com estreia no Brasil de 30 dias antes de Hoje a 90 depois, das listas do TMDB de agora nos cinemas e de próximas estreias, ou uma Estreia de série (#4084) ou uma Temporada nova (#4085) da mesma janela. Diz o tipo (`kind`, `film`, `show` ou `season`; `anime: true` no Anime), a temporada (`season`, só na Temporada nova) e onde estreia (`where`): o cinema ou, na série, o serviço que a tem no Brasil, quando o TMDB diz. O que tem ID do IMDb no TMDB está sempre no Catálogo: o que faltava entra como Título acrescentado quando a lista é lida (#2459). Só o que o TMDB não liga ao IMDb fica fora, e aí vem só com o título, o cartaz, os gêneros e a data do TMDB. No do Catálogo, quem olha vê a Nota prevista dela; não é Evidência nem Fato.

**Estreias** [film releases, `FilmReleases`, `filmReleases`]:
Os dias em que um filme estreia: no Brasil, nos cinemas e em digital, e em cada país, o Brasil também, por tipo (pré-estreia, limitada, cinema, digital, física, TV), com o código e a classificação daquele país. As datas são do TMDB, e a do Brasil nos cinemas é a mesma do Lançamento. Uma Série de TV não tem (#3812).

**Outros títulos** [other titles, `OtherTitle`, `otherTitles`]:
Os títulos de um filme ou de uma Série de TV nos outros países, do `title.akas` do IMDb, cada um com os países que o usam, por nome e por código. O Título brasileiro e o original não entram (#3815).

**Vídeos** [other videos, `OtherVideos`, `otherVideos`]:
Os vídeos oficiais de um filme ou de uma Série de TV no TMDB, além do trailer da página: outros trailers, teasers, cenas, bastidores. Cada um tem o nome, o tipo e o idioma, português ou inglês (#3838). A seção "Vídeos" da página os mostra depois do trailer [title videos, `PageVideo`, `titleVideos`] (#4520).

**Título acrescentado** [catalog addition, `CatalogAddition`, `catalogAdditions`]:
Um Lançamento ou uma Estreia de série com ID do IMDb que entrou no Catálogo quando a lista foi lida, ou um título que um import trouxe (#4185), abaixo do mínimo de votos dos dumps, com o título, o título original e o ano que o TMDB deu e sem votos. Diz se é filme ou Série de TV (`kind`); uma entrada antiga, sem o tipo, é um filme. Fica para sempre na lista dos Títulos acrescentados, no users.sqlite pelo `DataStore` (ADR 0018), e é um título como outro qualquer: Já vi, Watchlist, Nota, Galeria, busca. Só vira Candidato quando um `rebuild` lhe dá os votos e a nota de `[catalog]`. Antes se chamava Filme acrescentado.

**Estreia de série** [show premiere, `ShowPremiere`, `showPremieres`]:
Uma Série de TV cuja primeira temporada estreia de 30 dias antes de Hoje a 90 depois, a janela do Lançamento, e que tem um serviço no Brasil no TMDB ou está entre as `[show_premieres] popular` mais populares da janela. A data é a do TMDB, que não a tem por país. A que tem ID do IMDb está sempre no Catálogo, como Título acrescentado (#4082).

**Temporada nova** [new season, `NewSeason`, `newSeasons`, `followedSeasons`]:
Uma temporada, da segunda em diante, que estreia na janela do Lançamento, de uma Série de TV do Catálogo. Vem para todos quando a série passa na regra da Estreia de série, e só para a Pessoa quando é de uma série que ela acompanha: em Progresso, terminada, Já vista ou na Watchlist. A parte dela nunca chega a um visitante nem a outra Pessoa. O número e a data são do TMDB, e o Catálogo pode ainda não ter os Episódios dela (#4085).

**Estreias de séries** [opening shows, `OpeningShow`, `openingShows`]:
A fileira do Início com as Estreias de série e as Temporadas novas de agora e dos próximos 90 dias, separada da dos filmes. As temporadas que só a Pessoa recebe vêm primeiro; o resto segue a popularidade (#4087).

**Prateleira** [shelf, `Shelf`, `shelves`]:
Uma fileira de até 12 filmes para uma Pessoa, fora de uma Sessão: a Recomendação com ela sozinha como Presente e sem o que ela já viu. "Para você" é a ordem da Regra; há uma por Clima (os 3 mais pedidos nas últimas Sessões dela), "Da sua lista" (a Watchlist dela) e "Aposta" (as 5 melhores Apostas). Os Vetos dela valem, Restrição de Sessão nenhuma. Calculada uma vez por dia e guardada em memória; nada é gravado.
**Ficha técnica** [film details, `FilmDetails`, `filmDetails`]:
O que o Catálogo sabe de um filme além do cartão: duração, países, idiomas originais, estúdios, distribuidoras, a equipe por função (direção, roteiro, Autoria original, fotografia, Montagem, música, produção, Produção de elenco, Direção de arte e Figurino), o elenco e a classificação da ClassInd. É calculada quando uma tela pede e nunca vai para o arquivo da Sessão.

**Toda a equipe** [full crew, `FullCrew`, `fullCrew`]:
Todos os que o TMDB credita por trás das câmeras num filme ou numa Série de TV, por departamento, cada pessoa uma vez com todas as funções dela. Abre pela Ficha técnica, que mostra só as dez funções principais.
_Evitar_: créditos completos, elenco (quem atua)

**Pessoa e estúdio só do TMDB** [TMDB entry, `tmdb-person-<n>`, `tmdb-company-<n>`]:
Quem o TMDB credita e o Catálogo não conhece. O ID é o número do TMDB com o tipo na frente, e tem página como qualquer outro (`/nome/`, `/estudio/`). Quando passa a casar com alguém do Catálogo, por um ID e nunca pelo nome, o endereço antigo leva à página dessa pessoa ou estúdio, e o que alguém escolheu sobre ele vale para os dois (ADR 0022).
_Evitar_: pessoa sem página

**Crédito do TMDB** [TMDB credit, `creditos_tmdb`]:
Um Fato que liga um título a uma pessoa ou a um estúdio do TMDB, com a função, a Fonte e o dia. Está nas páginas e na Ficha técnica. Não é Elo nem está em `arestas`: a Recomendação só o lê por uma escolha que a Pessoa fez sobre quem só o TMDB tem, um filtro, um Veto ou um Declarado (ADR 0022).

**Autoria original** [original author, `originalAuthor`]:
Quem escreveu a obra de que o filme saiu: o livro, o conto, a peça, o quadrinho. Vem só do TMDB, está na Ficha técnica e não é Elo.
_Evitar_: roteiro (quem escreveu o filme), autor original

**Produção de elenco** [casting, `casting`]:
Quem escolheu o elenco do filme. Vem só do TMDB, está na Ficha técnica e não é Elo.
_Evitar_: casting, elenco (quem atua)

**Montagem** [editor, `editor`]:
Quem montou o filme: o `film editor` do Wikidata (P1040). No banco, o predicado `montador` de `arestas`. Está na Ficha técnica e não é Elo.
_Evitar_: edição, local de filmagem (P915, que o Catálogo não carrega)

**Figurino** [costume designer, `costumeDesigner`]:
Quem fez o figurino do filme: o `costume designer` do Wikidata (P2515). No banco, o predicado `figurinista`. Está na Ficha técnica e não é Elo.

**Direção de arte** [production designer, `productionDesigner`]:
Quem desenhou o visual do filme, dos cenários aos objetos: o `production designer` do Wikidata (P2554). No banco, o predicado `diretor_de_arte`. Está na Ficha técnica e não é Elo.
_Evitar_: cenografia

**Dica** [tip, `Tip`, `tip`]:
Um filme só para uma Pessoa, fora de uma Sessão: ela diz filme ou série, um Clima e onde quer ver, e sai um, sorteado entre os primeiros da Recomendação dela sozinha. Não abre Sessão nem grava Fato (#1179).
_Evitar_: sugestão (é o Hoje é este), palpite (é a Evidência sem Fato), Aposta

**País do filme** [main country, `main_countries`]:
O único país a que um filme pertence no filtro de país e nas Estatísticas, escolhido no `rebuild` entre os países de origem dele (P495): aquele em que um idioma original do filme é oficial (`config/official_languages.toml`); com dois ou mais assim, ou nenhum, o primeiro listado. A Ficha técnica continua listando todos os países (#1155).

**Entrada mostrada** [shown entry, `shown`, `shown_title`]:
O Título que o Finder mostra de uma obra a que o IMDb deu dois IDs: o original, o mesmo para todos (#3377). As marcas feitas no outro ID valem nela. Numa obra com um ID só, é o próprio Título.

**Outro lançamento** [other release, `otherRelease`, `OtherReleases`]:
O outro ID da mesma obra no IMDb, como o Dragon Ball Z americano de 1996. Tem página e Episódios próprios e não aparece em lista nenhuma. O par vem de `config/other_releases.toml` ou da regra de mesma obra (#3368). Um Episódio dele só conta na Entrada mostrada com par certo.
_Evitar_: duplicata, cópia

**Entrada de fora** [outside entry, `OutsideEntry`]:
Um anime como o AniList, o MyAnimeList, o AniDB, o Kitsu ou o Simkl o divide: uma temporada, meia temporada, um filme ou um OVA, com os números de episódio de lá. O mapa de anime [anime map, `AnimeMapStore`] diz de qual Título ela é e qual Episódio é cada número. Ele junta todo dia o AniBridge e o Fribb, e `config/anime_ids.toml` vale mais que os dois. O que não é certo não resolve, e a resposta diz por quê (#4184).
_Evitar_: entrada (sozinha; há a Entrada mostrada e a Entrada pessoal)

**Tag do AniList** [AniList tag, `AniListTag`]:
Uma tag de uma Entrada de fora do AniList [`AniListMedia`], com a porcentagem de relevância [`rank`] e o aviso de spoiler [`spoiler`]. Só aparece com rótulo brasileiro. A nota do AniList [`score`], de 0 a 100, é da mesma entrada (#4215).

**Título brasileiro** [Brazilian title, `brTitle`, `titulo_br`]:
O título com que o filme saiu no Brasil, escolhido entre os títulos que as Fontes dão pela ordem de `BR_TITLE_SOURCES` (TMDB pt-BR, IMDb BR, rótulo `pt-br` do Wikidata, rótulo `pt`). Pode faltar. Cada título conhecido do filme fica em `titulos`, com a Fonte e a chave da busca (#466).

**Título original** [original title, `originalTitle`, `titulo_original`]:
O título na língua em que o filme foi feito, o `originalTitle` do IMDb. Não é o título do Catálogo (`titulo`, o `primaryTitle` do IMDb), que costuma ser o inglês. Num título do Japão ele costuma vir em letras latinas, e então é também o Romaji.

**Nome em inglês** [English title, `englishTitle`, `titulo_en`]:
O nome de um título em inglês: o título do Catálogo quando difere do original, ou o rótulo `en` do Wikidata. Pode faltar (#4187).

**Romaji** [romaji title, `romajiTitle`, `titulo_romaji`]:
O nome de um título japonês em letras latinas, como Shingeki no Kyojin: o original do IMDb quando ele já vem assim, ou o do Japão no `title.akas`. Pode faltar (#4187).

**Nomes de título** [title names, `TitleNames`, `title_names`]:
Os dois nomes de um título que uma Pessoa escolhe ler, os mesmos em todo título e em todo cliente: o Nome principal [main name, `main`], que toda resposta traz em `title`, e o Segundo nome [second name, `second`, `secondTitle`], ao lado dele. Sem escolha, o principal é o Título brasileiro, e o segundo, o Romaji num anime e o original no resto. O nome que falta vira o Título original, e este, o título do Catálogo; o segundo não aparece quando é igual ao principal. Fica em `title_names:` no arquivo da Pessoa. O que se escreve para todos, como o arquivo de uma Sessão e uma notificação, usa os nomes de quem não escolheu (#4187).
_Evitar_: título alternativo (há os Outros títulos)

**Sigla** [short name, `siglas_de_titulos`]:
As iniciais de um nome de anime com três palavras ou mais, em romaji ou em inglês, como SNK. A busca só a acha inteira, e depois de quem começa por ela (#4187).

**Galeria** [gallery, `browseCatalog`]:
O Catálogo inteiro para folhear, em páginas, com filtros de gênero do IMDb, ano, país, idioma original, nota e votos do IMDb, lista curada, prêmio e os 250 de maior nota, que ela também pode tirar (`topRated`, `notTopRated`) (os Destaques da Galeria, #658, que não são Prateleiras) e, para uma Pessoa, visto ou não e na Watchlist ou fora dela (`onWatchlist`, `notOnWatchlist`). Não é Recomendação: a nota mínima e os votos mínimos dos Candidatos não valem, e a ordem é por votos, nota, ano ou título (#554).
_Evitar_: catálogo (é o conjunto, não a tela), vitrine

**Página de estúdio, país ou idioma** [facet page, `FacetPage`]:
A página dos Títulos de um estúdio, de um País do filme ou de um idioma original, no site em `/estudio/<id>`, `/pais/<id>` e `/idioma/<id>` (#3817). Os Títulos e os filtros são os da Galeria, com `within` dizendo a página; o total e quanto a Pessoa já viu são da página inteira. Uma variante que os filtros juntam abre a página do conjunto.
_Evitar_: categoria, coleção

**Barra de Explorar** [explore chrome, `ExploreChrome`]:
O que fica em cima dos resultados de Explorar, a tela da Galeria no site, no celular e na TV: a ordem, os chips rápidos (gênero, década, nota, serviço, Já vi), os chips dos filtros ligados, cada um com o jeito de tirá-lo, e quantos filtros estão ligados no botão Filtros. Sai da busca uma vez (`exploreChrome`, em `packages/finder`) e cada tela a desenha (ADR 0017); visitante não tem a ordem da Nota prevista, Onde assistir nem Já vi. A fileira de chips tem uma ordem só, a de `EXPLORE_ROW`: tipo, Destaques, filtros rápidos e o que está ligado (#2715). Ordenar fica fora dela, ao lado de Filtros, e guarda também o Tamanho dos pôsteres (#2942).
_Evitar_: toolbar, cabeçalho de filtros

**Tamanho dos pôsteres** [poster size, `PosterSize`]:
Quão grandes são os pôsteres das grades de Explorar, grande, médio ou pequeno, guardado em cada aparelho (#2942). Na tela é dito por quantos cabem numa linha ali: no celular, 2, 3 ou 4.
_Evitar_: densidade, zoom, colunas

**Destaque** [highlight, `ExploreHighlight`; as prateleiras, `shelves`]:
Um chip dos Destaques do Explorar: uma prateleira editorial da Galeria (um prêmio, uma lista curada, os 250 de maior nota, #658), que é um filtro, ou uma lista à parte que aparece embaixo do mesmo cabeçalho, Lançamentos ou Chegou (`destaque=lancamentos`, `destaque=chegou`, #2715).
_Evitar_: aba, vitrine

**Filtros de lista** [list filters, `ListFilters`, `list_filters`]:
Os filtros que levam uma lista de valores (gênero do IMDb, Clima, tag, país, idioma original, década, serviço de streaming, prêmio, lista curada, pessoa, Saga (`sagas`), compositor (`composers`) e estúdio (`studios`)), cada um com os valores a incluir e a excluir, na Galeria e na Recomendação. Incluir é OU dentro do campo e E entre campos; excluir tira o filme com qualquer um dos valores. Só nas tags dá para pedir todas as incluídas de uma vez (`allTags`, #3843). Na Recomendação são uma Restrição (#988).
_Evitar_: filtro negativo, blacklist

**Candidato** [candidate, `Candidate`]:
Um Título do Catálogo que sobreviveu aos Vetos e às Restrições de uma Sessão e entra na ordenação. Uma Recomendação só tem Candidatos de um `kind`: filmes, ou Séries de TV quando o pedido é de série (#512).

**Regra de escolha** [choice rule, `rule`: `default`, `average`, `by`]:
Como uma Sessão junta o gosto dos Presentes para ordenar os Candidatos. Cada Sessão pode usar uma; a padrão é média sem miséria com justiça entre sessões.
_Evitar_: regra de grupo, acordo, agregação

**Satisfação** [satisfaction, `satisfaction`]:
O quanto um Presente gostou dos Filmes escolhidos nas Sessões recentes: a média das reações dele no Feedback, de 0 a 1. Na Regra padrão em grupo, conta a satisfação acumulada nas últimas Sessões que ele dividiu com alguém da Sessão de hoje; quem ficou abaixo do mais satisfeito de hoje pesa mais, na medida da diferença (Stratigi et al., #170). Quem está no topo não perde nada. No `evaluate`, a satisfação mínima de uma Sessão é a reação mais baixa entre os Presentes.
_Evitar_: crédito, dívida, vez, saldo, felicidade, nota média

**Discordância** [disagreement, `disagreement`]:
A satisfação mais alta menos a mais baixa. Na Recomendação, entre os Presentes de hoje: é o quanto a Regra padrão pode puxar a ordem para quem ficou atrás. No `evaluate`, entre as reações de cada Sessão em que dois ou mais Presentes reagiram: o quanto o Filme escolhido dividiu o grupo.
_Evitar_: conflito, variância

**Recomendação** [recommendation, `Recommendation`]:
O top 5 que uma Sessão recebe, cada filme com os seus Motivos.
_Evitar_: sugestão, lista

**Recomendação preparada** [preparation, `prepareSession`]:
A Recomendação que o motor calcula antes de alguém pedir, com o formulário de O que assistir? como ele está, e que não grava nada. O Recomendar com o mesmo pedido sobre os mesmos dados fica com ela (#1583).
_Evitar_: pré-cálculo, cache da Recomendação

**Tempos do Recomendar** [opening times, `OpeningTimes`]:
O registro de quanto demorou o Recomendar de uma Sessão nova, ou a preparação dela: o total, cada etapa [`OpeningStage`], a espera pelas fontes à parte, e de onde veio a lista [`ListOrigin`]: calculada, esperada de outro pedido ou achada pronta. Não diz de quem é (#4541). Não confundir com a Abertura, o link que a Chave do Finder dá.
_Evitar_: tempo de abertura

**Aposta** [bet, `bet`]:
O filme da 5ª vaga da Recomendação (`[bet] position`): um Candidato com Nota prevista boa e pouca Evidência, que a Regra deixaria de fora. Sai por amostragem de Thompson: cada Presente com Nota prevista sorteia uma Nota em torno dela, tanto mais espalhada quanto mais incerta, e vence a maior média dos sorteios. O sorteio parte do id da Sessão, então refazer a mesma Sessão sorteia o mesmo. Vetos e Restrições valem para ela. O Já vi e o Trocar tiram a Aposta da Sessão, e a Nota do Já vi muda os vizinhos de gosto do próximo sorteio. Mantida, continua Aposta. No Cartaz, leva o selo "aposta".
_Evitar_: exploração, coringa, surpresa

**Histórico de apostas** [bet record, `BetRecord`, `bet_marks`, `cautious_bet`, `min_predicted_floor`]:
Os acertos e fracassos das Apostas de cada Pessoa, lidos das Sessões em que esteve Presente. Um Filme escolhido com reação à altura da mediana dela ou um Já vi com Nota alta conta como acerto. Trocar explícito e Já vi com Nota contra contam como fracasso. A Sessão guarda as marcações da Aposta em `bet_marks` (`seen` ou `swapped`) e marca com `cautious_bet` a Aposta que exigiu Nota prevista maior. Um histórico bom reduz o mínimo da Nota prevista até o piso `min_predicted_floor`. O Decaimento da Nota dá menos peso às respostas antigas. Nas Estatísticas do grupo, a taxa de acerto [hit rate, `rate`] é acertos sobre acertos e fracassos, contados sem o Decaimento.

**Parecença** [similarity, `similarity`]:
O quanto um filme se parece com um filme de referência, de 0 a 1, pelos pesos de `[similar.weight]`. Conta o genoma, as tags e os vizinhos do MovieLens, as palavras-chave e recomendações do TMDB, o Vetor do enredo, o gênero e o diretor ou atores em comum. Mede-se a partir da referência, então não é simétrica. É o que o `--parecido` usa para filtrar. Na ordem, soma-se a ela o País em comum.
_Evitar_: semelhança, distância

**País em comum** [shared country, `SharedCountry`]:
O quanto um filme e a referência dividem os países do Wikidata (P495), de 0 a 1: quanto mais raro o país, mais vale. Só muda a ordem dos Parecidos (`[similar] country_weight`): não faz parte da Parecença, não traz filme nenhum e não é Elo. A linha do Parecido o diz: "mesmo país: Japão" (#3824).
_Evitar_: nacionalidade, origem

**Diversidade** [diversity, `diversity`]:
O quanto uma lista tem filmes diferentes entre si. O `evaluate` a mede pela Parecença média no top 5. A ordem não a busca: o MMR (#177) e a régua Parecidos entre si ↔ Variados saíram em 2026-12-07 (#998).
_Evitar_: variedade, mistura

**Versão da Sessão** [session version, `SessionVersion`]:
Uma Recomendação de uma Sessão aberta. Quando o Dono pede outra lista na mesma Sessão, a atual vira uma versão anterior, guardada com o pedido e os Presentes dela, e a nova passa a valer. O número da versão conta a partir de 1. Um filme de uma versão anterior pode voltar na nova; só o que o Dono trocou em alguma versão e o que algum Presente marcou Já vi na Sessão ficam fora dela até o fim.
_Evitar_: rodada, tentativa

**Mantido** [kept, `kept`]:
Um filme da versão anterior que o Dono quer na próxima. Ao regerar, cada Mantido fica no próprio número, e só as vagas ganham filme novo (desde #1529 não há Ordem que os mova). Sai por Restrição ou Veto do pedido refeito, ou por estar abaixo da nota mínima do IMDb, nunca por gosto novo. O que sai da versão anterior vira uma saída, com o motivo: Já visto, trocado, a Restrição, o Veto ou a nota mínima.
_Evitar_: fixado, travado

**Indicação** [nomination, `nomination`; `nominations:` na Sessão]:
O filme que um Presente põe na Sessão aberta: o Dono pelo Cartaz, os outros pelo Link da Sessão. No refazer, entra como um Mantido logo depois dos outros, com a linha "indicado por X", se passa nos Vetos de todos os Presentes, nas Restrições e na nota mínima do IMDb; se não passa, é recusada com o motivo. Uma aberta por Presente na Sessão. Não é Fato nem grava gosto (#506).
_Evitar_: sugestão, voto

**Cartaz** [billboard, `Billboard`]:
A Recomendação mostrada como página no T3 Code. Ele responde: em cada filme o Dono marca Já vi, Trocar, a Vontade de ver e comentário, e embaixo, depois do último filme, acrescenta contexto ou gosto; o botão Copiar pro chat junta tudo num texto que começa com `#cartaz <sessao> v<n>`, e o Dono cola no chat. A Vontade de ver e o comentário medem a Recomendação e ficam na Sessão, sem mexer no gosto; só o Trocar troca filme.
_Evitar_: formulário, painel

**Seção do Cartaz** [billboard section, `BillboardSection`]:
Os filmes vizinhos do Cartaz que estão ali pelo mesmo Motivo, sob um título com ele e com quem o tem ("Porque você e Iara gostam de Rui Tavares", "Gente de gosto parecido com você gostou"). O Motivo de um filme é o da Evidência a favor mais forte dele entre os Presentes: uma entidade de que gostam, um filme de que gostaram ou os vizinhos de gosto; é gravado na Sessão quando a Recomendação sai. A Aposta tem a seção dela, e o filme sem Motivo a favor fica em "Outras escolhas". A ordem e o tamanho da Recomendação não mudam: um Motivo que volta depois de outro abre outra seção, com o mesmo título e "de novo" (#183).
_Evitar_: grupo, fileira, categoria

**Vontade de ver** [interest, `Interest`; `stars` na Resposta, `estrelas:` no texto do Cartaz]:
O quanto o Dono quer ver um filme do Cartaz: nenhuma, pouca, alguma, bastante ou muita. Guarda-se e vai ao Claude como 1 a 5, com os nomes de antes. Não é Nota: mede a Recomendação e não mexe no gosto (#2965).
_Evitar_: estrelas, nota, interesse

**Resposta** [reply, `replies`]:
O que o Dono colou do Cartaz (o texto `#cartaz <sessao> v<n>`), gravado na versão da Sessão: a data, a Vontade de ver e o comentário de cada filme e o Acrescentar.
_Evitar_: retorno, devolutiva

**Acrescentar** [addition, `addition`]:
O texto livre que o Dono escreve embaixo do Cartaz, depois do último filme: contexto da noite ou gosto novo. O contexto regera direto; o gosto só é gravado com um sim do Dono.
_Evitar_: observação, extra

**Leitura do pedido** [request reading, `RequestReading`]:
O que o motor entende, sem modelo de linguagem, de uma frase que o Dono digita no app web ("eu e a Iara, algo leve, até 2h"): os Presentes, o Clima, as Restrições, quantos filmes e a Regra "de", cada item com as palavras de onde veio, o que ficou sem entender e o nome ou o título que pode ser mais de um. O vocabulário fica em `config/request_reading.toml`; a mesma frase sai sempre igual. Nunca lê gosto: uma oração como "a Ana odeia terror" volta sem entender. No chat, quem lê a frase é o Claude.
_Evitar_: parser, interpretação

**Trocado** [swapped, `swapped`]:
Um filme que o Dono tirou da tela de uma versão: o Trocar do Cartaz, o não de um Presente no Voto e, ao refazer, o que ele mandou trocar e o que não ficou como Mantido. Fica fora da Sessão até o fim.
_Evitar_: descartado, rejeitado

**Trocado recente** [recent swap, `recentSwaps`, `[recent_swaps]`]:
Um filme Trocado por escolha noutra Sessão recente com algum Presente de hoje. Desce na ordem da Regra, com a linha "trocado em 2 Sessões recentes", e não vira Aposta; nunca sai da lista e não é Fato (#522).
_Evitar_: rejeitado antes

**Época do grupo** [group era, `groupEra`, `[era]`]:
O ano a partir do qual os Presentes costumam ver filmes: o percentil 10 dos anos dos filmes a que deram Nota ou Já visto, ou 1970 com menos de 20 deles. O filme de antes dela desce na ordem da Regra, com a linha "mais antigo do que o grupo costuma ver"; nunca sai da lista e não é Fato. Uma Restrição de ano a substitui (#536).
_Evitar_: década preferida

**Falta** [shortfall, `shortfall`; `asked`, `found`, `similar`, `relaxed`]:
O que a versão da Sessão guarda quando passaram menos filmes do que o pedido: quantos foram pedidos, quantos vieram, os títulos do Parecido cujos filmes acabaram e o que o motor afrouxou para encher a lista (#358). O Cartaz a diz numa faixa no topo ("Acabaram os parecidos com Home Alone; entraram 3 de antes de 1990"), e o `recommend` do MCP a devolve. Lista cheia sem nada afrouxado não tem Falta (#357, mapa #355).
_Evitar_: aviso, erro

**Voto** [vote, `votes`; `yes`, `no`]:
O sim ou o não de um Presente a um filme da tela, dado no celular pelo Link da Sessão, um filme de cada vez (o swipe do grupo, #182). Fica na versão da Sessão com quem votou e a data. O não é um Trocado daquele Presente: o filme sai e a Sessão regera. Os Votos de um Presente se somam vez após vez na Sessão, e o Voto mais novo dela num filme vale no lugar do anterior (#1529); o `replaces` de um envio de antes não apaga mais nada. No Link, Quero e Topo valem o mesmo sim privado, inclusive para rever hoje. O sim não mexe na ordem. Voto não é Fato e não mexe no gosto.
_Evitar_: curtida, like

**Respostas compartilhadas** [shared responses, `sharedResponses`, `namedVotes`]
No aparelho compartilhado, Quero (`want`) indica entusiasmo e Topo (`willing`) indica disposição para assistir. Ambos valem sim (`yes`). Um sim sem essa distinção continua valendo e não revela o nome de quem votou.

**Já vi na votação** [seen gesture, `SeenGesture`, `seen_gestures`; reação [reaction: `love`, `like`, `dislike`, `hate`]]:
No aparelho compartilhado, Já vi abre a pergunta “O que achou?”. As reações são Gostei muito (`love`), Gostei (`like`), Não gostei (`dislike`) e Odiei (`hate`). Vi e gostei e Vi e não gostei de antes mantêm os valores `like` e `dislike`. A reação sozinha tira o filme da rodada. Só Gostei muito abre “Veria de novo hoje?”. Topo e Quero nessa pergunta juntam a reação, o Já vi, mas reveria e o Voto numa única resposta que dá para desfazer (#2393). Viram um Já visto e um Declarado específico com a Fonte do Cartaz. Só as novas reações com proposta de Nota (`rated`) dão 9, 7, 4 ou 2, respectivamente, se a Pessoa ainda não deu Nota. Os do Dono da Sessão vão para o arquivo dele na hora; os de um convidado esperam em `seen_gestures` da Sessão o sim do Dono, no mesmo lugar das Perguntas par a par (#378).
_Evitar_: superlike, já vi do swipe

**Tutorial do swipe** [swipe tutorial, `swipe_tutorial`]:
O treino antes do primeiro cartão. No filme de exemplo, cada Presente pratica Topo, Não, Quero e Já vi por gesto ou botão. Em seguida, escolhe Gostei muito e responde Topo a “Veria de novo hoje?”. Terminar ou pular dispensa a apresentação automática dessa versão por aparelho, ou por Pessoa no Link da Sessão (`swipe_tutorial:`, `swipe_tutorial_version:`). Treinar abre de novo sem mudar a Vez nem gravar Votos ou Notas (#2395).

**Votação compartilhada** [shared voting, `SharedTurn`, `shared_turn`, `canShareVoting`, `starter`]:
Todos os Presentes votam no mesmo aparelho, um de cada vez. O grupo escolhe quem começa e os demais seguem na ordem da Sessão (#2226). Cada Presente tem no máximo uma Vez. Só passam os filmes aceitos por todos até ali (#2228).

**Vez** [turn, `turnSize`, `nextDeck`, `turnDone`, `DealtFilm`]:
O baralho que um Presente vota de uma vez no swipe do grupo, do tamanho da lista pedida (5 por padrão). Começa pelos filmes a que os outros deram sim e que ninguém tirou, e se completa com filmes em que ninguém votou, na ordem da lista. A Vez acaba quando ela respondeu a todos e deu pelo menos um sim; só com nãos, ela recebe mais filmes na mesma Vez. A votação passa de Vez em Vez, de Presente em Presente, até o Match; pelo Link da Sessão cada um tem as dele no próprio ritmo, sem esperar ninguém (#1529).
_Evitar_: rodada, turno

**Ordem** [ranking, `ranking`]:
Saiu em 2026-12-11 (#1529): a votação vai de Vez em Vez até o Match, e sem Match vale o filme com mais sins. Um envio de antes guarda a Ordem no primeiro Voto, e só a Puxou a escolha das Estatísticas a lê. O que segue é como ela era. Os filmes a que um Presente deu sim, na ordem em que ele os quer, montada no fim do swipe arrastando a lista (#379). Começa na ordem do motor, ou na Ordem anterior dele; o filme que entrou depois vai para o meio. Fica no primeiro Voto do último envio dele. A lista da Sessão segue a menor soma das posições entre os Presentes que ordenaram, nos números que os Mantidos já tinham; um filme que um Presente ainda não pôs na Ordem conta como o meio da lista dele. Empate, ou ninguém ordenou: a Regra de escolha. Se a ordem muda, a Ordem por si só regera a Sessão. Antes de mandar os próprios Votos, o Presente vê no Link da Sessão a ordem do motor (`engine_order` da versão: os Mantidos nos números que teriam sem as Ordens), porque a do grupo revelaria os sins dos outros; depois de mandar, vê a do grupo (#397).
_Evitar_: ranking, classificação, preferência

**Hoje é este** [tonight, `tonight`, `confirmTonight`]:
O filme da noite numa Sessão aberta: o da lista atual com mais sins nos Votos, no empate o que vem antes na lista (#1529), sem o que os Votos e os vi do swipe tiraram, com o Motivo dele (o título da seção do Cartaz). Quando todos os Presentes mandaram os Votos, o Cartaz e o Link da Sessão o sugerem; antes, um Dono entre os Presentes pode pedir a sugestão com os Votos de agora. Um Dono entre os Presentes confirma: a Sessão guarda o filme em `tonight`, os Votos fecham e o "Contar como foi" começa com ele como Filme escolhido. Não é Feedback: a Sessão continua aberta, e o Feedback pode dizer outro filme (#398).
_Evitar_: escolha do grupo, vencedor

**Todos toparam** [all yes, `allYes`]:
Um filme da lista atual de uma Sessão aberta a que todos os Presentes mandaram sim pelos Votos (o envio, não o swipe em andamento), e que ninguém trocou nem marcou como visto. Aparece na hora no Cartaz e no Link da Sessão ("Todos toparam Cais 2"), antes de todos votarem; com vários, o primeiro da lista. Um Dono entre os Presentes o confirma ali como Hoje é este. Sai dos Votos, nada novo é gravado, e não muda a ordem nem fecha os Votos (#647). Desde o Match (#1511), o primeiro deles já fecha os Votos: o Todos toparam aparece depois que um Dono desfaz o Match.
_Evitar_: unanimidade

**Match** [match, `match`, `matchOf`, `reopenVotes`]:
Na Votação compartilhada, cada filme que todos aceitaram ao fim da última Vez. Com vários Matches, a escolha fica pendente (`choosing`) até a confirmação de um deles. Com um só, ele vira Hoje é este (#2230). Nos demais modos vale a regra a seguir.

O primeiro filme da lista atual, na ordem da tela, a que todos os Presentes deram sim nos Votos de agora; numa Sessão de um Presente, o primeiro sim dela. O envio que o faz o grava como Hoje é este na hora (`tonight` com `match: true`) e fecha os Votos; o Cartaz e o Link dizem "Deu match". Um Dono entre os Presentes o desfaz pelo ⋯ do Cartaz, e o filme nunca mais dá Match (`match_undone`). Sem Match quando os filmes acabam, vale o filme com mais sins, no empate o que vem antes na lista (#1511, #1529).
_Evitar_: escolha do grupo

**Saída** [dropped, `dropped`; causa: `seen`, `swapped`, `constraint`, `veto`, `min_rating`, `mood`]:
Um filme da versão anterior que não está na nova, com a causa. A causa `mood` é de quem caiu porque o Dono pediu outro Clima: o filme continua elegível na Sessão. A causa não é Motivo: Motivo é por que um filme está na Recomendação.

**Capa** [poster, `poster`]:
O pôster do filme, vindo do TMDB. Não é o Cartaz, que é a Recomendação inteira.

**Cartão do título** [title card, `TitleCard`]:
O que a Capa de um filme ou de uma série diz em qualquer tela, no site, no celular e na TV: título, ano, Capa, se é série, a nota do IMDb, o Já vi dela, a Nota prevista e quanto ela já assistiu. O servidor o monta uma vez (`titleCards`) e todas as telas o leem (#2151, ADR 0017).
_Evitar_: tile, card do app

**Modelo da página** [view model]:
O que uma página mostra, montado uma vez no servidor para quem olha e lido igual pela rota do site e pela API do app; cada tela o desenha do seu jeito (ADR 0017). O Cartão do título é o primeiro. No código, o de uma página leva o nome do termo dela com `View`: `SessionView` é o da Sessão, `FeedView` o do Feed, `ProfileView` o do Perfil.

**Página do título** [title page, `TitlePage`]:
O Modelo da página de um filme ou de uma série, além do cabeçalho: classificação, Onde assistir, Por que com a Nota prevista e "Como chegamos nisso", Amigos que viram, elenco e Ficha técnica, os filmes da série ou coleção como Cartões do título, Listas e Favoritos, prêmios e crítica, e as ações Minha lista, Já vi, as estrelas e Nunca mais. O `/filme` e o `/serie` do site e o `titulo` do app a leem; no app, as ações vão por `acao`, como a Pessoa escolhida no perfil (#2153).

**Regerar** [regenerate, `regenerate`]:
Fazer a próxima versão da Sessão a partir do Cartaz colado, trocando só o que caiu (Já visto, Trocar, Restrição ou Veto novos). O resto fica como Mantido; os que entram levam o selo "novo" (#380).
_Evitar_: refazer do zero, recomendar de novo

**Filmes mostrados** [shown films, `shown`]:
Os filmes da Recomendação que o Dono de fato viu na tela, na ordem em que apareceram. O Feedback grava a posição do Filme escolhido nessa lista.
_Evitar_: exibidos, lista da tela

**Filme escolhido** [chosen film, `chosen`]:
O filme que os Presentes de fato assistiram, saia ele da Recomendação ou não.

**Feedback** [feedback, `Feedback`]:
O registro que fecha uma Sessão: o Filme escolhido e como cada Presente reagiu. Cada reação vira um Fato com a Sessão como Fonte, de Tipo relato quando o Dono fala por outra Pessoa e nota quando a própria Pessoa avalia.
_Evitar_: avaliação, review

**Reação** [reaction, `reaction`, a coleção `reactions`: `liked`, `neutral`, `disliked`]:
Como um Presente recebeu o Filme escolhido no Feedback: gostou, neutro ou não gostou. Num Declarado ou num Relato, o mesmo campo diz como a Pessoa se sente sobre o alvo: ama, gosta, não gosta ou odeia (`love`, `like`, `dislike`, `hate`).
_Evitar_: avaliação, opinião

**Comentário** [comment, `comment`]:
O que um Presente achou do Filme escolhido, dito junto da Nota ou do Relato dele no Feedback. Vira um Declarado específico da Pessoa sobre o filme, com a Sessão como Fonte.
_Evitar_: opinião, review

**Já visto** [seen, `seen`]:
O Fato de que uma Pessoa já assistiu a um filme. Pesa contra o filme e aparece como Motivo, mas não é Veto: rever um filme continua possível, e só sai se o Dono pedir como Restrição ou se o Já vi foi marcado na Sessão que está sendo refeita. Com um Já vi, mas reveria da Pessoa sobre o filme, não pesa. Um Episódio visto faz a Série de TV dele Já vista (#513).
_Evitar_: assistido, histórico

**Não vi** [unsee, `unseeFilm`, `restoreUnseen`, `sendDueUnseen`]:
O toque no Vi de um filme que a Pessoa já viu, na página do filme: apaga numa gravação os Já vistos dela no próprio arquivo (o Já vi, a Nota dada no app, a vez registrada, a antiga entrada do Diário) e guarda o que saiu até uma hora em que vence. Antes dela, "Desfazer" os traz de volta com os mesmos `fato_id`, datas e Fonte; depois, a retirada vai aos Serviços conectados dela pela Sincronização dos serviços. O Já visto de um import ou de uma Sessão não sai por ali: a página diz de onde ele veio (#2029).
_Evitar_: desmarcar, desver

**Favorito** [favorite, `favoritesSet`]:
Um dos até 4 títulos (filmes, séries ou animes) que uma Pessoa escolhe como os seus, na ordem dela, em `favorites/<slug>.json` do filmes-dados. Aparece na página dela e não mexe na Recomendação: não é Fato, Evidência nem semente, e um Favorito sem Nota não é Já visto (#660). É público com o Perfil dela, e a página do título diz quem o tem entre os Favoritos (#1174).
_Evitar_: preferido, top 4

**Já vi, mas reveria** [rewatch, `rewatch`; `reveria:` no texto do Cartaz]:
O que um Presente diz de um filme que já viu e veria de novo: no Cartaz, por Presente, e na ficha do filme do swipe. Grava um Já visto sem Nota e um Declarado específico dele sobre o filme, "já vi, mas reveria", sem reação: não soma nada a favor, só tira o peso contra do Já visto. Enquanto esse Declarado existe, os Já vistos dele daquele filme não pesam contra, não tiram o filme com "Só filmes que ninguém viu" e não contam como Já vi na Sessão: o filme fica na lista. Sem Nota, não é fracasso no Histórico de apostas. No swipe vai junto com o Voto dele, e o de um convidado espera o sim do Dono como o Vi e gostei (#401).
_Evitar_: rever, revisto

**Assistida** [viewing, `viewing`, a view `assistidas`]:
O Já visto com a data em que a Pessoa viu o filme: o diário, as reviews e o RSS do Letterboxd (Watched Date), o histórico do Trakt, o TV Time e o Simkl com a data de assistido e o Filme escolhido de uma Sessão, no dia da Sessão. watched.csv, ratings.csv, o Já vi do Cartaz, a tela de Notas, as Perguntas par a par, o Declarado e o Relato são Já vistos sem data: nunca caem num ano nem no calendário (o que conta nos totais de sempre: Filmes vistos). Uma por Pessoa, filme e dia (#609, mapa #586).
_Evitar_: sessão, visualização, assistido

**Reprise** [repeat, `repeat`]:
A Assistida de um filme que a Pessoa já tinha visto: com o Rewatch do diário ou do RSS do Letterboxd, o `rewatch` do TV Time ou uma Assistida anterior do mesmo filme. Conta como uma Assistida no ano. As horas somam cada vez do Diário; a marca de Rewatch, sem outra vez no Diário, não soma de novo (#609, #2959).
_Evitar_: revisto, rever (são do Já vi, mas reveria)

## Avisos

**Aviso** [notification, `Notification`; tipo [kind, `NotificationKind`: `reminder`, `invite`, `arrival`, `newcomer`, `release`, `episode`, `failure`]]:
Uma notificação push do app para uma Pessoa sobre uma Sessão, um filme, uma série ou uma Casa, com um tipo: o Lembrete, o Convite, o Chegou, o Pôs você na Casa, o Estreou ou os Episódios de hoje. Outro tipo, `failure`, vai só aos admins e fala de uma Falha (#2927). Cada tipo diz quais Avisos vencem hoje e em que campo do arquivo da Sessão o enviado fica guardado, para ninguém receber o mesmo duas vezes; o Chegou e o Pôs você na Casa, que não são de Sessão, guardam na Casa, e o Estreou e os Episódios de hoje, por Pessoa. Tocar o Aviso abre a página Como foi da Pessoa (`quickReaction`), o Contar como foi da Sessão (`tell`), o Link da Sessão com ela escolhida (`sessionLink`), a página do filme (`film`), a série no Episódio (`episode`) ou o PIN em Editar perfil (`pin`). Só em português, e só para quem tem uma Inscrição de aviso (mapa #457).
_Evitar_: notificação, alerta, push

**Lembrete** [reminder, `reminder`, `reminded`]:
O Aviso do dia seguinte: um dia depois da última atividade de uma Sessão, cada Presente sem reação no Feedback recebe um, uma vez por Sessão e nunca mais (`reminded:` no arquivo da Sessão, com a data); se o envio perdeu o dia, ainda vale até três dias depois. Com filme, vai a cada Presente sem reação, "Como foi <filme>?", e leva à página Como foi. Sem filme, vai só aos Donos entre os Presentes, "O que vocês viram ontem?", e leva ao Contar como foi. Sessão excluída e "não vimos nada" ficam de fora (#580).
_Evitar_: lembrança, cobrança

**Convite** [invite, `invite`, `invited`]:
O Aviso de que uma Sessão começou com a Pessoa: quando um Dono abre a Sessão, cada Presente recebe um na hora; quando um Dono acrescenta Presentes pelo Editar Presentes, só quem entrou. Nunca o Dono que abriu a Sessão nem o que age, e uma vez por Sessão (`invited:` no arquivo da Sessão, com a data), então o refazer não convida ninguém. "<Dono> abriu uma Sessão com você", e leva ao Link da Sessão com ela escolhida (#585).
_Evitar_: chamado, convocação

**Chegou** [arrival, `arrival`, `arrivals`]:
O Aviso de que um filme da Watchlist de alguém da Casa, ou da Lista da Casa (#1176), chegou a um dos Serviços dela: por assinatura, grátis ou com anúncios, onde na última conferência não estava. Vai a cada membro, "Sal e Ferrugem chegou na Netflix", e leva à página do filme; uma vez por filme e Casa, nunca mais (`arrivals:` no arquivo da Casa, com a data). A primeira conferência de um filme só anota o que viu (#657). A página Chegou (`/chegou`, `householdArrivals`, #1176) lista o que chegou às Casas do Dono, por dia.
_Evitar_: alerta de chegada, disponível

**Pôs você na Casa** [newcomer, `newcomer`, `newcomers`]:
O Aviso a quem tem Conta própria e foi posto numa Casa por outra Pessoa: quem pôs, em qual Casa, que os membros dela abrem o perfil inteiro e que um PIN o fecha. Leva ao PIN, em Editar perfil. Quem ainda não foi avisado fica em `newcomers:` no arquivo da Casa, com quem a pôs, e sai de lá no envio, que espera ela ter Conta e um navegador que o receba (#3671).
_Evitar_: convite (é da Sessão), aceite

**Episódios de hoje** [`episode`, `episode-notices`]:
O Aviso diário reúne os Episódios ainda não vistos das séries que a Pessoa acompanha. Abre a série no primeiro Episódio do aviso ou só a série se o Catálogo ainda não tem esse Episódio. O dia e a hora seguem o fuso informado pelo último navegador inscrito que aceita esse aviso ou, na falta dele, o de São Paulo. Cada Pessoa tem seu histórico em `episode-notices/<slug>.json` para que uma mudança de data não repita o Aviso (#4212).

**Estreou** [release, `release`, `release-notices`]:
O Aviso de que um filme da Watchlist dela estreou nos cinemas do Brasil ou saiu em digital aqui: o título é o filme, e o texto começa pela novidade ("Estreia hoje nos cinemas. Está na sua lista"), até três dias depois se o envio perdeu o dia. Uma vez por Pessoa, filme e tipo, nunca mais, mesmo se a data muda; leva à página do filme. Só sai com a data que o TMDB deu no próprio dia. Filme que já tinha estreado quando entrou na lista, que ela viu ou tirou, ou que já teve o Chegou não dá Aviso. O que cada uma recebeu fica em `release-notices/<slug>.json` (#3834).
_Evitar_: lançamento (é a lista Lançamentos), alerta de estreia

**Inscrição de aviso** [push subscription, `pushSubscription`]:
Um navegador de uma Pessoa que aceitou receber Avisos: o endereço do serviço de push dele, as chaves com que a mensagem é cifrada e os tipos de Aviso que ele aceita, com os que havia quando ela escolheu [`offered`]: um tipo criado depois ele também recebe. Uma Pessoa pode ter várias, uma por navegador; um navegador é de uma Pessoa só, e inscrevê-lo para outra o passa para ela. Fica no filmes-dados, em `push/<slug>.json`. Quem tem conta se inscreve em Meu gosto; um Presente sem conta, pelo Link da Sessão. Quando o serviço de push diz que o navegador saiu (404 ou 410), a Inscrição é apagada (mapa #457).
_Evitar_: assinatura, device, token

**Como foi** [quick reaction, `quickReaction`, `addReaction`]:
A página em que um Presente dá a Nota do filme da Sessão em um toque (`/como-foi/<sessao>/<pessoa>`), aberta pelo Lembrete ou por um link copiado da página do Feedback, sem login: a chave do Link da Sessão a assina, e ela vale 14 dias. A Nota vira a reação dela no Feedback, como se viesse do formulário; "Não vi" não grava nada (#579, #581).
_Evitar_: avaliação rápida, nota rápida

## Evidência

**Fato** [fact, `Fact`]:
Um dado guardado no banco, com Fonte e data. Ex.: Ana deu 4,5 a Paddington 2 em 2024-03-02, segundo o export do Letterboxd dela.
_Evitar_: dado, sinal

**Fonte** [source, `source`]:
De onde um Fato veio: uma base pública, o export de uma Pessoa, uma resposta de questionário, uma descrição do Dono, o Feedback de uma Sessão ou o que a própria Pessoa registrou no app.
_Evitar_: origem

**Import** [import, `import`; tipo [kind: `letterboxd`, `letterboxd-rss`, `trakt`, `trakt-api`, `imdb`, `simkl`, `tvtime`, `csv`]]:
Um export de uma Pessoa (o ZIP do Letterboxd ou do Trakt, o CSV de avaliações ou da Watchlist do IMDb, o backup do Simkl, o do TV Time, o histórico de visualização da Netflix, um CSV de qualquer lugar com as colunas que ela mapeou, o RSS público do Letterboxd dela ou a foto do Trakt dela lida pela API) guardado no repo de dados e registrado no arquivo dela. Do backup do TV Time (o export GDPR ou o do TV Time Liberator) fica só a parte dos filmes: as linhas de filme, com as colunas que o import lê, nunca as credenciais da conta, as séries nem o `user_id`. É a Fonte das Notas, dos Já vistos e da Watchlist que traz; tirar o Import tira os Fatos que só ele trazia. O RSS só entra com o sim da Pessoa.
_Evitar_: upload; "sincronização" para o Import de um arquivo (o termo vale só para a Leitura do Trakt)

**Serviço conectado** [connected service, `LiveService`; o nome dele, `ServiceId`: `trakt`, `simkl`, `anilist`, `myanimelist`, `kitsu`]:
Um site de fora em que a Pessoa tem a lista dela e que o Finder lê e grava na conta dela, com o sim dela. No MyAnimeList ele só grava: a lista de lá entra pelo arquivo. O Dono desliga um pelo nome em `FILMES_CONNECTIONS_OFF`: desligado, ele não tem tela, leitura nem envio, e quem estava conectado continua assim para quando voltar.
_Evitar_: Conexão sozinha (em Meu gosto, são os aparelhos e conectores que entram no Finder), integração, provedor

**Mudança de um Serviço conectado** [service change, `ServiceChange`]:
Uma coisa que mudou na lista de uma Pessoa, de um Serviço conectado para o Finder ou de volta: viu, deu Nota, pôs num estado (quer ver, vendo, Pausado, Larguei, terminou), ou tirou uma delas, com a data de quando foi.

**Registro da sincronização** [sync record, `SyncRecord`; a linha, `service_syncs`]:
O que a última sincronização de um Serviço conectado deixou de cada Pessoa: de onde a próxima leitura começa, quando deu certo e o código da falha desde então. Acaba com a conexão.

**Acordo da sincronização** [agreement, `Agreement`, `syncServices`; o arquivo, `connected-services/<slug>/agreement.json`]:
Para cada Nota, estado e Já visto da Pessoa, o que ficou no Finder, de onde veio, quando mudou e o que cada Serviço conectado confirmou, ou recebeu sem responder. Um valor que volta igual a um desses é um eco. Do MyAnimeList só se sabe o que foi enviado ou veio no arquivo.

**Leitura de um Serviço conectado** [service sync, `syncService`]:
O que o Finder traz da conta de uma Pessoa num Serviço conectado: o que ela viu, as notas, os estados e a lista para ver, só o que mudou desde a última vez. Uma Nota que ela deu no Finder não muda por uma leitura.

**Sincronização dos serviços** [`syncServices`]:
A leitura de todos os Serviços conectados de uma Pessoa e o envio, a cada um, do que o acordo diz que falta lá. Roda quando ela conecta, abre o Finder (10 segundos depois da visita) ou uma Sessão (no máximo a cada 15 minutos), pede em "Sincronizar agora" ou muda algo no Finder [`ServiceWake`], sem que nenhuma página espere.

**Limite da sincronização** [service limits, `Limits`; o arquivo, `connected-services/<slug>/<serviço>-limits.json`]:
Quantos títulos podem sumir de uma vez da lista de um Serviço conectado. Acima dele a sincronização daquele serviço fica **parada** [`stopped`]: nada é apagado em lugar nenhum e nada vai para lá até a Pessoa responder [`answerServiceStop`] se apaga também [`confirm`] ou se o serviço recebe de volta [`keep`].

**Vez vista** [play, `playsOf`; o que está a caminho, `connected-services/<slug>/<serviço>-plays.json`]:
Um registro de que a Pessoa viu um título, com número próprio, num Serviço conectado que guarda cada vez à parte, como o Trakt. Cada envio soma uma, então o Finder só envia quando sabe que lá não há nenhuma, e só tira a que conhece pelo número. Por uma hora depois do envio, a mesma não vai de novo: a leitura pode ainda não mostrá-la.
_Evitar_: reprise (é ver de novo), play

**Desfazer o envio** [undo of the sends, `undoServiceSends`; o registro, `connected-services/<slug>/<serviço>-undo.json`]:
Pôr de volta, por 30 dias depois de conectar, o que o Finder criou ou mudou num Serviço conectado, sem tocar no que a Pessoa mudou lá desde então. O valor desfeito fica **retido** [`held`] no acordo: não vai de novo àquele serviço enquanto ela não o mudar. Num serviço em que um título é uma entrada só [`oneEntry`], o que não pode sair sem levar algo dela fica.

**Registro do envio** [`EntrySends`, `sendEntries`, `mal-send.ts`; o arquivo, `connected-services/<slug>/myanimelist-sends.json`]:
O que o Finder sabe de cada entrada do MyAnimeList de uma Pessoa, que ele não lê: o que o último arquivo dizia e o que ele enviou depois. Um anime que o último arquivo não tem, e que ela pode ter posto lá, espera a palavra dela [`asks`].

**Lista de um serviço** [service list, `ServiceEntry`, `PlacedEntry`; o arquivo, `connected-services/<slug>/<serviço>.json`]:
Os títulos que um Serviço conectado, ou um arquivo dele, trouxe de uma Pessoa e que têm lugar no Catálogo, com o que o serviço diz de cada um. Os Fatos dela saem daí a cada reconstrução. Desconectar a apaga, com os Fatos e os episódios que vieram só de lá.
_Evitar_: Lista sozinha (é a que ela monta), espelho

**Sem lugar** [unmatched, `Unmatched`; o arquivo, `unmatched/<slug>.json`]:
Um título de um serviço, ou alguns episódios dele, que o Finder não achou com certeza no Catálogo. Fica guardado com o motivo, aparece para ela e passa por outra tentativa a cada leitura. Ela pode dispensar um [`dismissed`]: ele some da tela enquanto o motivo for o mesmo. Um título adulto não fica aí, nem o nome; um que ninguém sabe dizer se é fica só com o número de lá.
_Evitar_: Fila de resolução (é dos filmes de um Import e espera o Dono), pendência

**Conexão com o Trakt** [Trakt connection, `TraktConnection`; o registro, `trakt_grants`, e o dos outros Serviços conectados, `service_grants`]:
A autorização que uma Pessoa dá ao Finder para ler e gravar na conta dela do Trakt: ela entra em `/servicos` com o e-mail do arquivo dela, marca o consentimento, que é de ler e de enviar tudo, e conecta pelo Trakt. O registro só existe com o consentimento e fica no banco de login da VPS (`auth.sqlite`), com os tokens cifrados, fora do repo de dados. Desconectar apaga o registro e revoga o token no Trakt; um token que o Trakt recusa também apaga o registro, e ela precisa conectar de novo. O motor recebe do app só o acesso de cada Pessoa [Trakt access, `TraktAccess`]: o token, nada sem conexão, ou "recusado" [`TRAKT_REVOKED`].
_Evitar_: login do Trakt, integração

**Leitura do Trakt** [Trakt sync, `syncTrakt`]:
O que o Finder lê do Trakt de uma Pessoa pela API: o histórico, as notas e a watchlist de filmes, da conta dela pela Conexão com o Trakt ou de um perfil público pelo nome. Fica em filmes-dados como um Import `trakt-api`, uma foto que a seguinte substitui, e carrega como o ZIP do Trakt. Roda no "Ler agora" do import e quando uma Sessão nova abre, para cada Presente conectado ou com nome; uma falha vira aviso. Se o Trakt recusou a Conexão dela, a leitura vai pelo nome do perfil, quando ela tem um, e leva o mesmo aviso do Envio ao Trakt: reconectar o Trakt. "Sincronizar" vale aqui, e fora da Sincronização automática das legendas só aqui: trazer agora o Trakt dela para o Finder, num sentido só, trocando a foto anterior.

**Envio ao Trakt** [Trakt write-back, `syncTraktFeedback`]:
O que o Finder grava no Trakt de cada Presente com Conexão com o Trakt, depois de gravar o Feedback: o Filme escolhido e os Já vi do Cartaz no histórico, e as Notas, de 1 a 10. Também os episódios que uma Pessoa marca como vistos, depois da marcação, e as notas deles (#533). Filme que o Trakt não conhece fica de fora, com um aviso que o nomeia, e o resto segue. Se o Trakt falhar, o Feedback fica salvo e o resultado leva um aviso.
_Evitar_: sincronização (é a Leitura do Trakt, no sentido contrário), export

**Fila de resolução** [resolution queue, `queue`]:
Os filmes de um Import do Letterboxd, do TV Time ou de um CSV mapeado que o Finder não achou no Catálogo sozinho e esperam o Dono: confirmar com o tconst, o link do IMDb ou o do TMDB, ou descartar com um motivo. A fila é uma só para todas as Pessoas, e a decisão vale para quem tem o filme.
_Evitar_: pendências

**Fila de Notas** [rating queue, `ratingQueue`]:
Os filmes que se oferecem a quem tem poucas Notas para dar Nota ou dizer "não vi". Hoje é o Explorar com o Dar notas ligado (#3174), que os atalhos abrem com “Não vi”, e, para uma Pessoa que não é Dono, o modo de avaliar da Galeria (`/galeria/avaliar`, #569): os filmes que ela não viu, os de mais votos primeiro. Cada Nota vira um Já visto com Nota, gravado num commit só quando ele diz "Pronto". Dar notas é o modo de avaliar (#1508): a tela de notas de Meu gosto leva a ele e guarda só a busca e o "Mudar" de uma Nota. O início, a página da Pessoa e os Presentes da Sessão levam ao modo de avaliar quem tem menos Notas que o mínimo da Escala (#571).
_Evitar_: questionário

**Pergunta par a par** [pairwise question, `PairwiseQuestion`]:
"Qual dos dois você gostou mais?", feita a um Presente pelo Link da Sessão: dois filmes que ele ainda não tem como Já visto, escolhidos pela entropia das notas do MovieLens vezes a popularidade (Rashid et al. 2002, #170), porque um filme que muita gente viu e que divide opiniões diz mais sobre quem responde. Escolher um diz que viu os dois; "não vi os dois" pula o par. A resposta fica na Sessão até o Dono gravar ou descartar: gravada, o escolhido vira Nota 3,5 (Força fraca) e o outro, Já visto sem Nota (#181).
_Evitar_: quiz, duelo, questionário

**Escolha de grupo** [group pick, `GroupPick`; grupo de filmes [film group, `FilmGroup`]]:
"Qual destes grupos tem mais a sua cara?", feita pelo Link da Sessão, antes das Perguntas par a par, ao Presente que tem menos Notas que o mínimo da Escala. Os grupos ficam em `config/film_groups.toml`: cada um com um nome, 3 filmes e 3 rótulos, feitos uma vez do Tag Genome e revistos à mão. Ele escolhe de 1 a 3 grupos ou nenhum, uma vez por Sessão. A escolha espera na Sessão, com as respostas par a par, até o Dono gravar ou descartar. Gravada, cada grupo vira uma Escolha de grupo no arquivo da Pessoa (`## Escolhas de grupo`), e os 3 filmes dele viram sementes fracas da vizinhança do MovieLens. Não é Nota nem Já visto, e fica fora da Escala, da Calibração e dos Vizinhos de gosto. Os rótulos só mostram o grupo (#405, #415).

**Motivo** [reason, `Reason`]:
Uma razão para um filme estar na Recomendação. Na página do título, junta as Evidências de um Elo numa frase com os números dela: quantos títulos ligados por ele têm Nota dela, a média [`rated`] e a distância da média de todas as Notas dela (#3825). Pode ser contra o título [`against`]. No Cartaz, cada Motivo é de um Presente só (#3826).
_Evitar_: justificativa, explicação

**Evidência** [evidence, `Evidence`]:
O uso de um Fato como Motivo. No motor, ela tem Força: o mesmo Fato pode ser forte para um Motivo e fraco para outro.
_Evitar_: prova

**Força** [strength, `strength`: `strong`, `moderate`, `weak`, `guess`]:
Quanto uma Evidência sustenta o seu Motivo na ordem do motor: forte, moderada ou fraca; sem Fato, palpite (`guess`), como o Palpite. Fica dentro do motor: nenhuma tela, ferramenta ou resposta a mostra, e quem lê vê os números do Motivo (#3829). O arquivo da Sessão a guarda em cada Evidência, para o motor reler.
_Evitar_: peso, confiança

**Tipo** [kind, `kind`: `metadata`, `rating`, `stated`, `report`, `review`, `guess`]:
A natureza do Fato por trás de uma Evidência, contada do ponto de vista da Pessoa de quem o Motivo fala. Pode ser metadado, nota, declarado, relato, review ou palpite.
_Evitar_: categoria

**Metadado** [metadata, `metadata`]:
Um Fato sobre o filme em si, vindo de uma base pública: elenco, diretor, gênero, duração, classificação.

**Elo** [link, `Link`: `director`, `writer`, `cast`, `series`, `genre`, `cinematography`, `producer`, `creator`; `ContentLink`: `cast`, `series`]:
A mesma entidade em dois títulos: diretor, roteiro, elenco, série, gênero, fotografia (o diretor de fotografia, P344 do Wikidata), produtor (P162) e o criador de uma Série de TV (P170, #509). No banco, cada um é o predicado de `arestas` em português (`diretor`, `fotografia`, `produtor`...). O caminho de conteúdo só leva uma Nota de um título ao outro por elenco e série, cada um com um peso em `[path.weight]` e um teto de Força na régua; os outros saíram dele por não terem ganho medido (#3823) e seguem na Ficha técnica, na página do nome e nos Motivos das Sessões gravadas. Música, estúdio e país estão no Catálogo, mas não são Elos (#283). As Evidências de uma Pessoa pela mesma entidade e o mesmo Elo são uma conta só na utilidade e uma linha só na tela (#1535).
_Evitar_: aresta (é a linha do banco), relação

**Selo do cartão** [card badge, `badge`]:
O que o cartão em foco do Início da TV diz de um título além dos fatos: no máximo um, sempre com um motivo. Primeiro, os Episódios novos de uma Série de TV que alguém que assiste começou ou tem numa lista (`episodes`, "Nova temporada" ou "Próximo episódio: sex, 27 nov", #3961). Depois, em grupo, para quem ele combina (`group`, "Combina com Ana e Teo"), só quem tem Evidência a favor dele; senão, um Prêmio ou indicação que o Catálogo tem (`award`). A ordem mora só em `packages/engine/src/households/card-badges.ts`. Título sem motivo não tem selo (#3960).
_Evitar_: etiqueta, destaque

**Prêmio ou indicação** [award or nomination, `awards`]:
Uma distinção do Wikidata da lista de `config/awards.toml`. Cada distinção aparece na página do título e filtra a Galeria e o pedido. Não dá bônus nem Motivo (#4017) e não conta como Fato; só o Cartaz de uma Sessão gravada antes tem a linha dela.

**Lista curada** [curated list, `curated_lists`]:
Uma lista de filmes escolhidos por alguém de fora, da lista de `config/curated_lists.toml`: a Criterion Collection (do Wikidata, aresta `colecao`) e a competição principal de Cannes, Berlim e Veneza (das páginas de cada edição na Wikipedia em inglês, aresta `competicao`). Cada lista aparece na página do título e filtra a Galeria. Não dá bônus nem Motivo (#3823) e não conta como Fato; só o Cartaz de uma Sessão gravada antes tem a linha dela.
_Evitar_: seleção, coleção (para o conjunto das listas)

**Nota externa de anime** [anime score, `AnimeScore`]:
A média pública do MyAnimeList, AniList ou Simkl para um Anime ou uma parte dele. Não é Nota da Pessoa nem Evidência (#4216).

**Selo de prêmio** [seal, `SealView`]:
O desenho nosso de um Prêmio ou indicação ou de uma Lista curada na página do título, com a palavra ("Venceu", "Indicação", "Lista") e o nome embaixo. Quem não tem desenho próprio usa a estrela, e nenhum copia a marca de um prêmio (#4526). Não é o Selo do cartão.

**Medidor da crítica** [critics' meter, `MeterView`]:
Uma Nota da crítica desenhada na página do título: o número, uma barra e a escala, "de 0 a 100%" no Rotten Tomatoes e "de 0 a 100" no Metacritic (#4526).

**Nota da crítica** [critics' score, `critics`]:
O Tomatometer do Rotten Tomatoes e o Metascore do Metacritic, lidos da resposta do OMDb só para os filmes que chegam às primeiras posições. Aparece como Medidor na página do título e como linha do filme no Cartaz ("93% no Rotten Tomatoes"), soma um bônus que só reordena essas posições e não conta como Fato.

**Nota de conteúdo** [content note, `ContentNote`; o conjunto de um filme, `contentNotes`]:
O que o Does the Dog Die diz de um filme num dos temas de `config/content_notes.toml` ("um cachorro morre", "abuso sexual", "sustos"): sim, não ou incerto, com os votos, pela mesma regra do Gatilho. O nome do tema vem citado como o site escreve. Só informa: não é Fato, não vira Evidência e não mexe na ordem; quem tira filme por um tema é o Gatilho, Restrição da Sessão (#638).
_Evitar_: aviso de gatilho, classificação (que é a etária)

**Nota** [rating, `Rating`]:
A avaliação que uma Pessoa deu a um filme, sempre dita com o nome de quem deu.
_Evitar_: nota própria, nota de amigo, rating

**Escala de nota** [star scale, `StarScale`]:
As cinco estrelas com metades em que uma Pessoa dá uma Nota e em que as telas a escrevem ("★ 4,5", lida "4,5 de 5 estrelas"). A Nota guardada, a do motor e a do MCP continuam de 1 a 10, e cada ponto é meia estrela: um 8 são 4 estrelas. A nota do IMDb fica de 0 a 10. Não é a Escala da Pessoa, que é o conjunto das Notas dela.
_Evitar_: estrelas para a Vontade de ver, nota de 1 a 10 na tela

**Percentil da Nota** [rating percentile, `ratingPercentile`]:
Onde uma Nota fica na Escala da Pessoa, de 0 a 1: a parte das Notas da escala abaixo dela, mais metade das iguais. A régua tira a Força de uma Nota do percentil, pelos cortes de `[rating_percentile]` em `config/weights.toml`: o top 10% é forte.
_Evitar_: posição, ranking

**Escala da Pessoa** [rating scale, `RatingScale`]:
As Notas contra as quais a régua lê uma Nota dela: as próprias Notas da Pessoa, quando ela tem pelo menos o mínimo de `[rating_percentile]`; abaixo dele, as notas da população do MovieLens, na mesma escala de 0,5 a 5. As do Letterboxd, do Trakt, do IMDb, do Simkl e do TV Time entram juntas.

**Nota alta** [high rating, `isHighRating`]:
Uma Nota que a régua lê a favor com Força moderada ou forte, só pelo percentil, sem o Feedback. É o que o metadado agregado do caminho de conteúdo conta ("como 3 filmes a que deu nota alta"). Num Declarado de filme, só o "ama".

**Decaimento** [rating decay, `ratingDecay`]:
O quanto o tempo apaga uma Nota: a contribuição dela cai à metade a cada meia-vida (`half_life_years`) e nunca fica abaixo de um piso (`floor`). A Força da Nota não muda com a idade. Declarado, Relato e Já visto não decaem.
_Evitar_: envelhecimento, validade

**Declarado** [stated, `stated`]:
O que uma Pessoa disse sobre o próprio gosto ou sobre um filme, por exemplo num questionário ou numa review que ela escreveu.

**Watchlist** [watchlist, `watchlist`]:
Os filmes que uma Pessoa marcou para ver no Letterboxd, no Trakt, no Simkl, no TV Time, no IMDb ou no próprio Finder, a Lista do Finder. Cada um é um Declarado a favor, de Força moderada, até ela ter Já visto o filme. De cada serviço vale a watchlist do import mais recente que traz uma. A Lista do Finder fica no arquivo da Pessoa (`watchlist:`), cada entrada com a data e quem a pôs; ela (ou um Dono por ela) põe e tira filmes no Finder, e nenhum import a substitui. Um filme que veio de um import se tira no serviço de onde veio (#564).

**Só das listas** [watchlist only, `watchlist_only`, `watchlistOnly`]:
A Restrição que deixa só os filmes da Watchlist de algum Presente ("das nossas listas", "da watchlist"). O filme que ela já viu sai da lista dela, mas fica se estiver na de outro Presente. Numa Sessão de Casa, a Lista da Casa conta como mais uma lista. Os refazeres a herdam, e ela nunca afrouxa (#504).
_Evitar_: só watchlist, lista de desejos

**Lista da Casa** [household list, `householdList`]:
Os filmes que a Casa quer ver ("queremos ver"), que qualquer membro põe e tira. Nas Sessões da Casa, cada um ganha um bônus na pontuação da Regra, com a linha "na lista da Casa (X pôs)"; não é Fato nem muda a utilidade de ninguém (#502).
_Evitar_: watchlist da casa, favoritos

**Progresso da Casa** [household progress, `householdProgress`]:
Onde uma Casa parou numa Série de TV: o episódio mais adiante visto numa Sessão com todos os membros, ou marcado "pela Casa", e o próximo. Marcar pela Casa marca também o histórico de episódios de cada membro (#526).
_Evitar_: progresso do grupo, episódio da casa

**Relato** [report, `report`]:
O que o Dono disse sobre o gosto de outra Pessoa, como "Leo odeia filme lento". Vale menos que a própria Pessoa dizendo.
_Evitar_: descrição, declarado

**Review** [review, `review`]:
Um sinal tirado de opiniões de terceiros, que não estão entre as Pessoas, como as tags de uma base pública ou quantos estranhos que gostaram de um filme gostaram de outro.
_Evitar_: resenha (é o texto de uma vez do Diário)

**Vizinhos de gosto** [taste neighbors, `tasteNeighbors`]:
Os usuários do MovieLens mais perto do gosto de uma Pessoa: os que, nos filmes que ela também viu, deram notas no mesmo percentil que as dela, cada um lido na própria escala. Quantos e com quantos filmes em comum ficam em `[taste_neighbors]` de `config/weights.toml`. O que eles deram a um Candidato é uma Review ("23 pessoas de gosto parecido deram 8,6 de 10 em média a este filme"), com Força pela régua: quantos o viram, quanto concordam e quanto dividem com ela.
_Evitar_: usuários parecidos, almas gêmeas

**Nota prevista** [predicted rating, `predictedRating`]:
A Nota que o motor espera que uma Pessoa dê a um filme, de 1 a 10 como a Nota guardada (a tela a escreve na Escala de nota, em âmbar, arredondada à meia estrela mais próxima, com "pra você"): o percentil médio dos vizinhos de gosto que viram o filme, lido de volta na Escala da Pessoa, de modo que o mesmo percentil é uma Nota mais alta para quem dá Notas altas. Sai com quantos vizinhos a sustentam e com o desvio entre eles [deviation, `deviation`], que diz quanto ela é incerta. Não é Fato nem Nota: é uma previsão, e o `evaluate` mede o erro dela contra as Notas retidas. A Sessão guarda a de cada filme da versão, e o Cartaz mostra a guardada, mesmo que os vizinhos mudem depois. É a Nota prevista calibrada; a de antes da Calibração [raw, `raw`] fica para o `evaluate`.
_Evitar_: nota esperada, match

**Confiança da Nota prevista** [prediction confidence, `confidence`]:
A chance, de 0 a 1, de a Nota real da Pessoa ficar a até `[prediction_confidence] margin` (1 ponto) da Nota prevista. Sobe com mais vizinhos de gosto e quando eles concordam: o desvio deles, juntado a um desvio de partida (`prior_deviation`), dividido pela raiz de quantos são, é o erro padrão da previsão. A tela a mostra ao lado da Nota prevista ("previsto 8,5 · 80%"). Não é Força nem Fato.
_Evitar_: certeza, precisão

**Nota segura** [safe score, `safe`]:
A Nota prevista menos `[prediction_confidence] z` erros padrão: a prevista descontada a dúvida. Uma Nota prevista alta com pouca confiança fica atrás de uma um pouco menor com muita. É a ordem da Nota prevista em Explorar, nos Lançamentos e na Prateleira Aposta; a tela mostra a prevista com a confiança, nunca a Nota segura sozinha, a não ser em "Como chegamos nisso".
_Evitar_: nota garantida, nota mínima

**Calibração da Nota prevista** [prediction calibration, `predictionCalibration`]:
A correção da Nota prevista de uma Pessoa pelas Notas dela: nos filmes a que ela deu Nota, o que os vizinhos de gosto teriam previsto sem aquela Nota (cada filme deixado de fora na escolha deles) contra o percentil que ela deu, numa reta (deslocamento e inclinação no percentil). Quem tem vizinhos mais generosos que ela recebe uma Nota prevista mais baixa. Com poucos filmes assim, a reta vale pouco: pesa n / (n + `[prediction_calibration] pseudo_count`), e o resto fica sem correção. A Nota da Pergunta par a par fica fora, e no `evaluate` só entram as Notas de antes do corte. Muda o número, não a Evidência dos vizinhos nem a Força dela.
_Evitar_: ajuste (é outra coisa), correção de viés

**Erro da Nota prevista** [prediction error, `predictionError`]:
A média das diferenças absolutas [mean absolute error, `meanAbsoluteError`] entre a Nota prevista calibrada e a Nota da Pessoa, na escala de 1 a 10. A página da Pessoa usa os filmes comparados na Calibração e mostra a média junto do número de filmes, a partir de `[rating_percentile] min_ratings`.

**Compatibilidade** [compatibility, `compatibility`]:
O quanto duas Pessoas concordam nos filmes a que as duas deram Nota, de 0 a 1: 1 menos a diferença média entre o percentil de cada Nota, cada uma na Escala de quem a deu. Só entra quem divide `[compatibility] min_shared` filmes ou mais. A página da Pessoa a mostra com cada outra Pessoa, com os filmes em que mais concordam e os em que mais discordam. A Nota da Pergunta par a par fica fora. Não é Evidência.
_Evitar_: afinidade, match

**Análise do gosto** [taste analysis, `tasteAnalysis`]:
Os gêneros, diretores, atores e décadas a que uma Pessoa dá Nota acima da mediana da Escala dela, cada um com a média, quantos filmes e os filmes e Notas por trás. A página da Pessoa a mostra a partir de `[rating_percentile] min_ratings` Notas; os números de corte e de ordem ficam em `[taste_analysis]`. A Nota da Pergunta par a par fica fora. É um retrato para ela, como o resumo do Meu gosto: não tem Força nem chega a um Motivo.
_Evitar_: perfil; não confundir com as Estatísticas, que contam sem olhar a mediana

**Palpite** [guess, `guess`]:
Um Motivo sem Fato que o sustente.
_Evitar_: chute, inferência

## Estatísticas

**Estatísticas** [stats, `stats`]:
As contagens e médias que o motor tira, na hora do pedido, das Notas, dos Filmes vistos, das Assistidas e das Sessões, sem guardar nada novo. Cada seção (totais, horas, Notas, gêneros, países, equipe, listas, Séries de filmes, Climas...) corre sobre uma Pessoa e um conjunto de filmes, que o período escolhe: sempre, um ano. Há as de uma Pessoa, as de um grupo (as Sessões em que estavam todas as Pessoas escolhidas) e as de uma Casa. A Nota entra na escala de 1 a 10 e só a da Escala da Pessoa; a média da comunidade é a nota do IMDb (mapa #586).
_Evitar_: análise, métricas, relatório

**Mês a mês** [trend, `StatsTrend`]:
A linha das Estatísticas que diz quanto uma Pessoa viu em cada mês do período, Filmes e Séries de TV à parte, com zero no mês sem nada. O que foi visto sem data fica fora (#3494).
_Evitar_: tendência, evolução, histórico

**Retrospectiva** [year in review, `yearInReview`]:
As Estatísticas de um ano de uma Pessoa, de um grupo ou de uma Casa, contadas pelas Assistidas e pelos Episódios vistos daquele ano, com as Reprises, numa página que se lê de cima a baixo. O que foi visto sem data fica fora (mapa #586). A de uma Pessoa conta Tudo, Filmes, Séries ou Anime (#3321) e abre com a história do ano: as maiores Notas, o primeiro, o último e os **Marcos do ano** [year highlights, `YearHighlights`], o 50º, o 100º filme e assim por diante. A do grupo e a da Casa contam Sessões e não têm tipos.
_Evitar_: wrapped, resumo do ano, balanço

**Puxou a escolha** [picked by, `pickedBy`]:
O Presente que levou a Sessão ao Filme escolhido: o que pôs o filme em primeiro na Ordem dele; sem Ordens, o de maior utilidade no filme na versão em que ele saiu. Num empate, conta para cada um. Entra nas Estatísticas de grupo e de Casa, nunca nas públicas (mapa #586).
_Evitar_: quem escolheu, vencedor, culpado

**Acesso compartilhado** [household login, `HouseholdAccess`]:
O identificador e a senha que um Dono membro define para entrar na Casa sem entrar numa Conta pessoal. Quem entra assim escolhe entre os membros atuais e abre o perfil inteiro de quem escolheu, com o que é privado (#3671). Trocar o acesso encerra as entradas anteriores. Os Donos membros veem de volta o identificador e, com a própria Conta, no site ou no próprio perfil no celular, a senha. Nas telas, a parte se chama Entrar na Casa.

**Link da Casa** [household link, `HouseholdLink`]:
O endereço, também em QR, que um Dono membro dá para entrar na Casa, no navegador ou no app, sem digitar o identificador e a senha. Dá o mesmo que o Acesso compartilhado, vale 7 dias para quantas pessoas quiserem, e acaba quando é cancelado ou a senha é salva de novo. A Casa tem um por vez.
_Evitar_: convite, Link da Sessão (é de uma Sessão)

**PIN do perfil** [profile PIN, `profilePin`]:
Quatro algarismos que a Pessoa ou quem cuida dela define pela Conta pessoal. É o que protege o perfil: sem ele, quem é da Casa, ou tem a senha dela, abre o perfil inteiro (#3671). É pedido a cada troca e vale por no máximo 6 horas; em grupo, cada Pessoa protegida digita o seu.

**Espera do PIN** [PIN wait, `pinWait`]:
O tempo em que um perfil não aceita PIN, nem o certo, depois de muitos errados. Cresce a cada erro e acaba sozinha, com o PIN certo da própria Conta ou com um PIN novo. A do perfil vale em qualquer aparelho; a da rede é outra, de um minuto.

**Baralho da votação compartilhada [votingDeck]** — Filmes oferecidos a quem começa, na ordem do Cartaz e depois com opções extras. A **meta de aceites [goal]** sugere quantos filmes deixar para os próximos Presentes.

**Relatório da votação compartilhada [votingReport, voting_metrics]** — Contagem operacional das Sessões iniciadas com cinco ou mais Presentes no mesmo aparelho. A primeira passagem termina com os Matches ou quando acabam as opções. O abandono é inferido pela inatividade (#2232).

**Nova rodada [retry, VotingRetry]** — Recomeço da votação compartilhada a pedido do grupo depois de uma rodada sem filme em comum. Os filmes que ficaram sem resposta têm prioridade no novo Baralho.

**Alteração pessoal** [personal edit, `Edit`]:
Nota, Já visto ou mudança de Lista que o aparelho guarda até o servidor confirmar ou o Dono descartar. O Recibo [`EditReceipt`] guarda a resposta para outra tentativa da mesma alteração.

**Página salva** [saved page, `SavedPage`]:
Cópia para leitura sem conexão, com a data da visita, o texto, os links e os dados conhecidos dos cartões.
