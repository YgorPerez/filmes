-- Os Favoritos (#660) de cada Pessoa, de favorites/<slug>.json, na ordem
-- dela, para "Nos Favoritos de" na página do filme (#1174). Não são
-- Evidência: nada da recomendação lê esta tabela.
CREATE TABLE favorites (
    person TEXT NOT NULL,
    position INTEGER NOT NULL,
    film TEXT NOT NULL,
    PRIMARY KEY (person, position)
) WITHOUT ROWID;
CREATE INDEX favorites_by_film ON favorites(film);
