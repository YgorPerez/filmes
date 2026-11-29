-- Tags do modelo [model tags] (#390): o tom de um filme sem genoma, que
-- subagentes do Claude Code leram do enredo da Wikipedia ou da sinopse do TMDB
-- com a rubrica do #388 (ADR 0009). Só filme sem nenhuma linha em `genoma`: o
-- genoma vence. Puxam o Clima e contam na Parecença como o genoma (a partir de
-- `[model_tags] min_confidence`), tiram filme só a partir de `min_removal`.
-- Não é Fato: não vira Evidência nem linha do filme.
CREATE TABLE tags_do_modelo (
    filme_id  TEXT NOT NULL,
    tag       TEXT NOT NULL,              -- em minúsculas, do vocabulário dos Climas e dos grupos de tags
    confianca REAL NOT NULL CHECK (confianca > 0 AND confianca <= 1),
    PRIMARY KEY (filme_id, tag)
) WITHOUT ROWID;
CREATE INDEX tags_do_modelo_por_tag ON tags_do_modelo(tag);
