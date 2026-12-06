-- Seguir (#597): quem segue quem, de follows/<slug>.md de cada Pessoa. De mão
-- única; o Perfil, as listas e o Feed leem daqui, sempre pela regra de
-- Visibilidade (social/visibility.ts).
CREATE TABLE follows (
    follower TEXT NOT NULL,                 -- quem segue: o nome do arquivo
    followed TEXT NOT NULL,                 -- o Perfil seguido
    since    TEXT NOT NULL,                 -- o dia em que passou a seguir
    PRIMARY KEY (follower, followed)
);
CREATE INDEX follows_by_followed ON follows(followed);
