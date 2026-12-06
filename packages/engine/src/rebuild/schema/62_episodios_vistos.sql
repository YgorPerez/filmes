-- Episódios vistos (#513): o histórico de episódios de cada Pessoa, do
-- arquivo episodes/<slug>.md do repo de dados. Um episódio é um Fato só,
-- por mais vezes que seja marcado. Cada Série de TV com um episódio visto
-- é Já vista dela (a view ja_vistos, abaixo), e, sem Nota da
-- própria Série, 3 ou mais episódios com nota dão uma Nota derivada em notas
-- (fato_id 'notas_de_episodios:...'): a mediana, na data da mais recente.
CREATE TABLE episodios_vistos (
    fato_id     TEXT PRIMARY KEY,
    pessoa      TEXT NOT NULL,
    serie_id    TEXT NOT NULL,                -- tconst da Série de TV
    serie_fato_id TEXT NOT NULL,              -- o fato_id do Já visto da Série ('series_vistas:...')
    episodio_id TEXT NOT NULL,                -- tconst do episódio
    data        TEXT NOT NULL,                -- quando viu; com sem_data, quando marcou
    sem_data    INTEGER NOT NULL DEFAULT 0 CHECK (sem_data IN (0, 1)),
    fonte       TEXT NOT NULL,
    nota        REAL CHECK (nota BETWEEN 1 AND 10) -- a nota do episódio, de 1 a 10; não é Nota
);
CREATE INDEX episodios_vistos_por_pessoa ON episodios_vistos(pessoa, serie_id);

-- O Já visto da Série de TV: uma linha por Pessoa e Série, na data e com a
-- Fonte do episódio mais recente, além das Notas e de ja_visto.
DROP VIEW ja_vistos;
CREATE VIEW ja_vistos AS
SELECT fato_id, pessoa, filme_id, tipo, data, fonte FROM notas
UNION ALL
SELECT fato_id, pessoa, filme_id, tipo, data, fonte FROM ja_visto
UNION ALL
SELECT serie_fato_id, pessoa, serie_id, 'declarado', max(data), fonte
FROM episodios_vistos GROUP BY pessoa, serie_id;
