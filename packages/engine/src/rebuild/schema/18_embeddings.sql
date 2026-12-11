-- Os vetores do enredo [plot embeddings] (#1412, mapa #1401, ADR 0009): um
-- vetor por filme, do enredo da Wikipedia em inglês (senão a sinopse do TMDB)
-- com as palavras-chave do TMDB, que um modelo aberto rodou fora do motor,
-- numa máquina com GPU. Cada dimensão vai em int8 com a escala dela em
-- `embedding_models`: o valor é int8 / 127 × escala. Não é Fato nem
-- Evidência.
CREATE TABLE embedding_models (
    model  TEXT PRIMARY KEY,              -- o id do modelo, "Qwen/Qwen3-Embedding-4B"
    dims   INTEGER NOT NULL CHECK (dims > 0),
    scales BLOB NOT NULL                  -- float32 little-endian, um por dimensão: a maior magnitude dela
);

CREATE TABLE embeddings (
    film_id TEXT PRIMARY KEY REFERENCES filmes(id),
    model   TEXT NOT NULL REFERENCES embedding_models(model),
    vector  BLOB NOT NULL                 -- int8, `dims` bytes
) WITHOUT ROWID;
