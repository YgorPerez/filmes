-- Curtidas e Comentários públicos (#601, mapa #459), de hearts/<slug>.md e
-- comments/<tipo>/<id>/<comentário>.md: a cópia que as contagens, a lista de
-- comentários e o Feed leem, sempre pela regra de Visibilidade
-- (social/visibility.ts). O alvo é '<tipo>:<id>' (diary:..., list:...).
CREATE TABLE hearts (
    person TEXT NOT NULL,                   -- quem curtiu: o nome do arquivo
    target TEXT NOT NULL,
    since  TEXT NOT NULL,                   -- o dia da Curtida
    PRIMARY KEY (person, target)
);
CREATE INDEX hearts_by_target ON hearts(target);

CREATE TABLE public_comments (
    id      TEXT PRIMARY KEY,               -- 2026-11-20-1
    target  TEXT NOT NULL,
    author  TEXT NOT NULL,
    text    TEXT NOT NULL,
    written TEXT NOT NULL,
    edited  TEXT                            -- NULL: nunca editado
);
CREATE INDEX public_comments_by_target ON public_comments(target);
