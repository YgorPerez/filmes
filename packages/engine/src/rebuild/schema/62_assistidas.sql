-- Assistidas (#609, map #586): the Já vistos with a real watch date, one per
-- Pessoa, film and day. A Reprise is one with the Rewatch flag or with an
-- earlier Assistida of the same film. Stats by year and calendar read here;
-- all-time totals read ja_vistos. A Diário entry (#630) with a watch day is
-- one, its Revisão the flag; "não lembro" is a Já visto only. A Diário entry
-- without the Revisão for a film she already has an earlier Assistida of
-- (an import, the Cartaz, another entry) logs that same viewing again: it is
-- no Assistida (#927). `privada` is 1 when only private Diário entries or
-- "só eu" app watches (#1742, `watch_notes`) give the day: out of public
-- stats. An app watch's "já tinha visto" is its Rewatch flag.
CREATE VIEW assistidas AS
WITH outras AS (
    SELECT j.pessoa, j.filme_id, j.assistida AS data, j.fonte,
           max(j.reprise, coalesce(w.rewatched, 0)) AS reprise,
           coalesce(w.visibility = 'private', 0) AS privada
    FROM ja_visto j LEFT JOIN watch_notes w ON w.fato_id = j.fato_id
    WHERE j.assistida IS NOT NULL
    UNION ALL
    SELECT n.pessoa, n.filme_id, n.assistida, n.fonte,
           coalesce(w.rewatched, 0), coalesce(w.visibility = 'private', 0)
    FROM notas n LEFT JOIN watch_notes w ON w.fato_id = n.fato_id
    WHERE n.assistida IS NOT NULL
), marcadas AS (
    SELECT * FROM outras
    UNION ALL
    SELECT d.person, d.film_id, d.watched, 'diário', d.rewatched,
           d.visibility = 'private'
    FROM diary_entries d
    WHERE d.watched IS NOT NULL
      AND (d.rewatched
        OR (NOT EXISTS (SELECT 1 FROM outras o
                        WHERE o.pessoa = d.person AND o.filme_id = d.film_id
                          AND o.data < d.watched)
            AND NOT EXISTS (SELECT 1 FROM diary_entries e
                            WHERE e.person = d.person AND e.film_id = d.film_id
                              AND e.watched < d.watched)))
), dias AS (
    SELECT pessoa, filme_id, data, min(fonte) AS fonte, max(reprise) AS marcada,
           min(privada) AS privada
    FROM marcadas GROUP BY pessoa, filme_id, data
)
SELECT pessoa, filme_id, data, fonte,
       CASE WHEN marcada = 1
              OR row_number() OVER (PARTITION BY pessoa, filme_id ORDER BY data) > 1
            THEN 1 ELSE 0 END AS reprise,
       privada
FROM dias;
