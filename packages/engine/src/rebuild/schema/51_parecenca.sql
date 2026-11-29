-- O que a parecença (filmes/recomendacao/parecenca.py) usa do Tag Genome e das
-- tags do MovieLens inteiros, calculado uma vez na reconstrução
-- (filmes/banco/etapas/70_parecenca.py) em vez de a cada `recomendar --parecido`.

-- Por tag: no genoma, a média da relevância sobre todos os filmes do genoma (o
-- filme sem a linha conta 0); nas tags do MovieLens, a raridade, ln(filmes com
-- alguma tag / filmes com esta).
CREATE TABLE tags_no_catalogo (
    fonte TEXT NOT NULL CHECK (fonte IN ('genoma', 'tags_movielens')),
    tag   TEXT NOT NULL,
    valor REAL NOT NULL,
    PRIMARY KEY (fonte, tag)
) WITHOUT ROWID;

-- As tags mais próprias de cada filme, para o Clima (#439): no genoma, pela
-- relevância menos a média da tag (`tags_no_catalogo`), como a Parecença; nas
-- tags do MovieLens, pelos usuários. `posicao` é 1 mais quantas tags do filme
-- ficam acima dela (o empate divide a posição). Só até a 50ª.
CREATE TABLE posicoes_das_tags (
    fonte    TEXT NOT NULL CHECK (fonte IN ('genoma', 'tags_movielens')),
    filme_id TEXT NOT NULL,
    tag      TEXT NOT NULL,
    posicao  INTEGER NOT NULL CHECK (posicao BETWEEN 1 AND 50),
    PRIMARY KEY (fonte, filme_id, tag)
) WITHOUT ROWID;

-- A norma do vetor TF-IDF das tags do MovieLens de cada filme:
-- raiz da soma de (ln(1 + usuários) × raridade)².
CREATE TABLE normas_tags_movielens (
    filme_id TEXT PRIMARY KEY,
    norma    REAL NOT NULL
) WITHOUT ROWID;
