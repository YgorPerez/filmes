-- Os extras do TMDB que o `catalog:update` buscou para os Candidatos (#568):
-- elenco com foto e personagem, a certificação BR, o fundo e os títulos
-- alternativos BR, como `Extras` de `sources/Tmdb.ts`. A Ficha técnica lê
-- daqui antes de perguntar ao TMDB.
CREATE TABLE tmdb_extras (
    filme_id TEXT PRIMARY KEY REFERENCES filmes(id),
    json     TEXT NOT NULL
);
