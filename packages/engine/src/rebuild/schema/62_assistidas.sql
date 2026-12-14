-- The Fatos only their Pessoa sees: her "só eu" app watches (#1742, a
-- former Diário entry's among them) and her Fatos of a Sessão she hid
-- (`hidden_sessions`, map #1740).
CREATE VIEW private_facts AS
SELECT fato_id FROM watch_notes WHERE visibility = 'private'
UNION
SELECT j.fato_id FROM ja_visto j
  JOIN hidden_sessions h ON h.person = j.pessoa AND h.session = j.sessao
UNION
SELECT n.fato_id FROM notas n
  JOIN hidden_sessions h ON h.person = n.pessoa AND h.session = n.sessao;

-- Assistidas (#609, map #586): the Já vistos with a real watch date, one per
-- Pessoa, film and day. A Reprise is one with the Rewatch flag or with an
-- earlier Assistida of the same film. Stats by year and calendar read here;
-- all-time totals read ja_vistos. An app watch with a day is one, its "já
-- tinha visto" (`watch_notes`) the flag. A watch that was a Diário entry
-- (#1744, a `diario:` Fato) keeps the Diário's rule (#927): without the
-- Revisão, for a film she already has an earlier Assistida of (an import, the
-- Cartaz, another entry), it logs that same viewing again and is no
-- Assistida. `privada` is 1 when only "só eu" watches (#1742; a hidden
-- Sessão's, map #1740) give the day:
-- out of public stats.
CREATE VIEW assistidas AS
WITH fatos AS (
    SELECT j.fato_id, j.pessoa, j.filme_id, j.assistida AS data, j.fonte,
           max(j.reprise, coalesce(w.rewatched, 0)) AS reprise,
           j.fato_id IN (SELECT fato_id FROM private_facts) AS privada
    FROM ja_visto j LEFT JOIN watch_notes w ON w.fato_id = j.fato_id
    WHERE j.assistida IS NOT NULL
    UNION ALL
    SELECT n.fato_id, n.pessoa, n.filme_id, n.assistida, n.fonte,
           coalesce(w.rewatched, 0), n.fato_id IN (SELECT fato_id FROM private_facts)
    FROM notas n LEFT JOIN watch_notes w ON w.fato_id = n.fato_id
    WHERE n.assistida IS NOT NULL
), outras AS (
    SELECT * FROM fatos WHERE fato_id NOT LIKE 'diario:%'
), diario AS (
    SELECT * FROM fatos WHERE fato_id LIKE 'diario:%'
), marcadas AS (
    SELECT pessoa, filme_id, data, fonte, reprise, privada FROM outras
    UNION ALL
    SELECT d.pessoa, d.filme_id, d.data, d.fonte, d.reprise, d.privada
    FROM diario d
    WHERE d.reprise
       OR (NOT EXISTS (SELECT 1 FROM outras o
                       WHERE o.pessoa = d.pessoa AND o.filme_id = d.filme_id
                         AND o.data < d.data)
           AND NOT EXISTS (SELECT 1 FROM diario e
                           WHERE e.pessoa = d.pessoa AND e.filme_id = d.filme_id
                             AND e.data < d.data))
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
