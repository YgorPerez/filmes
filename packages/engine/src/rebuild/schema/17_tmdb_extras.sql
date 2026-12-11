-- Os extras do TMDB que o `catalog:update` buscou para os Candidatos (#568):
-- elenco com foto e personagem, a certificação BR, o fundo e os títulos
-- alternativos BR, como `Extras` de `sources/Tmdb.ts`. A Ficha técnica lê
-- daqui antes de perguntar ao TMDB.
CREATE TABLE tmdb_extras (
    filme_id TEXT PRIMARY KEY REFERENCES filmes(id),
    json     TEXT NOT NULL
);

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
