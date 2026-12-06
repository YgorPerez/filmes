-- Assistidas (#609, map #586): the Já vistos with a real watch date, one per
-- Pessoa, film and day. A Reprise is one with the Rewatch flag or with an
-- earlier Assistida of the same film. Stats by year and calendar read here;
-- all-time totals read ja_vistos.
CREATE VIEW assistidas AS
WITH marcadas AS (
    SELECT pessoa, filme_id, assistida AS data, fonte, reprise
    FROM ja_visto WHERE assistida IS NOT NULL
    UNION ALL
    SELECT pessoa, filme_id, assistida, fonte, 0
    FROM notas WHERE assistida IS NOT NULL
), dias AS (
    SELECT pessoa, filme_id, data, min(fonte) AS fonte, max(reprise) AS marcada
    FROM marcadas GROUP BY pessoa, filme_id, data
)
SELECT pessoa, filme_id, data, fonte,
       CASE WHEN marcada = 1
              OR row_number() OVER (PARTITION BY pessoa, filme_id ORDER BY data) > 1
            THEN 1 ELSE 0 END AS reprise
FROM dias;
