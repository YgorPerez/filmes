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
