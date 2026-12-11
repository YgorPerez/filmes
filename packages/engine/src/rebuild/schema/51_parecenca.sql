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

-- Os filmes com alguma linha em `vizinhos`, como semente ou como vizinho
-- (#1406): as recomendações do TMDB só valem entre dois filmes fora daqui. A
-- busca é pela chave, porque `vizinhos` não tem índice em `vizinho_id`.
CREATE TABLE filmes_na_vizinhanca (
    filme_id TEXT PRIMARY KEY
) WITHOUT ROWID;

-- As palavras-chave do TMDB como tags (#1404): cada palavra com a chave de
-- busca dela (`search_key`), que a junta ao vocabulário de tags e aos Climas,
-- e a raridade, ln(filmes com alguma palavra-chave / filmes com esta), sobre
-- os filmes que o `catalog:update` perguntou (os Candidatos).
CREATE TABLE palavras_tmdb_no_catalogo (
    palavra  TEXT PRIMARY KEY,
    chave    TEXT NOT NULL,
    raridade REAL NOT NULL
) WITHOUT ROWID;
CREATE INDEX palavras_tmdb_por_chave ON palavras_tmdb_no_catalogo(chave);

-- A norma do vetor das palavras-chave do TMDB de cada filme, cada palavra
-- pela raridade dela: raiz da soma das raridades ao quadrado.
CREATE TABLE normas_palavras_tmdb (
    filme_id TEXT PRIMARY KEY,
    norma    REAL NOT NULL
) WITHOUT ROWID;
