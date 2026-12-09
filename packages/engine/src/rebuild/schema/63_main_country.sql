-- País do filme (#1155): the one country a film belongs to in the country
-- filter and in the Estatísticas, chosen by `24_main_country` among its
-- `pais` edges (P495). A film without a `pais` edge has no row. The Ficha
-- técnica still reads every `pais` edge.
CREATE TABLE main_countries (
    film_id    TEXT PRIMARY KEY REFERENCES filmes(id),
    country_id TEXT NOT NULL REFERENCES entidades(id)
) WITHOUT ROWID;
CREATE INDEX main_countries_by_country ON main_countries(country_id);
