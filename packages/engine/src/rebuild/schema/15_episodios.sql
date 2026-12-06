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
CREATE INDEX episodios_por_serie ON episodios(serie_id, temporada, numero);
