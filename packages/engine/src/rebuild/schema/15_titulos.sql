-- Os títulos de um filme (#466): o original do IMDb, o título brasileiro
-- escolhido e cada título conhecido, com a Fonte e a chave da busca.
-- `filmes.titulo` continua o primaryTitle do IMDb.

ALTER TABLE filmes ADD COLUMN titulo_original TEXT;  -- originalTitle do IMDb
ALTER TABLE filmes ADD COLUMN titulo_br TEXT;        -- pela prioridade de `steps/titles.ts`
ALTER TABLE rotulos_wikidata ADD COLUMN pt_br TEXT;  -- rótulo pt-br do Wikidata (#467)

-- A ordem das linhas de uma Fonte é a preferência entre os títulos dela.
CREATE TABLE titulos (
    filme_id TEXT NOT NULL REFERENCES filmes(id),
    titulo   TEXT NOT NULL,
    fonte    TEXT NOT NULL,
    chave    TEXT,                                   -- search_key(titulo), da etapa
    UNIQUE (filme_id, fonte, titulo)
);
CREATE INDEX titulos_por_chave ON titulos(chave);
