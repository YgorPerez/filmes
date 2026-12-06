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
