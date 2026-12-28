-- Pessoas, do repo de dados. Nenhuma idade é guardada.

CREATE TABLE pessoas (
    slug TEXT PRIMARY KEY,                  -- nome do arquivo em pessoas/
    nome TEXT NOT NULL,
    dono INTEGER NOT NULL DEFAULT 0
);

-- Os nomes de título que ela escolheu ler (#4187), como {"main", "second"}; nulo sem escolha.
ALTER TABLE pessoas ADD COLUMN nomes TEXT;

CREATE TABLE apelidos (
    pessoa  TEXT NOT NULL REFERENCES pessoas(slug),
    apelido TEXT NOT NULL,
    PRIMARY KEY (pessoa, apelido)
);

-- O gosto que as Pessoas disseram e o que o Dono contou delas, do arquivo da Pessoa.
-- Alvo é um filme (tconst, "tt...") ou uma entidade do Catálogo (QID, "Q...").

-- Veto: tira os filmes do alvo em toda Sessão com a Pessoa entre os Presentes.
CREATE TABLE vetos (
    fato_id TEXT PRIMARY KEY,
    pessoa  TEXT NOT NULL REFERENCES pessoas(slug),
    alvo    TEXT NOT NULL,
    rotulo  TEXT NOT NULL,                  -- título ou rótulo do alvo, como estava no arquivo
    texto   TEXT NOT NULL,                  -- "nunca vê terror"
    data    TEXT NOT NULL
);
CREATE INDEX vetos_por_pessoa ON vetos(pessoa);

-- Declarado: o que a Pessoa disse do próprio gosto (questionário, review ou tag dela).
-- Relato: o que o Dono disse do gosto dela. As duas tabelas têm a mesma forma.
-- Com reação e alvo entidade, viram Evidência nos filmes ligados ao alvo; com alvo
-- filme e reação ama ou odeia, viram também Nota declarada (5 ou 1) em notas.
CREATE TABLE declarados (
    fato_id    TEXT PRIMARY KEY,
    pessoa     TEXT NOT NULL REFERENCES pessoas(slug),
    data       TEXT NOT NULL,
    fonte      TEXT NOT NULL,
    especifico INTEGER NOT NULL,            -- 1: nomeia filme, diretor, ator, subgênero; 0: genérico
    reacao     TEXT CHECK (reacao IN ('ama', 'gosta', 'nao_gosta', 'odeia')),
    alvo       TEXT,
    rotulo     TEXT,
    texto      TEXT NOT NULL
);
CREATE INDEX declarados_por_pessoa ON declarados(pessoa);

CREATE TABLE relatos (
    fato_id    TEXT PRIMARY KEY,
    pessoa     TEXT NOT NULL REFERENCES pessoas(slug),
    data       TEXT NOT NULL,
    fonte      TEXT NOT NULL,
    especifico INTEGER NOT NULL,
    reacao     TEXT CHECK (reacao IN ('ama', 'gosta', 'nao_gosta', 'odeia')),
    alvo       TEXT,
    rotulo     TEXT,
    texto      TEXT NOT NULL
);
CREATE INDEX relatos_por_pessoa ON relatos(pessoa);

-- Pergunta aberta: pergunta de gosto que o Claude fez e a Pessoa pulou, do frontmatter
-- do arquivo dela. Volta uma vez, quando o assunto aparece na tela; pulada duas vezes,
-- sai do arquivo e daqui. O assunto é uma entidade do Catálogo (Q...) ou um grupo de
-- tags de config/vetos_por_tag.toml; sem assunto, a pergunta é só o texto.
CREATE TABLE perguntas_abertas (
    fato_id TEXT PRIMARY KEY,
    pessoa  TEXT NOT NULL REFERENCES pessoas(slug),
    texto   TEXT NOT NULL,
    assunto TEXT,
    rotulo  TEXT,                       -- rótulo do assunto, como estava no arquivo
    data    TEXT NOT NULL,              -- a última vez que foi pulada
    puladas INTEGER NOT NULL CHECK (puladas >= 1)
);
CREATE INDEX perguntas_abertas_por_assunto ON perguntas_abertas(assunto);

-- Escolha de grupo: um grupo de filmes de config/film_groups.toml que a Pessoa disse
-- ter mais a cara dela, no Link da Sessão (#415), do arquivo dela. Uma linha por
-- filme do grupo, na ordem do arquivo. Os filmes são sementes fracas da vizinhança
-- do MovieLens; não são Nota nem Já visto, e ficam fora da Escala, da Calibração
-- e dos Vizinhos de gosto.
CREATE TABLE escolhas_de_grupo (
    fato_id  TEXT NOT NULL,
    pessoa   TEXT NOT NULL REFERENCES pessoas(slug),
    grupo    TEXT NOT NULL,                 -- a chave do grupo em film_groups.toml
    rotulo   TEXT NOT NULL,                 -- o nome do grupo, como estava no arquivo
    filme_id TEXT NOT NULL,
    ordem    INTEGER NOT NULL,              -- 0, 1, 2: a ordem dos filmes no arquivo
    data     TEXT NOT NULL,
    fonte    TEXT NOT NULL,
    PRIMARY KEY (fato_id, filme_id)
);
CREATE INDEX escolhas_de_grupo_por_pessoa ON escolhas_de_grupo(pessoa);

-- What a watch given in the app says besides its Nota and its day (#1742,
-- map #1740), from the `## Já vistos` lines of people/<slug>.md: "já tinha
-- visto", "só eu", the spoiler mark and "o que achou". One row per Fato
-- (the `vistos:` fato_id of its notas or ja_visto row), only when one of
-- them holds. The day is the Fato's `assistida`. A watch that was a Diário
-- entry (#1744) keeps the entry's id in `entry`, its fato_id the entry's
-- (`diario:`) and its target `diary:<entry>`.

CREATE TABLE watch_notes (
    fato_id    TEXT PRIMARY KEY,
    person     TEXT NOT NULL,
    rewatched  INTEGER NOT NULL CHECK (rewatched IN (0, 1)),  -- já tinha visto
    writeup    TEXT,                                          -- o que achou
    spoiler    INTEGER NOT NULL CHECK (spoiler IN (0, 1)),
    visibility TEXT NOT NULL CHECK (visibility IN ('public', 'private')),
    entry      TEXT                                           -- 2026-11-20-1
);
CREATE INDEX watch_notes_by_person ON watch_notes(person);
CREATE INDEX watch_notes_by_entry ON watch_notes(entry);

-- The Sessões whose watch a Presente marked "só eu" (map #1740), from
-- `hidden_sessions:` in her people/<slug>.md, never in the Sessão's file:
-- her Fatos of that Sessão are private (`private_facts`), and she leaves the
-- others' "com quem" in the Feed.
CREATE TABLE hidden_sessions (
    person  TEXT NOT NULL,
    session TEXT NOT NULL,
    PRIMARY KEY (person, session)
) WITHOUT ROWID;

-- Seguir (#597): quem segue quem, de follows/<slug>.md de cada Pessoa. De mão
-- única; o Perfil, as listas e o Feed leem daqui, sempre pela regra de
-- Visibilidade (social/visibility.ts).
CREATE TABLE follows (
    follower TEXT NOT NULL,                 -- quem segue: o nome do arquivo
    followed TEXT NOT NULL,                 -- o Perfil seguido
    since    TEXT NOT NULL,                 -- o dia em que passou a seguir
    PRIMARY KEY (follower, followed)
);
CREATE INDEX follows_by_followed ON follows(followed);

-- Notas: cada linha é um Fato de Tipo nota. A fixture preenche por CSV;
-- os imports (#23, #24) e o Feedback (#20) preenchem a mesma tabela.
-- Sem chave estrangeira em filme_id: um import pode trazer filme fora do Catálogo.

CREATE TABLE notas (
    fato_id  TEXT PRIMARY KEY,
    pessoa   TEXT NOT NULL,
    filme_id TEXT NOT NULL,
    nota     REAL NOT NULL CHECK (nota BETWEEN 0.5 AND 5),
    data     TEXT NOT NULL,                 -- quando a Pessoa deu a Nota
    fonte    TEXT NOT NULL,                 -- "Letterboxd do Bruno"
    sessao   TEXT,                           -- a Sessão, quando a Nota veio do Feedback dela
    -- nota: a Pessoa deu. declarado: Nota declarada ("amo" vira 5, "odeio" vira 1),
    -- com o fato_id do Declarado. relato: o mesmo, contado pelo Dono.
    tipo     TEXT NOT NULL DEFAULT 'nota' CHECK (tipo IN ('nota', 'declarado', 'relato')),
    -- 1: a Nota de uma resposta às Perguntas par a par (#181). A régua a deixa
    -- fraca, e ela fica fora da Escala da Pessoa e dos vizinhos de gosto.
    par_a_par INTEGER NOT NULL DEFAULT 0 CHECK (par_a_par IN (0, 1)),
    -- Assistida (#609): the day she watched it, for a Nota that is the only
    -- Fato of a dated viewing (Simkl's rated film with last_watched_at).
    assistida TEXT
);
CREATE INDEX notas_por_pessoa ON notas(pessoa, filme_id);

-- A Nota que vale de cada Pessoa para cada filme: a mais recente.
-- As outras continuam guardadas em notas (spec, história 41).
CREATE VIEW notas_vigentes AS
SELECT fato_id, pessoa, filme_id, nota, data, fonte, tipo, sessao, par_a_par FROM (
    SELECT *, row_number() OVER (PARTITION BY pessoa, filme_id ORDER BY data DESC, fato_id) AS ordem
    FROM notas
) WHERE ordem = 1;

-- Import do Letterboxd (#23). As Notas vão para `notas`, as reviews e tags para
-- `declarados`; aqui ficam o resto e o que a resolução precisa.
-- Todo Fato que sai de um ZIP tem fato_id começando por "letterboxd:".

-- P6127 do Wikidata (Letterboxd film ID): o slug da URL do filme no Letterboxd e
-- os IDs que o item traz. A ingestão real (#25) preenche pelo QLever; a fixture, por CSV.
-- Um item pode ter mais de um slug, e um slug mais de um item.
CREATE TABLE slugs_letterboxd (
    slug       TEXT NOT NULL,               -- P6127, ex.: drive-2011
    item       TEXT NOT NULL,               -- QID
    imdb       TEXT,                        -- P345 (tconst)
    tmdb       TEXT,                        -- P4947 (TMDB filme)
    tmdb_serie TEXT,                        -- P4983 (TMDB série): sem tmdb, é minissérie
    ano        INTEGER,                     -- ano da P577 mais antiga do item
    PRIMARY KEY (slug, item)
);

-- O que a Pessoa marcou para ver um dia. Fato guardado; nenhum sinal o usa ainda.
CREATE TABLE watchlist (
    fato_id  TEXT PRIMARY KEY,
    pessoa   TEXT NOT NULL REFERENCES pessoas(slug),
    filme_id TEXT NOT NULL,
    data     TEXT NOT NULL,
    fonte    TEXT NOT NULL
);

-- Cada filme dos ZIPs de cada Pessoa e como ele foi resolvido. A fila manual é
-- situacao = 'fila'. O id identifica o par (Name, Year) para todas as Pessoas.
CREATE TABLE itens_letterboxd (
    pessoa     TEXT NOT NULL REFERENCES pessoas(slug),
    id         TEXT NOT NULL,
    nome       TEXT NOT NULL,               -- Name do export
    ano        INTEGER,                     -- Year do export
    situacao   TEXT NOT NULL CHECK (situacao IN ('resolvido', 'descartado', 'fila')),
    caminho    TEXT CHECK (caminho IN ('wikidata', 'tmdb', 'manual')),
    filme_id   TEXT,                        -- tconst, quando resolvido
    razao      TEXT,                        -- por que foi descartado ou está na fila
    nota       REAL,                        -- a Nota mais recente que o arquivo deu (0,5 a 5), para a fila mostrar (#932)
    fonte_nota TEXT,                        -- de onde veio essa Nota: Letterboxd, TV Time, Netflix, CSV <arquivo>
    PRIMARY KEY (pessoa, id)
);

-- Sessões e Feedback, do repo de dados (sessoes/<id>.md). O arquivo é a verdade:
-- reconstruir carrega todos, e recomendar e feedback regravam a Sessão que tocaram.
-- Sem chave estrangeira para filmes: o Filme escolhido pode sair do Catálogo numa atualização.

CREATE TABLE sessoes (
    id                        TEXT PRIMARY KEY,   -- nome do arquivo sem .md: 2026-11-20-iara
    data                      TEXT NOT NULL,
    regra                     TEXT NOT NULL,      -- padrao, media, de
    regra_pessoa              TEXT,               -- na regra "de"
    pedido                    TEXT,
    escolhido                 TEXT,               -- NULL enquanto aberta e em "não vimos nada"
    escolhido_na_recomendacao INTEGER,            -- posição; NULL se veio de fora
    feedback_em               TEXT                -- NULL enquanto aberta
);

CREATE TABLE sessao_presentes (
    sessao TEXT NOT NULL REFERENCES sessoes(id),
    pessoa TEXT NOT NULL,
    PRIMARY KEY (sessao, pessoa)
);

CREATE TABLE sessao_recomendacao (
    sessao   TEXT NOT NULL REFERENCES sessoes(id),
    posicao  INTEGER NOT NULL,
    filme_id TEXT NOT NULL,
    PRIMARY KEY (sessao, posicao)
);

-- A Casa de onde a Sessão saiu (household: no arquivo, #489): a Satisfação de uma
-- Sessão da Casa lê só as Sessões dela (#492). Sem linha, a Sessão não tem Casa.
CREATE TABLE sessao_casa (
    sessao TEXT PRIMARY KEY REFERENCES sessoes(id),
    casa   TEXT NOT NULL
);

-- Cada reação do Feedback é um Fato. A de Tipo nota tem o mesmo fato_id da linha
-- que ela gera em notas; a de Tipo relato só existe aqui.
-- valor é a reação de 0 a 1 que a Satisfação usa: (nota - 0,5) / 4,5, ou 1 / 0,5 / 0.
CREATE TABLE reacoes (
    fato_id   TEXT PRIMARY KEY,
    sessao    TEXT NOT NULL REFERENCES sessoes(id),
    pessoa    TEXT NOT NULL,
    filme_id  TEXT NOT NULL,
    tipo      TEXT NOT NULL CHECK (tipo IN ('nota', 'relato')),
    nota      REAL,                               -- Tipo nota
    reacao    TEXT,                               -- Tipo relato: gostou, neutro, não gostou
    repassada INTEGER NOT NULL DEFAULT 0,         -- Nota que o Dono repassou de outra Pessoa
    valor     REAL NOT NULL CHECK (valor BETWEEN 0 AND 1),
    data      TEXT NOT NULL,                      -- data do Feedback
    fonte     TEXT NOT NULL
);
CREATE INDEX reacoes_por_sessao ON reacoes(sessao, pessoa);

-- Já visto: a Pessoa assistiu ao filme. O Feedback grava um por Presente; os imports
-- (watched do Letterboxd, histórico do Trakt) gravam aqui também, sem sessao.
-- tipo: declarado quando a própria Pessoa diz (o Dono no Feedback, o diário dela),
-- relato quando o Dono diz por ela.
CREATE TABLE ja_visto (
    fato_id  TEXT PRIMARY KEY,
    pessoa   TEXT NOT NULL,
    filme_id TEXT NOT NULL,
    tipo     TEXT NOT NULL CHECK (tipo IN ('declarado', 'relato')),
    data     TEXT NOT NULL,
    fonte    TEXT NOT NULL,
    sessao   TEXT,
    -- Assistida (#609): the day she watched it, when the source says so (the
    -- diary's Watched Date, Trakt's watched_at, the Session's date); NULL for
    -- a date that only says when it was logged (watched.csv, Cartaz Já vi).
    assistida TEXT,
    -- 1: the diary or the RSS marked it a Rewatch.
    reprise  INTEGER NOT NULL DEFAULT 0 CHECK (reprise IN (0, 1))
);
CREATE INDEX ja_visto_por_pessoa ON ja_visto(pessoa, filme_id);

-- O comentário de um Presente no Feedback é um Declarado específico sobre o Filme
-- escolhido (#40). Vem do arquivo da Sessão, não do arquivo da Pessoa, e leva a Sessão
-- aqui para o Feedback poder recarregar só as linhas dela.
ALTER TABLE declarados ADD COLUMN sessao TEXT;
CREATE INDEX declarados_por_sessao ON declarados(sessao);

-- Sinais de Review: o que estranhos do MovieLens fizeram com os filmes.
-- A fixture preenche estas tabelas por CSV; a ingestão real (#26) preenche as
-- mesmas a partir do ml-32m e do Tag Genome 2021. Os IDs são tconst do IMDb,
-- vindos de links.csv no ml-32m e de raw/metadata.json no Tag Genome.
-- Sem chave estrangeira para filmes:
-- o MovieLens tem filmes fora do Catálogo, e os sinais só olham os Candidatos.

-- Vizinhança item-item, lida como "das <base> pessoas que deram 4 ou mais a
-- <filme_id>, <ambos> (em %) fizeram o mesmo com <vizinho_id>". Top-k vizinhos
-- por filme. A proporção é ambos / base; guardar as duas contagens evita
-- arredondar na fronteira.
CREATE TABLE vizinhos (
    fato_id    TEXT NOT NULL,
    filme_id   TEXT NOT NULL,              -- X: o filme da Nota-semente
    vizinho_id TEXT NOT NULL,              -- Y: o filme sugerido
    base       INTEGER NOT NULL CHECK (base > 0),                  -- usuários que deram 4+ a X
    ambos      INTEGER NOT NULL CHECK (ambos BETWEEN 0 AND base),  -- desses, os que deram 4+ a Y
    fonte      TEXT NOT NULL,              -- "MovieLens ml-32m"
    data       TEXT NOT NULL,              -- data do dataset (2023-10-13)
    PRIMARY KEY (filme_id, vizinho_id),
    CHECK (vizinho_id <> filme_id)
) WITHOUT ROWID;

-- A taxa de base de cada filme no MovieLens (#519): de <avaliacoes> pessoas que
-- deram nota a ele, <altas> deram 4 ou mais. A força da vizinhança lê o lift,
-- a proporção de `vizinhos` dividida por altas / avaliacoes do vizinho: um
-- filme que quase todo mundo ama não ganha Evidência só por isso. Não é Fato.
CREATE TABLE altas_movielens (
    filme_id   TEXT PRIMARY KEY,
    avaliacoes INTEGER NOT NULL CHECK (avaliacoes > 0),
    altas      INTEGER NOT NULL CHECK (altas BETWEEN 0 AND avaliacoes)
) WITHOUT ROWID;

-- tags.csv do MovieLens, agregado: quantos usuários distintos deram a tag ao filme.
CREATE TABLE tags_movielens (
    fato_id  TEXT NOT NULL,
    filme_id TEXT NOT NULL,
    tag      TEXT NOT NULL,                -- em minúsculas, sem espaço nas pontas
    usuarios INTEGER NOT NULL CHECK (usuarios > 0),
    fonte    TEXT NOT NULL,                -- "MovieLens ml-32m"
    data     TEXT NOT NULL,                -- data do dataset (2023-10-13)
    PRIMARY KEY (filme_id, tag)
) WITHOUT ROWID;
CREATE INDEX tags_movielens_por_tag ON tags_movielens(tag);

-- ratings.csv do MovieLens, agregado: quantas notas de cada valor (0,5 a 5) a
-- população deu (#172). A régua lê por ela a Nota de quem tem menos Notas que
-- `[rating_percentile] min_ratings`. Não é Fato: não vira Evidência.
CREATE TABLE notas_movielens (
    nota       REAL PRIMARY KEY CHECK (nota BETWEEN 0.5 AND 5),
    quantidade INTEGER NOT NULL CHECK (quantidade > 0)
);

-- Tag Genome 2021: relevância prevista (0 a 1) de cada tag para cada filme.
-- Só durante a carga: no fim, `compact/10_genoma.sql` a troca pela view
-- `genoma` sobre tabelas compactas (#891).
CREATE TABLE genoma (
    fato_id    TEXT PRIMARY KEY,
    filme_id   TEXT NOT NULL,
    tag        TEXT NOT NULL,              -- em minúsculas, sem espaço nas pontas
    relevancia REAL NOT NULL CHECK (relevancia BETWEEN 0 AND 1),
    fonte      TEXT NOT NULL,              -- "Tag Genome 2021"
    data       TEXT NOT NULL,              -- data do dataset (2021-12-30)
    UNIQUE (filme_id, tag)
);
CREATE INDEX genoma_por_tag ON genoma(tag);

-- O que a parecença (filmes/recomendacao/parecenca.py) usa do Tag Genome e das
-- tags do MovieLens inteiros, calculado uma vez na reconstrução
-- (filmes/banco/etapas/70_parecenca.py) em vez de a cada `recomendar --parecido`.

-- Por tag: no genoma, a média da relevância sobre todos os filmes do genoma (o
-- filme sem a linha conta 0); nas tags do MovieLens, a raridade, ln(filmes com
-- alguma tag / filmes com esta).
CREATE TABLE tags_no_catalogo (
    fonte TEXT NOT NULL CHECK (fonte IN ('genoma', 'tags_movielens')),
    tag   TEXT NOT NULL,
    valor REAL NOT NULL,
    PRIMARY KEY (fonte, tag)
) WITHOUT ROWID;

-- As tags mais próprias de cada filme, para o Clima (#439): no genoma, pela
-- relevância menos a média da tag (`tags_no_catalogo`), como a Parecença; nas
-- tags do MovieLens, pelos usuários. `posicao` é 1 mais quantas tags do filme
-- ficam acima dela (o empate divide a posição). Só até a 50ª.
CREATE TABLE posicoes_das_tags (
    fonte    TEXT NOT NULL CHECK (fonte IN ('genoma', 'tags_movielens')),
    filme_id TEXT NOT NULL,
    tag      TEXT NOT NULL,
    posicao  INTEGER NOT NULL CHECK (posicao BETWEEN 1 AND 50),
    PRIMARY KEY (fonte, filme_id, tag)
) WITHOUT ROWID;

-- A norma do vetor TF-IDF das tags do MovieLens de cada filme:
-- raiz da soma de (ln(1 + usuários) × raridade)².
CREATE TABLE normas_tags_movielens (
    filme_id TEXT PRIMARY KEY,
    norma    REAL NOT NULL
) WITHOUT ROWID;

-- Os filmes com alguma linha em `vizinhos`, como semente ou como vizinho
-- (#1406): as recomendações do TMDB só valem entre dois filmes fora daqui. A
-- busca é pela chave, porque `vizinhos` não tem índice em `vizinho_id`.
CREATE TABLE filmes_na_vizinhanca (
    filme_id TEXT PRIMARY KEY
) WITHOUT ROWID;

-- As palavras-chave do TMDB como tags (#1404): cada palavra com a chave de
-- busca dela (`search_key`), que a junta ao vocabulário de tags e aos Climas,
-- e a raridade, ln(filmes com alguma palavra-chave / filmes com esta), sobre
-- os filmes que o `catalog:update` perguntou (os Candidatos).
CREATE TABLE palavras_tmdb_no_catalogo (
    palavra  TEXT PRIMARY KEY,
    chave    TEXT NOT NULL,
    raridade REAL NOT NULL
) WITHOUT ROWID;
CREATE INDEX palavras_tmdb_por_chave ON palavras_tmdb_no_catalogo(chave);

-- A norma do vetor das palavras-chave do TMDB de cada filme, cada palavra
-- pela raridade dela: raiz da soma das raridades ao quadrado.
CREATE TABLE normas_palavras_tmdb (
    filme_id TEXT PRIMARY KEY,
    norma    REAL NOT NULL
) WITHOUT ROWID;

-- Quanto as notas do MovieLens de cada filme se espalham: a entropia (em bits)
-- do histograma das notas de meio em meio ponto, e quantas notas são. As
-- Perguntas par a par (#181) escolhem os filmes por entropia × ln(avaliacoes)
-- (Rashid et al. 2002): um filme que muita gente viu e que divide opiniões diz
-- mais sobre quem responde. A ingestão real preenche a partir do ml-32m; a
-- fixture, por CSV. Não é Fato: não vira Evidência.

CREATE TABLE entropia_movielens (
    filme_id   TEXT PRIMARY KEY,
    avaliacoes INTEGER NOT NULL CHECK (avaliacoes > 0),
    entropia   REAL NOT NULL CHECK (entropia >= 0)
) WITHOUT ROWID;

-- Vizinhos de gosto (#174): as notas de uma amostra de usuários do ml-32m, de
-- quem o motor acha os mais próximos de cada Pessoa. A ingestão real guarda os
-- usuários com userId múltiplo de 10 e pelo menos 50 notas em filmes ligados
-- ao IMDb; a fixture preenche por CSV. Não são Fatos: a Evidência sai do que
-- os vizinhos deram ao Candidato, com a Fonte e a data de fonte_gosto_movielens.
CREATE TABLE notas_gosto_movielens (
    usuario  INTEGER NOT NULL,             -- userId do MovieLens
    filme_id TEXT NOT NULL,
    nota     REAL NOT NULL CHECK (nota BETWEEN 0.5 AND 5),
    PRIMARY KEY (usuario, filme_id)
) WITHOUT ROWID;
CREATE INDEX notas_gosto_por_filme ON notas_gosto_movielens(filme_id, usuario, nota);

-- A Fonte e a data da amostra: uma linha ("MovieLens ml-32m", 2023-10-13).
CREATE TABLE fonte_gosto_movielens (
    fonte TEXT NOT NULL,
    data  TEXT NOT NULL
);

-- O percentil de cada nota de cada usuário na escala dele (a parte das notas
-- dele abaixo desta, mais metade das iguais), calculado na reconstrução
-- (etapa 71_escalas_de_gosto), como o Percentil da Nota de uma Pessoa.
CREATE TABLE percentis_gosto_movielens (
    usuario   INTEGER NOT NULL,
    nota      REAL NOT NULL,
    percentil REAL NOT NULL CHECK (percentil BETWEEN 0 AND 1),
    PRIMARY KEY (usuario, nota)
) WITHOUT ROWID;

-- Tags do modelo [model tags] (#390): o tom de um filme sem genoma, que
-- subagentes do Claude Code leram do enredo da Wikipedia ou da sinopse do TMDB
-- com a rubrica do #388 (ADR 0009). Só filme sem nenhuma linha em `genoma`: o
-- genoma vence. Puxam o Clima e contam na Parecença como o genoma (a partir de
-- `[model_tags] min_confidence`), tiram filme só a partir de `min_removal`.
-- Não é Fato: não vira Evidência nem linha do filme.
CREATE TABLE tags_do_modelo (
    filme_id  TEXT NOT NULL,
    tag       TEXT NOT NULL,              -- em minúsculas, do vocabulário dos Climas e dos grupos de tags
    confianca REAL NOT NULL CHECK (confianca > 0 AND confianca <= 1),
    PRIMARY KEY (filme_id, tag)
) WITHOUT ROWID;
CREATE INDEX tags_do_modelo_por_tag ON tags_do_modelo(tag);

-- O que as Restrições da Sessão consultam no Catálogo. A fixture preenche por
-- CSV; a ingestão real (#25) preenche as mesmas tabelas a partir do Wikidata.

-- Idioma original (P364). Um filme pode ter mais de um.
CREATE TABLE idiomas_originais (
    fato_id   TEXT PRIMARY KEY,
    filme_id  TEXT NOT NULL REFERENCES filmes(id),
    idioma_id TEXT NOT NULL,                -- QID do idioma, ex.: Q5146
    codigo    TEXT,                         -- ISO 639-1 (P218), ex.: pt
    rotulo    TEXT NOT NULL,                -- "português"
    fonte     TEXT NOT NULL,                -- "Wikidata"
    data      TEXT NOT NULL                 -- data do dump
);
CREATE INDEX idiomas_por_filme ON idiomas_originais(filme_id);

-- Classificação etária como está na fonte, uma linha por propriedade e valor.
-- A conversão para a escala L, 6, 10, 12, 14, 16, 18 fica em faixas_etarias.
CREATE TABLE classificacoes (
    fato_id     TEXT PRIMARY KEY,
    filme_id    TEXT NOT NULL REFERENCES filmes(id),
    propriedade TEXT NOT NULL,              -- P3216 (ClassInd), P1657 (MPA), P2629 (BBFC)...
    rotulo      TEXT NOT NULL,              -- como o sistema escreve: "12A", "PG-13", "FSK 6"
    fonte       TEXT NOT NULL,              -- "Wikidata"
    data        TEXT NOT NULL,
    valor_wikidata TEXT                    -- QID quando o valor é um item
);
CREATE INDEX classificacoes_por_filme ON classificacoes(filme_id);

-- isAdult = 1 no title.basics do IMDb, inclusive para IDs fora de filmes.
CREATE TABLE adultos (
    fato_id  TEXT PRIMARY KEY,
    filme_id TEXT NOT NULL,
    fonte    TEXT NOT NULL,                 -- "IMDb"
    data     TEXT NOT NULL
);
CREATE INDEX adultos_por_filme ON adultos(filme_id);

-- Cada classificação que a tabela de conversão aceita, já na escala da ClassInd.
-- Preenchida na reconstrução a partir de classificacoes (etapas/60_faixas_etarias.py).
-- O fato_id é o da linha de classificacoes de onde ela veio.
CREATE TABLE faixas_etarias (
    fato_id     TEXT PRIMARY KEY REFERENCES classificacoes(fato_id),
    filme_id    TEXT NOT NULL REFERENCES filmes(id),
    faixa       TEXT NOT NULL,              -- L, 6, 10, 12, 14, 16, 18
    idade       INTEGER NOT NULL,           -- a faixa em anos, L = 0, para comparar
    sistema     TEXT NOT NULL,              -- ClassInd, MPA, BBFC...
    propriedade TEXT NOT NULL,
    rotulo      TEXT NOT NULL,
    convertida  INTEGER NOT NULL,           -- 0 só para a ClassInd
    fonte       TEXT NOT NULL,
    data        TEXT NOT NULL
);
CREATE INDEX faixas_por_filme ON faixas_etarias(filme_id);

-- Quem já assistiu a qual filme: toda Nota (do import, do Feedback ou declarada)
-- e todo registro da tabela ja_visto (Feedback, diário e watched.csv do Letterboxd,
-- histórico do Trakt). O sinal Já visto e a Restrição "sem Já visto" leem daqui.
-- O tipo de uma Nota é o da Nota (nota, declarado ou relato).
CREATE VIEW ja_vistos AS
SELECT fato_id, pessoa, filme_id, tipo, data, fonte FROM notas
UNION ALL
SELECT fato_id, pessoa, filme_id, tipo, data, fonte FROM ja_visto;

-- The Fatos only their Pessoa sees: her "só eu" app watches (#1742, a
-- former Diário entry's among them) and her Fatos of a Sessão she hid
-- (`hidden_sessions`, map #1740).
CREATE VIEW private_facts AS
SELECT fato_id FROM watch_notes WHERE visibility = 'private'
UNION
SELECT j.fato_id FROM ja_visto j
  JOIN hidden_sessions h ON h.person = j.pessoa AND h.session = j.sessao
UNION
SELECT n.fato_id FROM notas n
  JOIN hidden_sessions h ON h.person = n.pessoa AND h.session = n.sessao;

-- The Fatos that say she watched a title (#2959, map #2937, D31): what the
-- Histórico lists and every count of what she saw reads. A Já visto of any
-- source, or a Nota she gave; a Declarado, a Relato, the Nota of a Pergunta
-- par a par and the one derived from her episodes say what she likes, and
-- are left to `ja_vistos`, which the Recomendação reads. `day` is when she
-- watched it, null when nothing says: the watch date, or the line's date for
-- the Netflix, a CSV of Já vistos and the Stremio add-on (gone in #1818).
-- `marcada` is her rewatch mark, `privada` a "só eu" Fato.
CREATE VIEW watch_facts AS
SELECT j.fato_id, j.pessoa, j.filme_id, j.data, j.fonte, j.sessao, NULL AS nota,
       CASE WHEN j.assistida <> '' THEN j.assistida
            WHEN j.sessao IS NULL
             AND (j.fato_id LIKE 'netflix:%' OR j.fato_id LIKE 'csv:%'
                  OR (j.fonte = 'Stremio' AND j.fato_id LIKE 'vistos:%'))
            THEN j.data END AS day,
       max(j.reprise, coalesce(w.rewatched, 0)) AS marcada,
       j.fato_id IN (SELECT fato_id FROM private_facts) AS privada
FROM ja_visto j LEFT JOIN watch_notes w ON w.fato_id = j.fato_id
UNION ALL
SELECT n.fato_id, n.pessoa, n.filme_id, n.data, n.fonte, n.sessao, n.nota,
       CASE WHEN n.assistida <> '' THEN n.assistida
            WHEN n.sessao IS NULL AND n.fonte = 'Stremio'
             AND n.fato_id LIKE 'vistos:%'
            THEN n.data END,
       coalesce(w.rewatched, 0),
       n.fato_id IN (SELECT fato_id FROM private_facts)
FROM notas n LEFT JOIN watch_notes w ON w.fato_id = n.fato_id
WHERE n.tipo = 'nota' AND n.par_a_par = 0
  AND n.fato_id NOT LIKE 'notas_de_episodios:%';

-- Assistidas (#609, map #586): her watches with a day, one per Pessoa, film
-- and day, as the Histórico lists them. A Reprise is one with the rewatch
-- mark or with an earlier Assistida of the same film. Stats by year and the
-- calendar read here. `privada` is 1 when only "só eu" watches (#1742; a
-- hidden Sessão's, map #1740) give the day: out of public stats.
CREATE VIEW assistidas AS
WITH dias AS (
    SELECT pessoa, filme_id, day AS data, min(fonte) AS fonte,
           max(marcada) AS marcada, min(privada) AS privada
    FROM watch_facts WHERE day IS NOT NULL GROUP BY pessoa, filme_id, day
)
SELECT pessoa, filme_id, data, fonte,
       CASE WHEN marcada = 1
              OR row_number() OVER (PARTITION BY pessoa, filme_id ORDER BY data) > 1
            THEN 1 ELSE 0 END AS reprise,
       privada
FROM dias;

-- Episódios vistos (#513): o histórico de episódios de cada Pessoa, do
-- arquivo episodes/<slug>.md do repo de dados. Um episódio é um Fato só,
-- por mais vezes que seja marcado. Cada Série de TV com um episódio visto
-- é Já vista dela (a view ja_vistos, abaixo), e, sem Nota da
-- própria Série, 3 ou mais episódios com nota dão uma Nota derivada em notas
-- (fato_id 'notas_de_episodios:...'): a mediana, na data da mais recente.
CREATE TABLE episodios_vistos (
    fato_id     TEXT PRIMARY KEY,
    pessoa      TEXT NOT NULL,
    serie_id    TEXT NOT NULL,                -- tconst da Série de TV
    serie_fato_id TEXT NOT NULL,              -- o fato_id do Já visto da Série ('series_vistas:...')
    episodio_id TEXT NOT NULL,                -- tconst do episódio
    data        TEXT NOT NULL,                -- quando viu; com sem_data, quando marcou
    sem_data    INTEGER NOT NULL DEFAULT 0 CHECK (sem_data IN (0, 1)),
    fonte       TEXT NOT NULL,
    nota        REAL CHECK (nota BETWEEN 1 AND 10) -- a nota do episódio, de 1 a 10; não é Nota
);
CREATE INDEX episodios_vistos_por_pessoa ON episodios_vistos(pessoa, serie_id);

-- O Já visto da Série de TV: uma linha por Pessoa e Série, na data e com a
-- Fonte do episódio mais recente, além das Notas e de ja_visto.
DROP VIEW ja_vistos;
CREATE VIEW ja_vistos AS
SELECT fato_id, pessoa, filme_id, tipo, data, fonte FROM notas
UNION ALL
SELECT fato_id, pessoa, filme_id, tipo, data, fonte FROM ja_visto
UNION ALL
SELECT serie_fato_id, pessoa, serie_id, 'declarado', max(data), fonte
FROM episodios_vistos GROUP BY pessoa, serie_id;

-- País do filme (#1155): the one country a film belongs to in the country
-- filter and in the Estatísticas, chosen by `24_main_country` among its
-- `pais` edges (P495). A film without a `pais` edge has no row. The Ficha
-- técnica still reads every `pais` edge.
CREATE TABLE main_countries (
    film_id    TEXT PRIMARY KEY REFERENCES filmes(id),
    country_id TEXT NOT NULL REFERENCES entidades(id)
) WITHOUT ROWID;
CREATE INDEX main_countries_by_country ON main_countries(country_id);

-- As Listas (#595, mapa #459), dos documentos lists/<dona>/<id>.md, para o Feed
-- (#598). Não são Evidência: nada da recomendação lê estas tabelas.
CREATE TABLE film_lists (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    ranked INTEGER NOT NULL,
    visibility TEXT NOT NULL,
    created_on TEXT NOT NULL,
    edited_on TEXT NOT NULL,
    cloned_from TEXT
);
CREATE INDEX film_lists_by_owner ON film_lists(owner);

CREATE TABLE film_list_items (
    list TEXT NOT NULL,
    position INTEGER NOT NULL,
    film TEXT NOT NULL,
    note TEXT,
    PRIMARY KEY (list, position)
);
CREATE INDEX film_list_items_by_film ON film_list_items(film);

-- Curtidas e Comentários públicos (#601, mapa #459), de hearts/<slug>.md e
-- comments/<tipo>/<id>/<comentário>.md: a cópia que as contagens, a lista de
-- comentários e o Feed leem, sempre pela regra de Visibilidade
-- (social/visibility.ts). O alvo é '<tipo>:<id>' (diary:..., list:...).
CREATE TABLE hearts (
    person TEXT NOT NULL,                   -- quem curtiu: o nome do arquivo
    target TEXT NOT NULL,
    since  TEXT NOT NULL,                   -- o dia da Curtida
    PRIMARY KEY (person, target)
);
CREATE INDEX hearts_by_target ON hearts(target);

CREATE TABLE public_comments (
    id      TEXT PRIMARY KEY,               -- 2026-11-20-1
    target  TEXT NOT NULL,
    author  TEXT NOT NULL,
    text    TEXT NOT NULL,
    written TEXT NOT NULL,
    edited  TEXT                            -- NULL: nunca editado
);
CREATE INDEX public_comments_by_target ON public_comments(target);

-- Os Favoritos (#660) de cada Pessoa, de favorites/<slug>.json, na ordem
-- dela, para "Nos Favoritos de" na página do filme (#1174). Não são
-- Evidência: nada da recomendação lê esta tabela.
CREATE TABLE favorites (
    person TEXT NOT NULL,
    position INTEGER NOT NULL,
    film TEXT NOT NULL,
    PRIMARY KEY (person, position)
) WITHOUT ROWID;
CREATE INDEX favorites_by_film ON favorites(film);
