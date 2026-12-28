-- Catálogo: filmes, entidades (diretor, ator, gênero...) e as arestas filme-entidade.
-- A fixture preenche estas tabelas direto por CSV; a ingestão real (#25) preenche
-- as mesmas a partir dos dumps do IMDb e do Wikidata.

CREATE TABLE filmes (
    id          TEXT PRIMARY KEY,           -- tconst do IMDb
    titulo      TEXT NOT NULL,
    ano         INTEGER,
    duracao_min INTEGER,
    votos       INTEGER NOT NULL DEFAULT 0  -- numVotes do IMDb
);

CREATE TABLE entidades (
    id     TEXT PRIMARY KEY,                -- QID do Wikidata
    rotulo TEXT NOT NULL
);

-- Cada aresta é um Fato de Tipo metadado.
CREATE TABLE arestas (
    fato_id     TEXT PRIMARY KEY,
    filme_id    TEXT NOT NULL REFERENCES filmes(id),
    predicado   TEXT NOT NULL,              -- diretor, elenco, genero...
    entidade_id TEXT NOT NULL REFERENCES entidades(id),
    fonte       TEXT NOT NULL,
    data        TEXT NOT NULL               -- data do dump
);
CREATE INDEX arestas_por_entidade ON arestas(entidade_id, predicado);
CREATE INDEX arestas_por_filme ON arestas(filme_id, predicado);

ALTER TABLE filmes ADD COLUMN nota_imdb REAL;
ALTER TABLE filmes ADD COLUMN data_imdb TEXT;
ALTER TABLE filmes ADD COLUMN data_votos_imdb TEXT;

-- IDs do Wikidata, inclusive de títulos fora do Catálogo, para os imports.
-- P577 guarda as datas de estreia usadas para conferir o ano de um slug.
CREATE TABLE metadados_wikidata (
    item        TEXT NOT NULL,
    propriedade TEXT NOT NULL,
    valor       TEXT NOT NULL,
    fonte       TEXT NOT NULL,
    data        TEXT NOT NULL,
    PRIMARY KEY (item, propriedade, valor)
) WITHOUT ROWID;
CREATE INDEX metadados_wikidata_por_valor ON metadados_wikidata(propriedade, valor);

CREATE TABLE rotulos_wikidata (
    item TEXT PRIMARY KEY,
    pt   TEXT,
    en   TEXT,
    mul  TEXT,
    codigo TEXT          -- P218 quando o item é um idioma
) WITHOUT ROWID;

-- Gêneros do IMDb (coluna genres do title.basics), para o cabeçalho do filme
-- na Recomendação. Não é Fato nem entra nos sinais: o gênero que vira
-- Evidência é o do Wikidata, em arestas. `genero` fica como o IMDb escreve
-- ("Sci-Fi"); a tradução sai de filmes/catalogo/generos.py.
CREATE TABLE generos_imdb (
    filme_id TEXT NOT NULL REFERENCES filmes(id),
    ordem    INTEGER NOT NULL,              -- posição na coluna genres, a partir de 1
    genero   TEXT NOT NULL,
    PRIMARY KEY (filme_id, ordem)
) WITHOUT ROWID;

-- Os 3 primeiros créditos de ator ou atriz de cada filme no title.principals do
-- IMDb, na ordem do campo `ordering`. Filme sem linha aqui: o IMDb não diz quem
-- é protagonista, e a régua do elenco fica como está.
CREATE TABLE elenco_principal_imdb (
    filme_id  TEXT NOT NULL REFERENCES filmes(id),
    ordem     INTEGER NOT NULL,             -- 1 a 3, entre os atores e atrizes do filme
    ator_imdb TEXT NOT NULL,                -- nconst
    PRIMARY KEY (filme_id, ordem)
) WITHOUT ROWID;

-- O nconst de cada ator ou atriz do Wikidata (P345), para casar a aresta de elenco com o crédito.
CREATE TABLE atores_imdb (
    item TEXT NOT NULL,                     -- QID
    imdb TEXT NOT NULL,                     -- nconst
    PRIMARY KEY (item, imdb)
) WITHOUT ROWID;
CREATE INDEX atores_imdb_por_imdb ON atores_imdb(imdb);

-- A entidade de elenco que está entre os 3 primeiros créditos do filme.
CREATE VIEW elenco_principal AS
SELECT DISTINCT c.filme_id, a.item AS entidade_id
FROM elenco_principal_imdb c JOIN atores_imdb a ON a.imdb = c.ator_imdb;

-- Os itens do Wikidata que são série de filmes ou franquia: P31 numa classe sob
-- Q24856 (série de filmes) ou Q196600 (franquia de mídia) pela P279. O P179 de
-- um filme também aponta para listas e rankings ("os 100 melhores da BBC"); a
-- aresta de série que não cai aqui sai na reconstrução. Tabela vazia (manifesto
-- anterior ao #49): as arestas de série ficam todas.
--
-- `raiz` diz sob qual das duas a classe cai (#165): só a série de filmes conta
-- para a Série na ordem, a franquia (Marvel, Star Wars) não. Um dump anterior
-- ao #165 não traz a raiz; ela fica nula, salvo quando a própria classe é uma
-- das duas.
CREATE TABLE series_de_filmes (
    item   TEXT NOT NULL,                   -- QID da série
    classe TEXT NOT NULL,                   -- QID do P31 que a põe sob Q24856 ou Q196600
    raiz   TEXT,                            -- Q24856 ou Q196600; nula se o dump não diz
    UNIQUE (item, classe, raiz)
);
CREATE INDEX series_de_filmes_por_raiz ON series_de_filmes(raiz, item);

-- A data de estreia de cada filme (P577 do Wikidata, a mais antiga), que ordena
-- os filmes de uma série (#165). O Wikidata grava a data só com ano como 1º de
-- janeiro; aqui ela fica só com o ano. Filme sem P577 não tem linha.
CREATE TABLE estreias (
    filme_id TEXT PRIMARY KEY REFERENCES filmes(id),
    data     TEXT NOT NULL                  -- AAAA-MM-DD, ou AAAA quando só o ano é certo
) WITHOUT ROWID;

-- Hierarquia de gêneros do Wikidata (P279, "subclasse de"): cada gênero que
-- algum filme usa e as classes acima dele. Um Veto a gênero desce por aqui
-- até os subgêneros. Não é Fato sobre filme; vem do dump wikidata-subgeneros.
CREATE TABLE subclasses_wikidata (
    item   TEXT NOT NULL,                   -- QID da subclasse
    classe TEXT NOT NULL,                   -- QID da classe imediatamente acima
    PRIMARY KEY (item, classe)
) WITHOUT ROWID;
CREATE INDEX subclasses_por_classe ON subclasses_wikidata(classe);

-- Séries de TV [show] (#507): um `tvSeries` ou `tvMiniSeries` do IMDb entra
-- em `filmes` com `kind = 'show'`; os filmes ficam com 'film'.
ALTER TABLE filmes ADD COLUMN kind TEXT NOT NULL DEFAULT 'film' CHECK (kind IN ('film', 'show'));
-- endYear do IMDb: o último ano de uma Série de TV (NULL nos filmes e na série que continua).
ALTER TABLE filmes ADD COLUMN ano_fim INTEGER;

-- Episódios [episode]: os `tvEpisode` do title.episode, de cada Série de TV do Catálogo, sem mínimo de votos.
CREATE TABLE episodios (
    id          TEXT PRIMARY KEY,                    -- tconst do episódio
    serie_id    TEXT NOT NULL REFERENCES filmes(id), -- tconst da Série de TV
    temporada   INTEGER,                             -- 0 é especial; NULL quando o IMDb não diz
    numero      INTEGER,
    titulo      TEXT NOT NULL,
    ano         INTEGER,
    duracao_min INTEGER
);
CREATE TABLE episodios_imdb (
    episodio_id TEXT PRIMARY KEY REFERENCES episodios(id) ON DELETE CASCADE,
    titulo_original TEXT,
    nota_imdb REAL
) WITHOUT ROWID;
CREATE INDEX episodios_por_serie ON episodios(serie_id, temporada, numero);

-- O nome de cada episódio lido do TMDB (#3790): em português, senão em inglês;
-- '' quando ele não tem nenhum. Sem linha, a temporada ainda não foi lida. O
-- `rebuild` a deixa vazia, e o app a preenche do cache das fontes.
CREATE TABLE nomes_de_episodios (
    episodio_id TEXT PRIMARY KEY REFERENCES episodios(id),
    titulo      TEXT NOT NULL
) WITHOUT ROWID;

-- A Galeria em ordem de título (#554): a chave da busca (search_key, sem
-- acento nem caixa), que a etapa 22_chaves_de_titulo preenche depois de
-- carregar os filmes, com o id para desempatar.
ALTER TABLE filmes ADD COLUMN chave_titulo TEXT;
CREATE INDEX filmes_por_titulo ON filmes(chave_titulo, id);

-- Os títulos de um filme (#466): o original do IMDb, o título brasileiro
-- escolhido e cada título conhecido, com a Fonte e a chave da busca.
-- `filmes.titulo` continua o primaryTitle do IMDb.

ALTER TABLE filmes ADD COLUMN titulo_original TEXT;  -- originalTitle do IMDb
ALTER TABLE filmes ADD COLUMN titulo_br TEXT;        -- pela prioridade de `steps/titles.ts`
ALTER TABLE rotulos_wikidata ADD COLUMN pt_br TEXT;  -- rótulo pt-br do Wikidata (#467)

-- O nome em inglês e o romaji (#4187), da etapa 25_nomes: nulos quando o título
-- não tem um próprio, e aí vale o original.
ALTER TABLE filmes ADD COLUMN titulo_en TEXT;
ALTER TABLE filmes ADD COLUMN titulo_romaji TEXT;

-- A ordem das linhas de uma Fonte é a preferência entre os títulos dela.
CREATE TABLE titulos (
    filme_id TEXT NOT NULL REFERENCES filmes(id),
    titulo   TEXT NOT NULL,
    fonte    TEXT NOT NULL,
    chave    TEXT,                                   -- search_key(titulo), da etapa
    UNIQUE (filme_id, fonte, titulo)
);
CREATE INDEX titulos_por_chave ON titulos(chave);

-- A busca do Catálogo (#469): cada chave (search_key) distinta dos títulos de
-- um filme, com os votos e o ano dele, e a de cada rótulo de `entidades`, com
-- quantos filmes ela liga, para a ordem sem mais junções; cada uma sob um
-- índice FTS5 de trigramas. A etapa `23_busca` enche tudo depois dos títulos.

CREATE TABLE titulos_busca (
    filme_id TEXT NOT NULL REFERENCES filmes(id),
    chave    TEXT NOT NULL,
    votos    INTEGER NOT NULL,
    ano      INTEGER,
    UNIQUE (filme_id, chave)
);
CREATE INDEX titulos_busca_por_chave ON titulos_busca(chave);

CREATE VIRTUAL TABLE titulos_busca_fts USING fts5(
    chave, content = 'titulos_busca', content_rowid = 'rowid', tokenize = 'trigram'
);

-- Os títulos de um filme nos outros países (#3816), do title.akas do IMDb:
-- uma linha por título, com os países dele. A busca só os lê depois dos de
-- `titulos_busca`, e por isso eles ficam fora dela e de `titulos`. `paises` são
-- os códigos do IMDb em ordem, com vírgula ("AT,DE"), vazio quando ele não diz.
-- `chave` é a search_key(titulo), da etapa, nula quando o filme já a tem em
-- `titulos`. `idioma` é o idioma que o IMDb diz (#3815), como o `lang` o
-- aceita: nulo quando ele não diz ou quando não vale em todos os países.
CREATE TABLE titulos_de_paises (
    filme_id TEXT NOT NULL REFERENCES filmes(id),
    titulo   TEXT NOT NULL,
    paises   TEXT NOT NULL,
    idioma   TEXT,
    chave    TEXT
);
CREATE INDEX titulos_de_paises_por_filme ON titulos_de_paises(filme_id);
CREATE INDEX titulos_de_paises_por_chave ON titulos_de_paises(chave) WHERE chave IS NOT NULL;

CREATE VIRTUAL TABLE titulos_de_paises_fts USING fts5(
    chave, content = 'titulos_de_paises', content_rowid = 'rowid', tokenize = 'trigram'
);

-- As siglas de um anime (#4187), as iniciais do romaji e do nome em inglês
-- ("snk"): a busca só as acha inteiras.
CREATE TABLE siglas_de_titulos (
    sigla    TEXT NOT NULL,
    filme_id TEXT NOT NULL REFERENCES filmes(id),
    PRIMARY KEY (sigla, filme_id)
) WITHOUT ROWID;

-- Uma linha por tipo da busca (person, genre, series) em que a entidade
-- tem filmes, com quantos.
CREATE TABLE rotulos_busca (
    entidade_id TEXT NOT NULL REFERENCES entidades(id),
    tipo        TEXT NOT NULL,
    chave       TEXT NOT NULL,
    filmes      INTEGER NOT NULL,
    PRIMARY KEY (entidade_id, tipo)
);
CREATE INDEX rotulos_busca_por_chave ON rotulos_busca(chave);

CREATE VIRTUAL TABLE rotulos_busca_fts USING fts5(
    chave, content = 'rotulos_busca', content_rowid = 'rowid', tokenize = 'trigram'
);

-- Os extras do TMDB que o `catalog:update` buscou para os Candidatos (#568):
-- elenco com foto e personagem, a certificação BR, o fundo e os títulos
-- alternativos BR, como `Extras` de `sources/Tmdb.ts`. A Ficha técnica lê
-- daqui antes de perguntar ao TMDB.
CREATE TABLE tmdb_extras (
    filme_id TEXT PRIMARY KEY REFERENCES filmes(id),
    json     TEXT NOT NULL
);

-- Quem o TMDB credita num título (#3819, ADR 0022): o elenco, as dez funções
-- da Ficha técnica e os estúdios. Um Fato cada, fora de `arestas`: a
-- Recomendação só lê daqui o que alguém escolheu sobre um deles (#3820). O
-- nome fica fora do `fato_id`.
CREATE TABLE creditos_tmdb (
    fato_id  TEXT NOT NULL,
    filme_id TEXT NOT NULL REFERENCES filmes(id),
    tipo     TEXT NOT NULL,               -- "person" ou "company"
    tmdb_id  INTEGER NOT NULL,            -- o número no TMDB, um por tipo
    papel    TEXT NOT NULL,               -- "cast", "director"..., "studio"
    nome     TEXT NOT NULL,
    fonte    TEXT NOT NULL,               -- "TMDB"
    data     TEXT NOT NULL,
    PRIMARY KEY (filme_id, tipo, tmdb_id, papel)
) WITHOUT ROWID;
CREATE INDEX creditos_tmdb_por_item ON creditos_tmdb(tipo, tmdb_id);

-- Que entidade do Catálogo é cada pessoa ou estúdio do TMDB, pelo Wikidata
-- (P4985 e P11806); nunca pelo nome.
CREATE TABLE itens_tmdb (
    tipo    TEXT NOT NULL,
    tmdb_id INTEGER NOT NULL,
    item    TEXT NOT NULL REFERENCES entidades(id),
    PRIMARY KEY (tipo, tmdb_id, item)
) WITHOUT ROWID;
CREATE INDEX itens_tmdb_por_item ON itens_tmdb(item);

-- Os nomes de `creditos_tmdb`, um por pessoa ou estúdio, para os filtros e as
-- buscas (#3820); quem tem par em `itens_tmdb` se acha pela entidade.
CREATE TABLE nomes_tmdb (
    tipo    TEXT NOT NULL,
    tmdb_id INTEGER NOT NULL,
    nome    TEXT NOT NULL,
    chave   TEXT NOT NULL,
    filmes  INTEGER NOT NULL,
    PRIMARY KEY (tipo, tmdb_id)
);
CREATE INDEX nomes_tmdb_por_chave ON nomes_tmdb(chave);

CREATE VIRTUAL TABLE nomes_tmdb_fts USING fts5(
    chave, content = 'nomes_tmdb', content_rowid = 'rowid', tokenize = 'trigram'
);
CREATE TRIGGER nomes_tmdb_novo AFTER INSERT ON nomes_tmdb BEGIN
    INSERT INTO nomes_tmdb_fts (rowid, chave) VALUES (new.rowid, new.chave);
END;

-- O que a mesma chamada traz para a Parecença dos filmes recentes (#1403,
-- mapa #1401), cada um com a Fonte TMDB e o dia em que o `catalog:update`
-- perguntou. As palavras-chave como o TMDB as escreve, em inglês.
CREATE TABLE palavras_chave_tmdb (
    fato_id    TEXT NOT NULL,
    filme_id   TEXT NOT NULL REFERENCES filmes(id),
    palavra_id INTEGER NOT NULL,          -- o id da palavra-chave no TMDB
    palavra    TEXT NOT NULL,
    fonte      TEXT NOT NULL,             -- "TMDB"
    data       TEXT NOT NULL,
    PRIMARY KEY (filme_id, palavra_id)
) WITHOUT ROWID;
CREATE INDEX palavras_chave_tmdb_por_palavra ON palavras_chave_tmdb(palavra);

-- As recomendações do TMDB de cada filme, só as que estão no Catálogo: a
-- posição é o lugar na lista do TMDB (sem os filmes sem ID do IMDb), e um
-- filme fora do Catálogo deixa um buraco na sequência. Sem contagens, então
-- sem lift.
CREATE TABLE recomendacoes_tmdb (
    fato_id        TEXT NOT NULL,
    filme_id       TEXT NOT NULL REFERENCES filmes(id),
    recomendado_id TEXT NOT NULL REFERENCES filmes(id),
    posicao        INTEGER NOT NULL CHECK (posicao > 0),
    fonte          TEXT NOT NULL,         -- "TMDB"
    data           TEXT NOT NULL,
    PRIMARY KEY (filme_id, recomendado_id)
) WITHOUT ROWID;
CREATE INDEX recomendacoes_tmdb_por_recomendado ON recomendacoes_tmdb(recomendado_id);

-- A coleção do TMDB (`belongs_to_collection`) de cada filme: os filmes que
-- o TMDB agrupa como uma franquia. A Série na ordem continua com a série de
-- filmes do Wikidata.
CREATE TABLE colecoes_tmdb (
    fato_id    TEXT NOT NULL,
    filme_id   TEXT PRIMARY KEY REFERENCES filmes(id),
    colecao_id INTEGER NOT NULL,          -- o id da coleção no TMDB
    nome       TEXT NOT NULL,
    fonte      TEXT NOT NULL,             -- "TMDB"
    data       TEXT NOT NULL
);
CREATE INDEX colecoes_tmdb_por_colecao ON colecoes_tmdb(colecao_id);

-- Os vetores do enredo [plot embeddings] (#1412, mapa #1401, ADR 0009): um
-- vetor por filme, do enredo da Wikipedia em inglês (senão a sinopse do TMDB)
-- com as palavras-chave do TMDB, que um modelo aberto rodou fora do motor,
-- numa máquina com GPU. Cada dimensão vai em int8 com a escala dela em
-- `modelos_de_vetor`: o valor é int8 / 127 × escala. Não é Fato nem
-- Evidência.
CREATE TABLE modelos_de_vetor (
    modelo    TEXT PRIMARY KEY,           -- o id do modelo, "Qwen/Qwen3-Embedding-4B"
    dimensoes INTEGER NOT NULL CHECK (dimensoes > 0),
    escalas   BLOB NOT NULL               -- float32 little-endian, uma por dimensão: a maior magnitude dela
);

CREATE TABLE vetores_do_enredo (
    filme_id TEXT PRIMARY KEY REFERENCES filmes(id),
    modelo   TEXT NOT NULL REFERENCES modelos_de_vetor(modelo),
    vetor    BLOB NOT NULL                -- int8, `dimensoes` bytes
) WITHOUT ROWID;
