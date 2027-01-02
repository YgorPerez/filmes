# Fixture

Mini Catálogo e repo de dados fictícios. Títulos, diretores e IDs são inventados (`tt90xxxxx`, `Q90xxxxx`) para nunca se confundirem com dado real. Os testes fixam hoje em 2026-11-20.

## catalogo/

Cada `<tabela>.csv` vai direto para a tabela de mesmo nome do banco, na ordem do esquema. O cabeçalho nomeia as colunas; célula vazia vira NULL; `fato_id`, se a tabela tiver e o CSV não, sai do hash da linha. CSV sem tabela no esquema é erro de `reconstruir`.

Os IDs de filme seguem `tt90DDNNN`: `DD` é o diretor (`Q90000DD`), `NNN` a ordem dentro dele. Os filmes acrescentados por ticket a partir do #55 usam `tt900TTNN`, com `TT` o número do ticket (`tt90055NN`, `tt90056NN`, `tt90058NN`), e não seguem essa regra.

| Diretor | Filmes | Notas do Bruno | Para que serve |
|---|---|---|---|
| Helena Prado (01) | 101–106 | 5 (2025), 4,5 (2024), 4 (2023) em 101–103 | 3 Notas altas: caminho forte. 106 tem 600 votos, abaixo do mínimo |
| Otávio Lins (02) | 201–203 | 4,5 e 4 em 201–202 | 2 Notas altas: moderada |
| Marta Quintal (03) | 301–303 | 4 em 301, 3,5 em 303 | 1 Nota alta: fraca; 3,5 é semente fraca a favor |
| Rui Tavares (04) | 401–403 | 5 (2019), 4 (2018) | Notas antigas: a Força fica, a contribuição decai pela meia-vida (#173) |
| Caio Brandão (05) | 501–503 | 1 e 2 | Notas baixas: Evidência contra |
| Lia Moura, Tomás Reis, Beatriz Sá, Jorge Amaral (06–09) | 601–903 | nenhuma | Sem Fato para o Bruno. 903 tem 999 votos |
| Sofia Rangel (18) | 1801–1803 | nenhuma | Alvo de Declarado, Relato e Veto nos testes de Pessoa (#18) |

Toda Nota é também Já visto: o filme a que alguém deu Nota leva "já viu" contra (forte) para essa Pessoa e cai na ordem.

Entidades que não são diretor, com IDs `Q90018NN` (faixa do #18), só no predicado indicado:

| Entidade | Predicado | Filmes |
|---|---|---|
| Terror (Q9001801) | genero | Porão Escuro (1801), A Casa do Fim (1802), Explosão Final (502) |
| Comédia (Q9001802) | genero | Risos de Domingo (1803), Pequenos Milagres (601) |
| Davi Couto (Q9001803) | elenco | Risos de Domingo (1803), Casa Cheia (602) |

Essas entidades não ligam a Nota nenhuma do Bruno, então não mudam o top 5 dele.

Veto a gênero com subgêneros (#48, `test_veto_subgeneros.py`). Os filmes `tt90048NN` não têm diretor nem Nota, e ficam entre os só com palpites. Romance usa o QID real (Q1054574) porque `filmes/catalogo/generos.py` liga o Romance do IMDb a ele. `subclasses_wikidata.csv` faz comédia romântica (Q9004801) subclasse de romance e de comédia (Q157443), e comédia de recasamento (Q9004802) subclasse de comédia romântica.

| Filme | Gênero | Caminho de um Veto a romance |
|---|---|---|
| Carta de Amor (4801) | romance (Wikidata) | direto |
| Amor em Paris (4802) | comédia romântica (Wikidata) | subgêneros |
| Casar de Novo (4803) | comédia de recasamento (Wikidata) | subgêneros, dois níveis abaixo |
| Baile de Formatura (4804) | Romance (IMDb) | gênero do IMDb |

Maré Baixa (102) também tem Romance no IMDb e sai pelo mesmo caminho.

Caminho de conteúdo por outros predicados (`test_caminho_conteudo.py`). Cada filme liga às Notas do Bruno por um predicado só, com entidade `Q90019NN`:

| Filme | Predicado e entidade | Liga a |
|---|---|---|
| Maré Cheia (1901) | roteiro, Ana Ruiz | O Farol de Areia (101) |
| Voo Noturno (1902) | elenco, Rita Lobo | Ponte Aérea (201) |
| Fronteira II (1903) | serie, Trilogia da Fronteira | Fronteira (401) |
| Poeira (1904) | genero, faroeste | 101, 102, 103 e Jardim Suspenso (301): quatro Notas altas, que no gênero ficam em metadado fraco |
| Escala em Lisboa (3501) | elenco, Rita Lobo | Ponte Aérea (201), como Voo Noturno, mas Rita Lobo está fora dos 3 primeiros créditos |
| Mar Aberto (4901) | serie, Os 100 melhores filmes segundo a Revista Tela (`Q9004901`) | Fronteira (401), mas a lista não está em `series_de_filmes.csv` e a aresta sai na reconstrução. Tem 1.000 votos, o mínimo, para ficar depois dos outros filmes só com palpites; entra no `--quantos 100` de `test_grupo.py` e de `test_caminho_conteudo.py` |

`series_de_filmes.csv` diz quais entidades de série são série de filmes: só a Trilogia da Fronteira. Uma série nova na fixture precisa de linha ali, senão a aresta dela some.

Créditos do IMDb (`elenco_principal_imdb.csv`, `atores_imdb.csv`): os 3 primeiros atores de Voo Noturno e de Escala em Lisboa. Rita Lobo (`nm9001902`) é o segundo crédito de Voo Noturno, e a Evidência fica só com o teto do elo (moderada); em Escala em Lisboa os três primeiros são outros, e ela vale no máximo fraca. Também Coxia (`tt9005504`), com Duda Alves (`nm9005501`) no primeiro crédito, para o teto do elenco no metadado agregado (#55). Os demais filmes não têm créditos, e a régua deles não muda.

Ficha técnica (#558): Ficha Completa (`tt9055801`) tem uma entidade `Q90558NN` em cada predicado que a Ficha mostra (diretor, roteiro, fotografia, produtor, música, país, estúdio, distribuidora e quatro de elenco), dois idiomas originais, ClassInd 14 e MPA R. `rotulos_wikidata.csv` dá à fotógrafa um rótulo em português e ao produtor só o inglês e o `mul`, para a ordem dos rótulos. No IMDb, o segundo crédito (`nm9055899`) não tem item no Wikidata e fica fora do elenco. Ficha Vazia (`tt9055802`) não tem nada além do título. Os dois têm 500 votos e nunca são Candidatos.

Equipe do Wikidata (#3811): Ficha da Equipe (`tt9381101`, 500 votos, nunca Candidato) tem só a montadora Noemi Prado (`Q9381111`), o figurinista Tito Vidal (`Q9381112`) e a diretora de arte Olga Serra (`Q9381113`). Em `gravacoes/catalogo/`, A Lista de Schindler tem os três em `wikidata-equipe.json`, e a Cracóvia como local de filmagem (P915) em `wikidata-conteudo.json`, que não pode sair como montagem.

Números do TMDB no Wikidata (#3819): `gravacoes/catalogo/wikidata-tmdb.json` dá a Steven Spielberg (`Q8877`) o P4985 488 e à Universal (`Q168383`) o P11806 33. É por ele que `tmdb-person-488` leva à página do Spielberg. A Universal não está nas outras gravações, então a linha dela fica fora de `itens_tmdb`.

Palavras-chave do TMDB (#1404): `tests/fixture/tmdb_keywords/` também fica fora do catálogo, e `test/recommendation/tmdb-keywords.test.ts` a acrescenta a uma cópia. São quatro Candidatos recentes (2022 a 2025) com palavras-chave: Volta ao Começo (`tt9140401`), Mesmo Dia de Novo (`tt9140402`) e Outro Loop (`tt9140403`) não têm genoma; Loop com Genoma (`tt9140404`) tem `writers` no genoma e por isso fica com ele. "feel good" se junta pelo nome a "feel-good" (o Clima leve), "time loop" e "heist" só existem no TMDB, "repeating day" tem rótulo só por causa da fixture e "aftercreditsstinger", em todos os quatro, é escondida e tem raridade 0. Volta ao Começo e Mesmo Dia de Novo dividem ainda "pocket universe", sem entrada em `tag_labels.toml`, e "great", escondida: pesam na Parecença e nunca aparecem.

Tags da Ficha (#565): `tests/fixture/film_tags/` fica fora do catálogo da fixture, e o teste a acrescenta a uma cópia, para não mexer na média das tags do genoma dos outros filmes. Tags do Genoma (`tt9056501`) tem oito tags só dela no genoma, uma escondida (`great`) e uma sem rótulo (`made up tag`), e uma do MovieLens que o genoma vence; Genoma Fraco (`tt9056503`) tem uma tag abaixo de 0,6; Tags do MovieLens (`tt9056502`) só tem tags do MovieLens, uma com 2 usuários e duas com o mesmo rótulo (`007`).

Notas de outras Pessoas, para os testes de grupo (`test_grupo.py`):

| Pessoa | Notas | Para que serve |
|---|---|---|
| Iara | 3 em O Farol de Areia (101), 4 em Fronteira (401) | Fraca a favor nos outros de Helena Prado, moderada nos outros de Rui Tavares. Sobre 101 e 401 em si, só o Já visto da própria Nota. Bruno e Iara discordam em As Horas Lentas e quase concordam em A Volta do Mar: a Regra padrão e a média simples ordenam os dois ao contrário |
| Rosa | 5 em Ensaio Geral, 4,5 em Bastidores e em Ato Final (`tt9005501`–`03`) | Teto do elenco no metadado agregado (#55): Duda Alves e Clara Bastos em 3 Notas altas. Recomenda sozinha; para os outros, os filmes dela são só palpites |
| Teo | nenhuma | "sem fato" em todo filme |
| Quim | 5 em Ponte Aérea (201), 3,5 em Maré Baixa (102), 4,5 em Barulho (501), 2 em Fronteira (401) | Testes de Satisfação (`packages/engine/test/sessions/satisfaction.test.ts`). Com o Bruno, o Quim é o mínimo em As Horas Lentas e em A Volta do Mar, e o Bruno é o mínimo em Asfalto Quente: quem saiu menos satisfeito faz subir os filmes dele |

País (`pais`, P495) só para o filtro da Galeria (#554), que nenhum Elo usa: Brasil (`Q9055401`) em O Farol de Areia (101), Maré Baixa (102) e Cidade de Vidro (103); Portugal (`Q9055402`) em Maré Baixa e Inverno em Lisboa (402).

País do filme (#1155): `tests/fixture/config/official_languages.toml` diz que o português é oficial no Brasil e em Portugal e o francês na França (`Q9115501`). O Farol de Areia (101) tem um país só e fica com ele. Maré Baixa (102), em português, do Brasil e de Portugal, é o empate: vale o primeiro listado, o Brasil. Ponte de Pedra (`tt9115501`), de Portugal e da França nessa ordem e em francês, é da França. Chuva em Quioto (`tt9115502`), da França e do Brasil e em japonês, que a tabela não tem, fica com o primeiro listado, a França. Os dois têm 500 votos e nunca são Candidatos. Ficha Completa (`tt9055801`) continua de Terra Firme, o único país dela.

Os filmes de Lia Moura, Tomás Reis, Beatriz Sá e Jorge Amaral não ligam a Nota nenhuma: são os filmes só com palpites, que completam a lista com `--quantos 50`.

### Régua por percentil (#172)

`notas_movielens.csv` é a população do MovieLens da fixture: 50 notas inventadas, distribuídas para que, com os cortes de `[rating_percentile]` em `config/weights.toml`, a leitura pela população dê o que a régua absoluta antiga dava (5 e 4,5 forte, 4 moderada, 3,5 e 3 fraca a favor, 2,5 fraca contra, 2 moderada contra, 1,5 ou menos forte contra). Toda Pessoa da fixture tem menos de 20 Notas, o mínimo, e é lida por ela; assim as tabelas acima continuam valendo. Os testes da escala própria baixam o mínimo (`weightsWith`) para o Bruno, com 11 Notas, ser lido pelas dele: 5 forte, 4,5 moderada, 4 fraca, 3,5 fraca contra. Mudou um corte em `weights.toml`? Refaça esta distribuição.

### Vizinhos de gosto (#174)

`notas_gosto_movielens.csv` é a amostra de usuários do MovieLens da fixture, com a Fonte em `fonte_gosto_movielens.csv`. A etapa `71_escalas_de_gosto` calcula o percentil de cada nota na escala do próprio usuário.

| Usuário | Notas | Para que serve |
|---|---|---|
| 10, 20 e 30 | As de Bruno em 101, 102, 103, 201, 202, 401, 501 e 503, quase iguais às dele; 5, 4,5 e 5 em Pequenos Milagres (601); 1, 1,5 e 2 em Deserto Branco (701) | Os vizinhos mais próximos do Bruno: a favor de 601, contra 701 |
| 40 | Os mesmos 8 filmes ao contrário do Bruno; 1 em 601 e 5 em 701 | Vizinho distante: só entra com `k` 4 ou mais |
| 50 | 5 em 101, 4,5 em 102, 1 em 601 | Divide só 2 filmes com o Bruno |
| 60 | Como o Bruno em 101, 202 e 501, ao contrário em 401 (a Nota dele de 2019); 3 em 701 | Divide 4 filmes com o Bruno: com o Decaimento, a Nota velha pesa menos e ele entra entre os 3 mais próximos (`min_shared` 4) |
| 210, 220 e 230 | As da Rosa em 5501, 5502 e 5503, quase iguais às dela; 5 em Curta Luminoso, Arquivo Vivo, Noite de Lobos e Riso Solto (`tt90528NN`) | Os vizinhos da Rosa com `min_shared` 3, para o que a Aposta pode ser (#528, desfeito no #999). Não dividem filme com o Bruno |

Ninguém divide 10 filmes com o Bruno, o `min_shared` de `config/weights.toml`, então os outros testes não veem esse caminho. Os testes dele baixam `k` e `min_shared`.

### Sinais de Review (#21)

Os filmes `tt90010NN` e `tt90011NN` não têm diretor. Eles se ligam às Notas só pela tabela `vizinhos`, e cada um tem pelo menos uma Evidência do Bruno, para não virar filme só com palpites nos testes de grupo.

Vizinhança item-item (`vizinhos.csv`, `test_vizinhanca.py`):

| Filme | Vizinho de (base, ambos) | Para que serve |
|---|---|---|
| A Casa das Marés (1001) | O Farol de Areia (3104, 1987); Cidade de Vidro (600, 120) | 64% de 3.104: forte. 20% fica fora |
| Segunda Chamada (1002) | Maré Baixa (250, 112) | 44% de 250: moderada |
| O Mapa Rasgado (1003) | Maré Baixa (40, 12); O Farol de Areia (25, 20) | 30% de 40: fraca. Base 25 fica fora |
| Luz de Inverno (1004) | Rio Abaixo (900, 630); Fronteira (1000, 650) | Seriam fortes; a semente limita a fraca (3,5) e a moderada (5 de 2019). A Iara também deu 4 a Fronteira |
| Ruído Branco (1005) | Barulho (700, 490); Fronteira (150, 63) | Barulho levou 1 do Bruno e não é semente. Fronteira dá moderada ao Bruno e à Iara |
| Porto Seguro (1006) | Cidade de Vidro (600, 240) | 40% exatos: já é moderada |
| Canal Fundo (1007) | Cidade de Vidro (600, 150) | 25% exatos: já é fraca |

A taxa de base de cada Candidato (`altas_movielens.csv`, #519) é escolhida para cada linha acima manter a Força de antes, agora lida pelo lift: 30% para A Casa das Marés e Luz de Inverno, 25% para Segunda Chamada, Ruído Branco, Porto Seguro e os `tt90067NN`, 22% para O Mapa Rasgado e os `tt90011NN`, 20% para Canal Fundo. Sala de Espera (51901) é semente de Arrasa-Quarteirão (51911) e Sessão da Meia-Noite (51912), os dois com 240 de 600 (40%): o primeiro tem taxa de base de 40% (lift 1, sem Evidência), o segundo de 16% (lift 2,5, forte). Os três têm 900 votos, abaixo do mínimo de `[catalog]`: só são Candidatos no teste que baixa o `min_votes`.

Recomendações do TMDB (`recomendacoes_tmdb.csv`, #1406): As Horas Lentas (104), sem linha em `vizinhos`, recomenda Obra-Prima (5605), também sem linha, e A Casa das Marés (1001), que tem; O Farol de Areia (101), com linha em `vizinhos`, recomenda As Horas Lentas. Esses pares cobrem a Evidência de reserva e as recusas pelo MovieLens no seed e no Candidato.

Num dump real, a base é a mesma em todas as linhas de uma semente. Aqui não: O Farol de Areia tem 3.104, 50 e 25. O motor lê a base de cada linha, então isso não muda nada, e as linhas antigas ficam como estão.

Tags, genome e gênero (`tags_movielens.csv`, `genoma.csv`, `test_clima.py`). Todos são vizinhos de O Farol de Areia por (50, 15), o que dá Evidência fraca igual ao Bruno e à Iara: no gosto, empatam, e só o bônus e os votos os separam.

| Filme | Votos | Tags (usuários) | Genome | Gênero |
|---|---|---|---|---|
| Dia de Feira (1101) | 13000 | feel-good (14), funny (12), enemies to lovers (3, #587) | suspense 0,8 | comédia |
| Tarde de Domingo (1102) | 11000 | feel-good (5) | | |
| Bolo de Fubá (1103) | 10500 | feel-good (2) | feel-good 0,85; suspense 0,799 | |
| Pipa no Céu (1104) | 10200 | | feel-good 0,70; feel good movie 0,50 | |
| Carnaval de Rua (1105) | 10100 | | suspense 0,6 | comédia |
| Sessão Maldita (1106) | 10050 | so bad it's good (12) | | |
| Silêncio no Lago (1107) | 10020 | meditative (12) | slow 0,90 | |
| Outro Dia Qualquer (1108) | 30000 | tense (2) | suspense 0,599 | |
| Quermesse (1109) | 9000 | feel-good (10) | | |
| Piquenique (1110) | 8900 | feel-good (3) | | |

Dia de Feira é o único filme com "enemies to lovers": a tag pedida (`tags`, `onlyTags`, #587) o põe à frente de Outro Dia Qualquer e deixa só ele.

Outro Dia Qualquer tem mais votos. Sua tag e seu escore ficam abaixo dos pisos, então ele fica à frente dos demais quando empatam sem bônus.

Filmes `tt90530NN`, para o Clima com gênero do IMDb nas tags (#530): Trincheira Fria (53001, Drama e War) e Cerco Noturno (53002, Thriller) têm "tense" 0,95 no genoma, e só o segundo é tenso; Labirinto de Espelhos (53003, Action e Sci-Fi) tem "twist ending" 0,95 e "mindfuck" 0,92, fora do pra pensar; O Peso do Silêncio (53004, Drama) tem "philosophical" 0,9, que o sustenta. Os quatro têm 900 votos: só são Candidatos no teste que baixa o `min_votes`.

Filmes `tt90535NN`, para o gênero em comum no caminho de conteúdo (#535): Ensaio Aberto (53501, Drama) e Bastidores do Farol (53502, Documentary) são de Helena Prado, cujas Notas do Bruno são em dramas. O primeiro fica com o teto do diretor; o documentário, sem gênero em comum, fica com Evidência no máximo fraca. Os dois têm 900 votos: só são Candidatos no teste que baixa o `min_votes`.

Filmes `tt90528NN`, para o que a Aposta pode ser (#528, desfeito no #999): Curta Luminoso (52801, Comedy e Drama, 1h10), Arquivo Vivo (52802, Comedy e Documentary), Noite de Lobos (52803, Horror) e Riso Solto (52804, Comedy) são as Apostas da Rosa pelos vizinhos 210, 220 e 230, e a semente `rosa-68` os sorteia nessa ordem. Contrarregra (52805, Comedy), de Clara Bastos, a diretora das Notas dela, entra na lista. Os cinco têm 900 votos: só são Candidatos no teste que baixa o `min_votes`.

O gênero comédia usa o QID real (`Q157443`), porque o vocabulário de Climas (`config/climas.toml`) aponta para QIDs reais. Tags e QIDs da fixture têm de existir nos vocabulários de `config/`; trocar uma tag de lá pode quebrar `test_clima.py`.

### Restrições

Tabelas que só as Restrições da Sessão leem. Os filmes são os de cima; a tabela completa do que passa em cada idade está no começo da seção de criança de `tests/test_restricoes.py`.

- `idiomas_originais.csv`: português nos filmes de Helena Prado (101–105) e em Jardim Suspenso (301, que também é espanhol); inglês em 201–203 e 401; espanhol em 302. Os outros não têm idioma e saem quando se pede um.
- `classificacoes.csv`: um rótulo por sistema, como a fonte escreve ("12A", "FSK 6", "tous publics"). A etapa `60_faixas_etarias` converte para `faixas_etarias`. Há um caso de cada regra: ClassInd que vence o MPA (104), faixa mais alta entre dois sistemas (105), "livre" do CNC e da EIRIN ignorados (102, 203), faixa 6 (103, 403, 503).
- `adultos.csv`: Jardim Suspenso (301) tem isAdult no IMDb.
- Sem classificação local: 201, 203 (só EIRIN G), 302, 402. Numa Sessão com criança, esses dependem do OMDb.

### Cabeçalho do filme

- `generos_imdb.csv`: gêneros do IMDb como o title.basics escreve, na ordem dele. Têm gênero 101–105 e 403; Noite de Estreia (203) não tem, para o caso da lista vazia. Nada lê esta tabela fora do cabeçalho, então acrescentar gênero não muda a ordem.
- `filmes.csv`, coluna `nota_imdb`: só As Horas Lentas (104) tem nota (7,4); os outros saem com `nota_imdb` nulo.

### Série na ordem (#165)

Filmes `tt90165NN`, sem diretor, com 1.000 votos, para `series-order.test.ts`. As séries estão em `series_de_filmes.csv` com a raiz (Q24856, série de filmes; Q196600, franquia), e as datas de estreia em `estreias.csv`. A Trilogia da Fronteira (Q9001903) ganhou a raiz Q24856; os filmes dela não têm data, então a regra não mexe neles.

| Filme | Série | Estreia | Quem viu |
|---|---|---|---|
| Cais (9016501) | Trilogia do Cais (Q9016501), série de filmes | 2010-05-07 | ninguém |
| Cais 2 (9016502) | Trilogia do Cais | 2012-06-15 | Rosa (Nota 3, que não é semente de 4+) |
| Cais 3 (9016503) | Trilogia do Cais | 2014-07-04 | ninguém |
| Cais: Origens (9016504) | Trilogia do Cais | sem data: não vem antes nem depois de nenhum | ninguém |
| Estelar (9016511) e Estelar: Retorno (9016512) | Universo Estelar (Q9016502), franquia | 2001 e 2005 | ninguém: a franquia não conta |
| Lado A (9016521) e Lado B (9016522) | Díptico dos Lados (Q9016503), classe Q9016504 sob série de filmes | os dois 2018-03-10 | ninguém: mesma data, nenhum vem antes |

Na regra padrão, para quem não viu nada (o Teo, o Bruno) saem Cais 2 e Cais 3; para a Rosa sai só Cais 2, porque ela viu Cais 2, o anterior de Cais 3. Com "todos os anteriores", Cais 3 também sai para ela, que nunca viu Cais.

## config/

Arquivos que a fixture põe por cima do `config/` do repositório (o global-setup do motor os copia depois dele). Só `film_groups.toml`: os grupos da Escolha de grupo (#415) do repositório são filmes reais, que o Catálogo da fixture não tem, e sem grupo nenhum o Link da Sessão pulava a Escolha de grupo (#940). Os quatro daqui usam filmes da fixture com votos, e um teste que quer outros grupos escreve os seus na cópia.

## gravacoes/

Respostas das fontes sob demanda como a API devolve, em `<fonte>/<tconst>.json`. Os testes ligam com `FILMES_GRAVACOES` e uma chave qualquer; arquivo ausente vale como "a fonte não conhece o filme". Uma falha de rede se grava em `<fonte>/<chave>.falha.json` (`{"motivo": "Connection reset by peer", "vezes": 2}` falha duas vezes e depois lê `<chave>.json`; sem `vezes`, falha sempre). A fixture não tem nenhuma: `test_fila_reprocessar.py` cria as suas numa cópia das gravações.

- `omdb/`: Vento Norte PG, Noite de Estreia PG-13, Inverno em Lisboa Not Rated, Jardim Suspenso G. Ponte Aérea não tem arquivo.
- `ddd/`: o tema "a dog dies" tem 12 sim e 2 não em As Horas Lentas, 3 e 2 em A Volta do Mar (os dois saem), 1 e 14 em Sal e Ferrugem, 2 e 0 em Cidade de Vidro (poucos votos), 3 e 3 em Noite de Estreia (empate). O Farol de Areia só tem "there are jump scares"; Maré Baixa não tem arquivo.
- `tmdb/find-<tconst>-pt-BR.json`: respostas do `/find` com `language=pt-BR`, de onde saem capa, título em português e sinopse. `find-tt0133093-pt-BR.json` (Matrix) foi gravada do TMDB em 2026-11-21; as outras copiam o formato dela. As Horas Lentas tem pôster e sinopse de duas frases; Sal e Ferrugem vem sem pôster, com o título "Sal & Ferrugem" e um "Dr." na primeira frase; Noite de Estreia vem sem pôster e com o overview vazio; os demais não têm arquivo. `tmdb/provedores-<id>-BR.json` são as respostas de `/movie/<id>/watch/providers` (#478), no formato do TMDB: As Horas Lentas tem no Brasil assinatura (Claro video e Netflix, fora da ordem de `display_priority`), grátis, aluguel (um sem logo) e compra, e um Hulu nos EUA; Sal e Ferrugem só tem os EUA; Noite de Estreia não tem arquivo, e sai sem nada no Brasil. Dos Lançamentos (`tmdb/lancamentos-*-BR.json`, com os `genre_ids` do TMDB), Pequenos Milagres (64001) está na Netflix por assinatura e Deserto Branco (64004) só no aluguel da Apple TV; Ventania (64002) não tem arquivo (#1543). Os `tmdb/externos-<id>.json` dos Lançamentos dão o tconst: Pequenos Milagres e Deserto Branco já estão no Catálogo, Guardiões: Hora Final (64006, tt9200601) e Longe Demais (64005, tt9200602) entram nele como Filmes acrescentados quando a lista é lida (#2459), e os `tmdb/ficha-<id>.json` deles dão a linha que um `rebuild` lhes dá fora dos dumps (#2460); Ventania vem com `imdb_id` nulo e fica fora. `tmdb/provedores-tv-<id>-BR.json` é a de `/tv/<id>/watch/providers` (#531): a série Vila Serena está no Globoplay. `tmdb/find-<nm|Q>-pt-BR.json` e `tmdb/pessoa-<id>-<língua>.json` são as da página do nome (#1536), inventadas: Rita Lobo (nm9001902) tem foto, nascimento e só a biografia em inglês; Helena Prado (Q9000001, sem nconst) não tem foto e tem a biografia em português; os outros nomes não têm arquivo. Os outros arquivos de `tmdb/` são do import do Letterboxd, descrito abaixo.
- `tmdb/estreias-tv-servicos-BR.json` e `tmdb/estreias-tv-populares.json`: respostas do `/discover/tv` (#4082), no formato do TMDB, inventadas. Luzes do Porto (65001, `tt9408201`) estreou em 2026-11-15, está na Netflix e é 12 anos; A Casa do Penhasco (65003, `tt9408203`) estreia em 2026-12-25, só é popular e não tem classificação brasileira; Feira Livre (65002) não tem ID do IMDb; Fora de Estação (65004) estreou antes da janela.
- `tmdb/temporadas-novas-*.json` (`/discover/tv` por `air_date`) e `tmdb/temporadas-tv-<id>.json` (`/tv/<id>` com `external_ids`): as temporadas novas dos Lançamentos (#4085), inventadas. A 4 de Vila Serena (9501) estreia em 2026-12-03 e vem para todos; a 2 de Estação Norte (9503) estreou em 2026-11-17 e não está em lista nenhuma: só a recebe quem a acompanha, a Vera. As datas não são as do Catálogo, que tem a 2 de Estação Norte em 2017.
- `tmdb/extras-tv-9501.json`: a resposta de `/tv/<id>` com `credits` e `images` (#3178) para Vila Serena, no formato do TMDB. Nina Teles, que está no elenco do Catálogo, tem foto; Otávio Reis, que não está, vem sem foto e antes dela na lista, com `order` maior. Das quatro imagens largas, as em inglês e em português têm mais votos do que as sem idioma, e a escolhida é a mais votada sem idioma. O Vale Calado não tem arquivo.
- `addons/<addon>-movie-tt0063350.json` e `legendas/`: respostas dos add-ons do Finder e das fontes de legenda, no formato em que elas chegam. Todo nome de arquivo é de um filme em domínio público (A Noite dos Mortos-Vivos, `tt0063350`; Nosferatu, `tt0013442`; A General, `tt0017925`) ou, em série, de Estação Norte (`tt9050703`), que é inventada. Grupos, sites, hashes e falas também são inventados. Uma gravação nova segue a mesma regra e guarda do original só o que o teste lê: resolução, codec, tamanho, idiomas, pontuação. Os três filmes não estão no Catálogo da fixture; os testes passam o id direto.
- `../publications/`: o que o Nyaa, o AnimeTosho e um add-on publicaram em dezembro de 2026 dos sete grupos do #6356. São registros públicos reais, a exceção à regra acima: a regra da data (#6362) se prova com as datas e os nomes de verdade. Sem rastreadores nem links.

- `catalogo/`: trechos dos TSVs do IMDb e das respostas SPARQL JSON do QLever, coletados em 2026-11-20. Exercitam o corte de 100 votos, a exclusão de adultos, a ponte de IDs, o elenco, os créditos do `title.principals` (Schindler's List, Matrix e Miss Jerry) e o P345 de dois atores, os idiomas e os rótulos reais de classificação. `atualizar` lê essas gravações em vez de acessar a rede. O P179 de Matrix (The Matrix series, `Q1210827`) e a linha dela em `wikidata-series.json` são reais, de 2026-11-21; a variável `raiz` dessa linha (Q24856) entrou no #165, com o que a consulta nova responde para uma série que é instância direta de série de filmes. As datas P577 de Schindler's List em `wikidata-ids.json` têm um 1993-01-01, a data só com ano do Wikidata. O P179 de Schindler's List para a lista da BBC (`Q26705935`) é inventado: a lista existe, mas o filme não está nela. Serve para a aresta que a reconstrução tira.

- `anime/`: trechos do `mappings.min.json` do AniBridge (MIT) e do `anime-list-full.json` do Fribb (ODbL), baixados em 2026-12-27, para o mapa de anime (#4184). Os IDs são reais: Attack on Titan (duas temporadas partidas em duas), o OVA dele, Virgin Fleet (um OVA com título próprio), Naruto (numerado do 1 ao 220) e A Viagem de Chihiro. Nenhum está no Catálogo da fixture; cada teste escreve as temporadas que usa.

## embeddings/

Os Vetores do enredo (#1412) sem modelo: `texts.jsonl` é o que o `pnpm embeddings prepare` escreveria para Two Days, Schindler's List e Matrix, com o modelo inventado `fake/tiny-embedder` e o sha256 de cada texto, e `vectors.jsonl` o que o `run.py` da GPU devolveria, vetores de 4 dimensões e norma 1 escolhidos para a quantização dar números redondos: as escalas são 1, 0,6, 0,8 e 0,5, e Matrix vira `[127, 0, 0, 0]`.

## dados/

Repo de dados fictício. Cada teste trabalha numa cópia, então comandos podem escrever nele.

As chaves do frontmatter estão em inglês (ADR 0002), como no filmes-dados; o corpo da Pessoa continua em português.

- `people/bruno.md`: o Dono (`owner: true`, apelido `eu`), com `email: bruno@example.org`, que entra no login online (#112).
- `people/iara.md` e `people/teo.md`: Pessoas para os testes de grupo. A Iara tem `email: iara@example.org` sem ser Dona: o login a recusa (#112).
- `people/vera.md`: a segunda Dona (`owner: true`, `email: vera@example.org`), sem Nota, para os testes com dois Donos (#131): cada uma entra no login, e sem login "dono" é o primeiro Dono por slug, o Bruno.
- `people/quim.md`: Pessoa para os testes de Satisfação; tem uma pergunta aberta sobre a Helena Prado (Q9000001), para os testes de perguntas abertas (#62).
- `people/rosa.md`: Pessoa do teste do teto do elenco no metadado agregado (#55).
- `episodes/vera.md`: o histórico de episódios da Vera (#513): T1E1 e T1E2 de Estação Norte (tt9050703), um com nota e outro sem data; o Progresso dela aponta para T2E1.
- `households/casa-do-bruno.md`: a Casa do Bruno (#485), com o Bruno, a Iara e o Teo, criada pelo Bruno em 2026-11-01. A Vera, Dona fora dela, não a vê: serve para o isolamento entre Donos.
- Não há `sessions/`: os testes criam as Sessões com `recomendar` e `feedback`, ou escrevem o arquivo direto quando precisam de várias datas (veja `satisfaction.test.ts`).

Os testes de Pessoa (#18) criam a Ana pela CLI e escrevem a Carol direto no repo de dados do teste; nenhuma das duas fica na fixture.

## Para estender

Acrescente linhas e filmes novos com IDs novos (um diretor novo `10`, `11`... ou filmes `tt90DD9NN`) em vez de mudar os existentes: outros testes contam com eles. Uma Pessoa nova é um arquivo em `dados/people/`, com as chaves em inglês; as Notas dela vão em `catalogo/notas.csv`. Se a mudança alterar o top 5 do Bruno, rode a suíte inteira e ajuste a tabela acima.

## Export do Letterboxd

`letterboxd/olga/` tem os cinco CSVs no formato de export. Os testes montam o ZIP
no diretório temporário. Uma review tem HTML, vírgulas e aspas. A outra tem duas
linhas. As tags de O Farol de Areia aparecem tanto no diário quanto na review.

- O Farol de Areia, Maré Baixa, Cidade de Vidro, Noite d'Estreia e Jardim Suspenso
  vêm de `catalogo/slugs_letterboxd.csv`. Maré Baixa tem um homônimo de 1980 e
  precisa do sufixo de ano. Cidade de Vidro foi cadastrada no export com um ano
  de diferença. Jardim Suspenso só está na watchlist.
- Linha Cruzada (802) também está em `slugs_letterboxd.csv`, para o diário de
  dois anos da Olga nas Estatísticas (#614).
- Rio Abaixo tem um homônimo com ano incompatível no Wikidata. O TMDB acha o
  título em 2015, um ano depois do export, e devolve o tconst em `externos-9101.json`.
- A Longa Série tem só ID de série no Wikidata. Gambito só tem resultado na
  busca de séries do TMDB. Os dois são descartados.
- Vento Norte fica na fila com dois candidatos do TMDB. Confirmar o primeiro
  usa `externos-9102.json`. Filme Perdido também fica na fila, sem candidato.
  A fila mostra a ficha de cada candidato (`ficha-9102.json`, brasileiro, de
  Helena Prado; `ficha-9103.json`, alemão, sem sinopse em português), para
  separar os dois (#274).

### Série e curta homônimos (#53)

`test_letterboxd.py` monta um `watched.csv` no diretório temporário com estes títulos:

- Dama do Lago (2017): o filme 9301 tem 2 votos e a série 9302 tem 540. Vira minissérie.
- Porto Seguro (2019): o filme 9311 tem 820 votos e a série 9312 tem 31. Resolve para `tt9009311`.
- Eco (2021): 9321 é curta de 6 min sem votos e 9322 é longa de 98 min com 4 votos (`detalhes-<id>.json`). Resolve para `tt9009322`.
- Duas Margens (2022): os dois candidatos são curtas. Ficam os dois, e o item vai para a fila.

### Nada triste (#42)

`test_restricao_tristeza.py`. Sinais de tristeza e de tema pesado em filmes sem Nota de ninguém, com as tags e os QIDs reais de `config/tristeza.toml`:

| Filme | Sinal | Com `--sem-tristeza` |
|---|---|---|
| Pequenos Milagres (601) | tags.csv "sad", 5 usuários | sai |
| Casa Cheia (602) | tags.csv "sad", 2 usuários | passa |
| Deserto Branco (701) | genome "tearjerker" 0,6 | sai |
| A Última Estação (702) | genome "sad" 0,59 | passa |
| Os Inquilinos (901) | tags.csv "massacre", 2 usuários | sai |
| Fim de Tarde (902) | `tema` Holocausto (Q2763) | sai |
| Café Amargo (801) | `baseado_em` suicídio (Q10737) | sai |
| Linha Cruzada (802) | `tema` futebol (Q9004201), sem tag | passa |
| Casa Vazia (5801) | tags.csv "grief", 2 usuários | sai |
| Último Verão (5802) | tags.csv "tragic loss", 2 usuários | sai |
| Aliança Partida (5803) | tags.csv "death of wife", 2 usuários | sai |
| Canal Fundo (1007) | tags.csv "sad ending", 3 usuários (#449) | sai |

Os filmes `tt90058NN` (#58) não têm diretor nem Nota, e ficam entre os só com palpites. Cada um tem só uma das tags de luto de `[tema_pesado]`.

"sad" e "tearjerker" estão no Clima "pra chorar"; nenhum teste pede esse Clima. As tags de "sozinho" (bleak, depressing) ficaram de fora de propósito, para não mudar quem é filme só com palpites.

## Export do Trakt

`trakt/` tem os JSONs do Raw Export do Trakt do Teo; os testes montam o ZIP. `ratings-movies.json` e `watched-history-1.json` são os filmes (#101); o episódio de A Longa Série do histórico não tem IMDb nem está no Catálogo.

As Séries de TV (#514) vêm de `ratings-shows.json` (Vila Serena com 9; Série Perdida, fora do Catálogo), `ratings-episodes.json` (T1E1 de Vila Serena com 7 e os três episódios de O Vale Calado com 8, 6 e 10, o último sem IMDb: a mediana dá a Nota derivada 8), `watched-history-2.json` (T1E1 de Vila Serena visto duas vezes, T1E2 sem IMDb, achado pela temporada e pelo número, e T1E1 de O Vale Calado) e `watchlist-shows.json` (Estação Norte). `watched-shows.json` é o resumo, que só vale sem histórico.

A leitura pela API (#515) responde de `gravacoes/trakt/`, um arquivo por página, com as contagens que o Trakt manda nos cabeçalhos (`pages` e `count`, #4779): o perfil `teo_trakt` tem as mesmas séries e episódios (`history-episodes-1` é o `watched-history-2.json`), o `teo_sem_episodios` é o mesmo perfil com o histórico de episódios fora do ar (HTTP 503) e a conta conectada (`me`) não tem série nenhuma, nem entre as largadas (`get-me-dropped-shows-1`).

## CSV de avaliações do IMDb

`imdb/vera.csv` está no formato do "Your Ratings" > Export do IMDb, com as colunas que `exportRatings` escreve (#285). A Vera não tem Nota na fixture; os testes importam o CSV para ela ou para uma Pessoa criada no teste.

- O Último Bonde (202) com 9, Rio Abaixo (303) com 7 e Pequenos Milagres (601) com 2: viram Notas 4,5, 3,5 e 1.
- "Cais, Episódio 1" (`tt9028501`) é um episódio de série fora do Catálogo, com vírgula no título: fica de fora do import, no relatório.

## Watchlist do IMDb

`imdb/teo-watchlist.csv` está no formato do export da Watchlist do IMDb, com `Position`, `Const`, `Created` e as colunas `Your Rating` e `Date Rated` vazias (#643). Os testes o importam para o Teo.

- Jardim Suspenso (301), criado em 2025-04-12: watchlist.
- "Cais" (`tt9028502`) é uma série fora do Catálogo: fica de fora do import, no relatório.

## Backup do Simkl

`simkl/SimklBackup.json` está no formato do backup do Simkl (Apps › Export › ".zip archive with .json file", #299), com IDs `simkl` inventados (`91000NN`). Os testes o importam para a Vera, sozinho ou dentro de um ZIP.

- O Último Bonde (202) com 9, pelo ID do IMDb: Nota 4,5 em 2025-03-08 (`last_watched_at`).
- Maré Baixa só com o TMDB 9003, que `slugs_letterboxd.csv` liga a 102: Nota 3. O `last_watched_at` é o "não lembro" do Simkl (`1970-01-01T00:00:01Z`), e a data sai de `user_rated_at`, 2024-07-14.
- Rio Abaixo só com o TMDB 9101, que nada liga offline: com a chave do TMDB, a gravação `tmdb/externos-9101.json` dá 303, e vira Já visto (`completed` sem nota) em 2023-05-01; sem a chave, fica de fora.
- Pequenos Milagres (601) em `plantowatch`: watchlist em 2026-10-02.
- Casa Cheia (602) `completed` sem nota e sem data nenhuma além do "não lembro": Já visto com a data do import.
- Barulho (501) em `dropped`, sem nota: não entra.
- Filme Perdido (`tt9999901`) não está no Catálogo, e Filme Sem Ids, um anime só com o ID do MyAnimeList, não se resolve: os dois ficam no relatório.
- Em `anime`, Deserto Branco (701) com `anime_type: "movie"` e nota 8 vira Nota 4; A Última Estação (702) é `tv` e não entra, nem a série Cais em `shows`.

## Backups do TV Time

`tvtime/` tem os três backups do TV Time (#300, #796), com nomes e colunas dos reais (pesquisa #288). Os testes montam o ZIP: `gdpr-data/` vai dentro da pasta `gdpr-data/`, como no export real; `liberator/` vai na raiz. Os testes importam para a Vera.

`gdpr-data/` é o export GDPR, sem ID de filme. Os filmes são as linhas `movie` de `tracking-prod-records.csv` e se resolvem pelo slug em inglês de `alpha_range_key` e pelo ano de `release_date`:

- O Farol de Areia: assistido em 2023-05-01 e revisto em 2025-01-10, com "great" (4) em `ratings-live-votes.csv`, que vale na revisão. Sai pelo Wikidata.
- Cidade de Vidro: `movie_name` em japonês, e o slug resolve pelo Wikidata. Sem `watch_date_range_key`, a data é a de `created_at`, com "bad" (1).
- Porto Seguro (2019): só o TMDB acha, como no import do Letterboxd. Nota "good" (3).
- Vento Norte (2020) fica na fila com os dois candidatos do TMDB, a mesma entrada da Olga.
- Filme Perdido tem `release_date` 0001-01-01 e fica na fila sem ano.
- Jardim Suspenso é `towatch`: vai para a watchlist.
- "Cais, Episódio 1" é um episódio do formato antigo, sem ID de série, e fica de fora.
- Iscas, que o import nunca lê nem guarda: `emotions-live-votes.csv` (mesmo cabeçalho das notas, daria "wow" ao Farol), `access_token.csv` e `auth-prod-login.csv` (credenciais). Cada uma tem um texto `*-NAO-LER` que o teste procura na cópia guardada.

`tracking-prod-records-v2.csv` tem as Séries de TV (#517), com o cabeçalho real (pesquisa #508): a série pelo ID do TheTVDB (`s_id`), o episódio por `s_no`, `ep_no` e `ep_id`. O `key` e o `uuid` levam `CONTA-NAO-LER`, que a cópia guardada não pode ter, nem `user_id` nem a linha `tracking-stats`. As notas de episódio estão em `ratings-live-votes.csv`, pelo `episode_id`.

- Vila Serena (TheTVDB 390701) e Estação Norte (390703) se acham pelo P4835 de `catalogo/metadados_wikidata.csv`; O Vale Calado (390702), pelo `/find` do TMDB gravado (`find-tvdb-390702`, `externos-tv-9502`); Série Perdida (399999) não se acha e fica no relatório.
- Vila Serena: T1E1 em 2021-02-04 ("ok", 6) e revisto em 2023, T1E2 ("great", 8), T2E1 só com `season_number` e `episode_number`, do formato antigo ("wow", 10), o especial T0E1 e um T4E1 que não está em `episodios`. Sem Nota da série, a mediana 8 vira a Nota derivada.
- Estação Norte: T1E1 com "great", mas a Vera já tem essa linha com nota 7 dada à mão, que fica; T2E1 a termina. Seguida e arquivada, não vai para a watchlist.
- O Vale Calado é `is_for_later`: vai para a watchlist em 2024-02-10.

`liberator/shows.json` tem as mesmas séries: Vila Serena com `id.imdb` (T1E1 com 8; T1E2 sem `watched_at`, que fica "sem data", com 6), Estação Norte só pelo P4835 (T2E1 com 10), O Vale Calado `not_started_yet` (watchlist pelo `created_at`) e Série Perdida, que não se acha. O `uuid` leva `CONTA-NAO-LER`.

`liberator/` é o export do TV Time Liberator: `movies.json` traz o tconst em `id.imdb` e a nota de 1 a 10.

- O Último Bonde com 8 e Rio Abaixo com 10 viram Notas 4 e 5. Pequenos Milagres não tem `watched_at`: o Já visto fica com a data de `created_at`.
- Jardim Suspenso tem `is_watched: false`: vai para a watchlist.
- Filme Perdido tem `imdb: "-1"` e fica na fila, sem ano. Fora do Catálogo (`tt9099999`) não está no Catálogo e sai no relatório.
- `lists.json` é isca: o import guarda só o `movies.json` e o `shows.json`.

`app-export/` é o export do próprio app do TV Time (#796), com as colunas e a ordem dos exports reais das fixtures do Trakt (pesquisa #508): `tvtime-movies.csv`, `tvtime-series.csv` e `tvtime-series-episodes.csv`, com os mesmos filmes, séries e episódios do `liberator/`, sem nota nenhuma (o export do app não tem). O `uuid` e o `series_uuid` levam `CONTA-NAO-LER`, que a cópia guardada não pode ter. Os testes montam o ZIP com os CSVs numa pasta `export/`, e o JSON do app a partir do `liberator/`, sem as notas.

## RSS do Letterboxd

`gravacoes/letterboxd/rss-olga_farol.xml` é um RSS inventado no formato do real
(conferido num RSS público em 2026-11-21), lido por `importar --letterboxd-rss olga_farol`.
Usuário sem arquivo vale como perfil inexistente.

- O Farol de Areia (2012-01-10, 4,5) e Maré Baixa (2015, 2024-02-11, 2) repetem o
  diário do ZIP da Olga; o ZIP importado depois não duplica esses Fatos.
- O Farol de Areia tem uma revisão em 2024-05-05 com 5 que o ZIP não tem.
- Maré Baixa (2014) traz o ID 9002, do homônimo de 1980 (tt9023002): o slug com
  `-2015` daria outro filme, e o ID vence.
- Vento Norte não tem data do diário; vale a data de publicação, 16/07 às 21h
  (-03:00). O ID 9102 resolve por `tmdb/externos-9102.json`, sem passar pela busca
  por título, que daria dois candidatos.
- Uma lista ("Faróis") fica de fora.

### Veto por grupo de tags e nota do IMDb (#56)

Filmes `tt90056NN`, sem diretor nem Nota, para `test_veto_por_tag_e_nota_imdb.py`. O grupo "comédia boba" (`config/vetos_por_tag.toml`) vale para Comédia no IMDb, com relevância 0,7 no Genome ou 10 usuários no tags.csv.

| Filme | Gênero do IMDb | Tag | Para que serve |
|---|---|---|---|
| Turma do Recreio (5601) | Comedy | teen 0,9 (Genome) | sai pelo Genome |
| Piada Pronta (5602) | Comedy | silly, 12 usuários | sai pelo tags.csv |
| Riso Contido (5603) | Comedy | silly 0,69 e 9 usuários | abaixo dos dois mínimos: fica |
| Drama Juvenil (5604) | Drama | teen 0,95 | não é comédia: fica |
| Obra-Prima (5605) | — | — | nota 8,5 e 1.000 votos: o bônus da nota o põe à frente dos outros só com palpites |

As Horas Lentas (7,4) também ganha o bônus da nota; `satisfaction.test.ts` zera o peso para isolar a Satisfação.

### Nada lento (#57)

Os mesmos filmes `tt90056NN` levam "boring", tag do grupo `lento` fora do `grupo_sozinho.toml` (`config/vetos_por_tag.toml`), para `test_sem_lento.py`. O grupo vale para qualquer gênero, com os mínimos do #56.

| Filme | Tag de ritmo | No `--sem-lento` |
|---|---|---|
| Piada Pronta (5602) | boring, 10 usuários | sai pelo tags.csv |
| Riso Contido (5603) | boring, 9 usuários | abaixo do mínimo: fica |
| Drama Juvenil (5604) | boring 0,8 (Genome) | sai pelo Genome, mesmo sendo drama |

### Teto do elenco no metadado agregado (#55)

Filmes `tt90055NN`, de Clara Bastos (`Q9000055`) e com Duda Alves (`Q9005501`, `nm9005501`) no elenco, para o último teste de `test_caminho_conteudo.py`. Só a Rosa deu Nota a eles, então para o Bruno e os outros são filmes só com palpites. Têm 1.000 votos, para ficar no fim entre eles.

| Filme | Nota da Rosa | Para que serve |
|---|---|---|
| Ensaio Geral (5501) | 5 (2025) | três Notas altas no mesmo diretor e no mesmo ator |
| Bastidores (5502) | 4,5 (2025) | |
| Ato Final (5503) | 4,5 (2025) | |
| Coxia (5504) | nenhuma | Candidato: Duda Alves é o primeiro crédito do IMDb. O agregado do diretor sai forte e o do elenco fica no teto, moderada |

### Algo igual X (#67)

Filmes `tt90067NN`, sem diretor nem Nota, para `test_parecido.py` e `mcp/test/parecido.test.ts`. Para o Bruno são só palpites: entre eles, os votos ordenam. Nenhum tem Romance, para não mudar a contagem do Veto a romance. Escrever Cartas e Estrada Afora são as referências.

| Filme | Votos, nota | Genoma | Tags (usuários) | Vizinho de Escrever Cartas | Gêneros do IMDb |
|---|---|---|---|---|---|
| Escrever Cartas (6701) | 5000 | family 0,9, writers 0,85, bittersweet 0,8 | family 20, writers 15 | | Drama, Family |
| Estrada Afora (6702) | 5000 | — | road trip 10 | | Comedy, Drama |
| Mesa de Domingo (6711) | 3000 | family 0,9, writers 0,8, bittersweet 0,75 | family 10, writers 8 | 500, 200 | Drama, Family |
| Rascunho (6712) | 2000 | family 0,6 | | | Drama |
| Pé na Estrada (6713) | 2500 | | road trip 8 | 500, 50 | Comedy |
| Quase Igual (6714) | 3000, 6,5 | como Mesa de Domingo | | | Drama, Family |
| Tinta e Papel (6716) | 1500 | — | family 20, writers 15 | | Drama, Family |

Parecença com Escrever Cartas, do maior para o menor: Tinta e Papel (fora do genoma, com o peso dele redistribuído, empata em tudo o que tem), Mesa de Domingo, Quase Igual (abaixo da nota mínima e fica fora do corte), Rascunho e Pé na Estrada. Com Estrada Afora, que não está no genoma, só Pé na Estrada. Pé na Estrada (Comedy) não divide gênero do IMDb com Escrever Cartas (Drama, Family) e não passa no Parecido só com ela (#534); com Estrada Afora (Comedy, Drama) junto, passa. Sala de Espera (51901), sem gênero, serve de referência para o lift dos vizinhos na Parecença: Sessão da Meia-Noite (lift 2,5) é mais parecida que Arrasa-Quarteirão (lift 1).

Ponto de Partida (6720, 5000 votos, Drama) é referência fora do MovieLens, só com diretora (Lia Moura, Q9006701), os 3 primeiros atores (nm9006701 a 03) e gênero. Mesmo Elenco (6721, 4000, Thriller) divide os 3 atores e nada mais: não é parecido. Mesma Diretora (6722, 1200, Drama) divide a diretora: é parecida, com a linha "mesmo diretor".

### Sementes de mesmo título (#126)

Filmes `tt90126NN`, de Nina Vale (`Q9012601`), para o teste de ordem das sementes em `test_caminho_conteudo.py`. Só a Rosa deu Nota a eles, então para o Bruno e os outros são filmes só com palpites. Têm 1.000 votos, para ficar no fim entre eles.

| Filme | Nota da Rosa | Para que serve |
|---|---|---|
| Reprise (9012601, 2011) | 4 (2025) | mesmo título e mesma Nota que a de 2004, com o ID menor: o ano desempata antes do ID |
| Reprise (9012602, 2004) | 4 (2025) | |
| Bis (9012603, 2019) | nenhuma | Candidato: as duas Reprise saem em ordem de ano na linha do diretor e nas sementes |

Perguntas par a par (#181, `entropia_movielens.csv`): sete filmes com a entropia das notas do MovieLens, na ordem de entropia × ln(avaliações): Jardim Suspenso (301, adulto, nunca é perguntado), Ponte Aérea (201, que o Quim já viu), O Farol de Areia (101), A Última Estação (702), Sal e Ferrugem (105), Pequenos Milagres (601, o mais popular, mas sem discordância) e O Último Bonde (202). Os outros filmes vêm depois, pelos votos do IMDb.

Escolha de grupo (#415): os grupos de `config/film_groups.toml` são filmes reais, que o Catálogo daqui não tem, então com o config do repo ninguém é perguntado (nem no e2e). Os testes que perguntam escrevem um `film_groups.toml` com filmes daqui na cópia do config deles: O Farol de Areia (101), Cidade de Vidro (103) e Maré Baixa (102) têm vizinhos no MovieLens, como A Casa das Marés (1001).

### Fotografia e produtor (#284)

Filmes `tt90284NN`, com entidades `Q90284NN`, para o caminho de conteúdo por fotografia e por produtor (decisão do Dono no #283: teto fraca, peso 0,5). Contraluz é a semente: ninguém da fixture deu Nota a ele, e o teste importa o 10 da Vera (o CSV do IMDb) antes de recomendar. Os outros dois ligam a ele por um predicado só. Os três têm 900 votos, abaixo do mínimo de `[catalog]`: só são Candidatos no teste que baixa o `min_votes`, e por isso não mudam as saídas gravadas.

| Filme | Predicado e entidade | Liga a |
|---|---|---|
| Contraluz (9028403, 2013) | fotografia e produtor | a semente |
| Luz Rasante (9028401) | fotografia, Íris Penha (Q9028401) | Contraluz (9028403) |
| Bilheteria (9028402) | produtor, Nestor Gil (Q9028402) | Contraluz (9028403) |

### Séries de TV (#507)

Em `filmes.csv`, a coluna `kind` separa o filme (`film`) da Série de TV (`show`), e `ano_fim` dá o último ano de uma Série de TV (vazio enquanto passa). Um CSV que acrescenta filmes a uma cópia do Catálogo traz as mesmas colunas. `episodios.csv` dá os Episódios de cada uma. Nenhuma tem diretor nem Nota (as arestas vêm abaixo); são os Candidatos da Recomendação de séries (#512). Estação Norte não tem duração no IMDb: a dela é a mediana dos Episódios (30 min).

Arestas das Séries de TV (#509): O Vale Calado tem Ana Ruiz no roteiro e Rita Lobo no elenco, como O Farol de Areia e Ponte Aérea, que o Bruno avaliou; Rita Lobo fica fora dos 3 primeiros créditos do IMDb dela (`nm9003501`–`03`). Leo Matos (`Q9050901`, `criador`) criou Vila Serena e Estação Norte. Nina Teles (`Q9050902`) está no elenco de Vila Serena e de Pequenos Milagres (601), que ninguém avaliou.

| Série de TV | Anos | Votos e nota | Episódios |
|---|---|---|---|
| Vila Serena (tt9050701) | 2019–2022 | 52.000, 8,4 | 3 temporadas (5 episódios), um especial na temporada 0 (`tt9050711`–`16`) e um piloto não exibido como T1E0 (`tt9050717`, #1239), que fica fora da ordem de ver |
| O Vale Calado (tt9050702) | 2023 | 18.000, 8,1 | minissérie, 3 episódios (`21`–`23`) |
| Estação Norte (tt9050703) | 2015– | 9.000, 7,6 | 2 temporadas, ainda passando (`31`–`33`) |
| Mil Léguas de Serra (tt9347101) | 1989–1996 | 600, sem nota | uma temporada de 291 Episódios (`tt93491001`–`tt93491291`, #3471), para a página de uma temporada longa. Com 600 votos, nunca é Candidata |

Mil Marés (`tt9347401`, 1999–, 900 votos, #3474) é a série de Temporada longa: a 1 tem 1.180 Episódios (`tt93470001`–`tt93471180`), o tamanho de One Piece, e a 2 tem 100 (`tt93480001`–`tt93480100`), o maior número sem Faixas de episódios. Com menos de 1.000 votos, nunca é Candidata.

`netflix/NetflixViewingHistory.csv` é o "Atividade de visualização" da Netflix (#644), como uma conta brasileira o baixa: `Title,Date`, título em português, data dia/mês/ano. O Farol de Areia duas vezes e "Mare baixa" (Maré Baixa, sem acento) resolvem pelo título; Reprise tem dois filmes e vai para a fila; os dois episódios de Ruas Vazias são série e ficam de fora. Os testes importam para a Vera.

### Nada violento (#539)

Filmes `tt90539NN`, Action no IMDb, para `no-violence.test.ts`. Têm 900 votos, abaixo do mínimo de `[catalog]`: só são Candidatos no teste que baixa o `min_votes`, e por isso não mudam as saídas gravadas.

| Filme | Tag do grupo `violent` | No `noViolence` |
|---|---|---|
| Tiro Cego (9053901) | violence 0,8 (Genome) | sai pelo Genome |
| Troca de Tiros (9053902) | shootout, 12 usuários | sai pelo tags.csv |
| Briga de Rua (9053903) | violence 0,6 (Genome) | abaixo do mínimo: fica |

### Sagas por nome e por parte (#1559)

Os três filmes acima são também a franquia Q9016505 ("Brawl Universe" no Wikidata, "Universo da Briga" em `config/saga_labels.toml` da fixture), e Tiro Cego e Troca de Tiros, a parte dela Q9016506 ("Brawl Universe: Phase One"), que a lista das Sagas não oferece. Franquia não entra na Série na ordem, e com 900 votos eles só são Candidatos no teste que baixa o `min_votes`: a aresta de série não muda as saídas gravadas.

### Época do grupo (#536)

Filmes `tt90536NN`, sem Fato de ninguém e com 900 votos, para `group-era.test.ts`: só são Candidatos no teste que baixa o `min_votes`, e por isso não mudam as saídas gravadas. Sem o desconto, ficam lado a lado, o mais antigo antes (mesmos votos, ID menor).

| Filme | Ano |
|---|---|
| Sinfonia de Outrora (9053601) | 1950 |
| Estação Central (9053602) | 2005 |


### Clima na Galeria (#557)

Filmes `tt90557NN`, para o filtro de Clima da Galeria, que usa o mesmo teste do "Só de um Clima" (#444). Os dois têm 900 votos, abaixo do mínimo de `[catalog]`: só são Candidatos no teste que baixa o `min_votes`, e por isso não mudam as saídas gravadas.

| Filme | Gênero do IMDb | Tags | Para que serve |
|---|---|---|---|
| Grito no Sótão (9055701, 2020) | Horror | — | o único filme do assustador |
| Rastro Frio (9055702, 2019) | Crime, Thriller | MovieLens: creepy por 8 usuários, scary por 5 (fora do genoma, para não mexer na Parecença gravada) | como Seven: tags de terror, mas sem Horror no IMDb, fica fora do assustador e entra no tenso |

### Estatísticas (#610)

Os testes de `packages/engine/test/stats/` contam à mão as Estatísticas do Bruno, de todos os tempos: os 11 filmes a que ele deu Nota.

- Totais: 11 filmes, 1.186 minutos (112 + 98 + 121 + 101 + 95 + 126 + 110 + 118 + 105 + 92 + 108), 5 diretores (01 a 05) e 2 países. Os países são o País do filme de cada um (#1155): Brasil (`Q9055401`) em O Farol de Areia (101), Maré Baixa (102) e Cidade de Vidro (103); Portugal (`Q9055402`) em Inverno em Lisboa (402). O `pais` não é caminho de conteúdo, então não muda Recomendação nenhuma.
- Notas de 1 a 10: 2 (501), 4 (503), 7 (303), 8 quatro vezes (103, 202, 301, 402), 9 duas (102, 201) e 10 duas (101, 401); média 83 / 11.
- Décadas: 2000 com 1 filme (401, média 10), 2010 com 9 (média 69 / 9) e 2020 com 1 (503, média 4).
- Diretores (#615): Helena Prado com 3 filmes (10, 9 e 8, média 9) é a única nos mais bem avaliados; Otávio Lins, Marta Quintal, Rui Tavares e Caio Brandão têm 2 cada, só nos mais vistos.
- Gêneros: Drama em 101, 102 e 103 (média 9), Romance em 102 e Crime em 103. Idiomas: português em 101, 102, 103 e 301 (média 8,75), inglês em 201, 202 e 401 (média 9) e espanhol em 301.
- Elenco: Rita Lobo (`Q9001902`) está em Ponte Aérea (201, sem créditos do IMDb), em 2º em Voo Noturno (1902) e fora dos 3 primeiros de Escala em Lisboa (3501), que não conta.
- Contra o IMDb (#616): os filmes do Bruno não têm nota do IMDb, então a seção sai vazia. O teste dá Notas à Olga em As Horas Lentas (9, IMDb 7,4: +1,6), Sombra Morna (4, IMDb 6,5: −2,5), Obra-Prima (10, IMDb 8,5: +1,5), Quase Igual (6, IMDb 6,5: −0,5) e O Farol de Areia (8, sem nota do IMDb, fora): média +0,025, metade acima do IMDb.

Rolo Perdido (`tt9061001`, 1975) não tem duração e tem 0 votos, para nunca ser Candidato: o teste o marca como Já visto da Olga e ele conta à parte, "sem duração".

O progresso (#617) monta um Catálogo à parte com `tests/fixture/awards`, `tests/fixture/curated_lists` e `tests/fixture/stats_progress`, que traz Topo Um (`tt9061701`, 50.000 votos, 9), Topo Dois (`tt9061702`, 30.000, 9), Topo Três (`tt9061703`, 25.000, 8) e Quase no Topo (`tt9061704`, 24.999, 9,5, fora pelos votos). Com As Horas Lentas e Sombra Morna, 5 filmes passam do mínimo de votos. Na competição de Cannes estão A Coleção e A Palma, e O Pátio e A Travessia foram indicados à Palma de Ouro: 4 filmes. Na Série de filmes, a Olga vê 3 dos 4 Cais (falta Cais: Origens) e os 2 Lados; Estelar é franquia e não conta.

Anime (#2713, #4186): uma animação do IMDb (Animation) em japonês, chinês ou coreano, ou do Japão, da China, de Taiwan, de Hong Kong ou da Coreia do Sul. A fixture só tem as do Japão (`Q17`, o QID real, como o japonês `Q5287`); as outras, um teste faz com `makeAnimation`. Lanterna do Vale (`tt9271301`), filme do Japão, e Pequenos Espíritos (`tt9271302`), Série de TV em japonês, são anime; Caixa de Lápis (`tt9271303`), animação em português, não é, nem Chuva em Quioto (`tt9115502`), em japonês e sem Animation. Os três têm menos de 1.000 votos e nunca são Candidatos.

### Linhas por tema (#3842)

`tests/fixture/theme_rows` entra por cima do Catálogo só no teste dos Parecidos por tema. São 13 filmes de Natal com genoma, `tt9384200` a `tt9384212`: Natal na Serra (`tt9384200`) é o título da página, A Ceia (`tt9384201`) é para 16 anos e fica fora para uma criança, e `tt9384211` e `tt9384212` só têm `christmas` como Tag do modelo, então não entram na linha. `spielberg` (um nome), `visceral` (um tom) e `casino` (relevância 0,7 nos outros) não dão linha.

Outros 18, `tt9384220` a `tt9384237`, são dos temas juntos (#3843). O Pátio do Presídio (`tt9384220`) é o título da página. Cinco têm prisão, música e amizade (`tt9384221` a `tt9384225`), e A Música do Muro (`tt9384225`) sai da linha: 40 pessoas a marcaram, e nenhuma com amizade. De cada dois desses temas há mais quatro títulos: prisão e música até `tt9384229`, prisão e amizade até `tt9384233`, música e amizade até `tt9384237`. `africa` só tem 3 pessoas no título da página, contra 60 de `music`, e não entra com outro tema. `prison escape` diz o mesmo que `prison`. `suicide` é tão próprio do título da página quanto `friendship`, e mais sete o têm, mas não dá linha: está no `not_to_browse_by` do `theme_rows.toml`. Coral de Dentro (`tt9384221`) é para 16 anos, e os outros são livres.

## Títulos de outros países (#3816)

`titulos_de_paises.csv` dá a O Farol de Areia (101) um título em alemão (Áustria e Alemanha, `AT,DE`), um em japonês, um em árabe e um em russo, para a busca e para "Outros títulos".
