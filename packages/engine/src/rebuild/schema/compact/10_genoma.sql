-- Depois da carga (#891): o genoma, 18 milhões de linhas, guardava em cada
-- linha o fato_id em texto, a tag, a Fonte e a data, com três índices, e era
-- 3 GB do banco de 4,5 GB. Aqui ele vira três tabelas compactas e a view
-- `genoma`, com as mesmas colunas e os mesmos valores, que todo o resto lê
-- como antes. A carga continua escrevendo na tabela `genoma` de
-- `50_review.sql`, que sai no fim.

-- Cada tag do genoma, uma vez.
CREATE TABLE genoma_tags (
    id  INTEGER PRIMARY KEY,
    tag TEXT NOT NULL UNIQUE
);
INSERT INTO genoma_tags (tag) SELECT DISTINCT tag FROM genoma ORDER BY tag;

-- Cada Fonte com a data dela ("Tag Genome 2021", "MovieLens ml-latest"). Os
-- ids começam em 0, que o SQLite guarda sem nenhum byte.
CREATE TABLE genoma_fontes (
    id    INTEGER PRIMARY KEY,
    fonte TEXT NOT NULL,
    data  TEXT NOT NULL,
    UNIQUE (fonte, data)
);
INSERT INTO genoma_fontes (id, fonte, data)
SELECT row_number() OVER (ORDER BY fonte, data) - 1, fonte, data
FROM (SELECT DISTINCT fonte, data FROM genoma);

-- A relevância de cada tag para cada filme. `fato` são os 12 dígitos
-- hexadecimais do fato_id ("genoma:<12 dígitos>") em 6 bytes; um fato_id em
-- outra forma não cabe, e a carga falha.
CREATE TABLE genoma_relevancias (
    filme_id   TEXT NOT NULL,
    tag_id     INTEGER NOT NULL,
    relevancia REAL NOT NULL,
    fonte_id   INTEGER NOT NULL,
    fato       BLOB NOT NULL CHECK (length(fato) = 6),
    PRIMARY KEY (filme_id, tag_id)
) WITHOUT ROWID;
INSERT INTO genoma_relevancias (filme_id, tag_id, relevancia, fonte_id, fato)
SELECT g.filme_id, t.id, g.relevancia, f.id,
       CASE WHEN g.fato_id GLOB 'genoma:[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]'
            THEN unhex(substr(g.fato_id, 8)) END
FROM genoma g
JOIN genoma_tags t ON t.tag = g.tag
JOIN genoma_fontes f ON f.fonte = g.fonte AND f.data = g.data
ORDER BY g.filme_id, t.id;
-- As leituras por tag (o Clima, os grupos de tags, a Parecença) acham a
-- relevância e a Fonte no índice, sem ir à tabela.
CREATE INDEX genoma_relevancias_por_tag ON genoma_relevancias (tag_id, relevancia, fonte_id);

DROP TABLE genoma;

CREATE VIEW genoma (fato_id, filme_id, tag, relevancia, fonte, data) AS
SELECT 'genoma:' || lower(hex(r.fato)), r.filme_id, t.tag, r.relevancia, f.fonte, f.data
FROM genoma_relevancias r
JOIN genoma_tags t ON t.id = r.tag_id
JOIN genoma_fontes f ON f.id = r.fonte_id;
