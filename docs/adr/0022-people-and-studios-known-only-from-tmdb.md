# People and studios known only from TMDB are links of their own, outside `arestas`

A person or a studio had a page only when Wikidata knew it. TMDB fills the roles Wikidata leaves empty (#3813) and the whole crew list (#3814), so many names on a title's page led nowhere, and a Título acrescentado's cast and director were missing from those people's pages (#2511). The Dono decided that they get pages (#3819), and that she can filter by them, veto them and say she likes them (#3820, spec #3808).

## Decision

- **An id is TMDB's number with its kind: `tmdb-person-<n>` and `tmdb-company-<n>`.** TMDB numbers people and companies apart, so the number alone is ambiguous where both are targets (#3820). The id is never a name and never one of ours, so a `rebuild` cannot change it. It goes wherever a QID goes: `DetailEntity.id`, `CastMember.id`, `FullCrewMember.id`, `/nome/<id>` and `/estudio/<id>`.
- **An entry matches a Catálogo entity by an external id, never by its name.** Two tests, in this order:
  1. Wikidata's own statement of the TMDB number, P4985 for a person and P11806 for a company, in `itens_tmdb`. `catalog:update` asks for it in one more query (`wikidata-tmdb`), only for the people and studios of the Catálogo's titles.
  2. For a person the table does not have, TMDB's `/person` answer: its IMDb id against `atores_imdb`, then its Wikidata id against `entidades`. This runs when the page opens.

  TMDB gives a company no IMDb id, so P11806 is a studio's only match. The one place a name still counts is older than this ADR: TMDB's cast row takes the Catálogo's actor of the same name _on the same title_ (#563).

- **When a match appears, the old address leads to the matched page.** The engine answers `tmdb-person-7` with the page of `Q42`, whose `id` is `Q42`, and the route redirects when the two differ. Nothing is written: the match is read each time. So a wrong match on Wikidata goes away with the next dump, and the old address works again.
- **What a Pessoa saves about an entry keeps the TMDB id and is read through the match** (#3820). A saved choice is never rewritten. While there is no match it applies to the TMDB credits. After one, it applies to the entity.
- **The credits go into `creditos_tmdb`, one Fato each**, with Fonte `TMDB` and the day of the answer. The `fato_id` comes from the title, the kind, TMDB's number, the role, the Fonte and the day. The name and the match are not in it, so neither a renamed person nor a new match changes it. A Título acrescentado's credits are dated the day it joined, as its age rating is (ADR 0018), so the rebuild gives them the `fato_id` the join gave.
- **Only a choice someone made on an entry reads `creditos_tmdb` and `itens_tmdb`** (#3820). There are three: a filter (Explorar's people, composers and studios, the same ones in a Sessão, and "com fulano"), a Veto, and a Declarado or a Relato. All of them go through `catalog/tmdb-choices.ts`, and only for a target that is a TMDB id. No other signal, Restrição or Veto reads the two tables: Elo, Parecidos and the taste a Nota teaches still read `arestas` alone, and so does a choice on a QID, but for the studio and person filters, below. So someone with no such choice gets the same Recomendação as before, and a test compares the whole output with and without the credits.
- **The studio filter on a QID also reads the stored credits**, in Explorar (#4128) and, by the Dono's decision of 2026-12-27, in a Sessão (#4149). The studio's page lists them, so asking for the studio gives the same titles everywhere. Only which titles pass changes: the credits give no reason, no Evidência and no weight. A film kept by a refazer does not leave because TMDB alone credits an excluded studio on it.
- **A title comes once.** The titles of a choice are the union of the entry's credits and, once matched, the entity's edges. Two Vetos on one entity, one under each id, are one Veto, and restoring her data keeps one too.
- **Explorar's person filter has the titles of her page** (#4134), on a QID or on TMDB's id: every role the page has, the stored credits, and what TMDB lists for her now, read as the page reads it (`nameTitles`). It recommends nothing, so the rules above lose nothing. When TMDB is out, the filter has what the database knows, as the page does. A request names at most 20 people, because each may ask TMDB, as with the studios only TMDB has.
- **In a Sessão, a person on a QID also has the stored credits** (#4227, the Dono's decision of 2026-12-27), "com fulano" and the person filter alike, and the count before it. Only in the roles these filters always counted (`PERSON_ROLES`: direction, writing, cast, photography, production), so the page and Explorar may still have more. TMDB's id keeps every role of its credits (#3820). As with the studio, only which titles pass changes, and a kept film does not leave because of it.
- **For a choice, only Wikidata's number is a match.** A person's page can also match by the IMDb id TMDB answers with. A choice is read in a Recomendação, which asks TMDB nothing.

## Where the data comes from

| When                       | What                                                                                                                                                                       | TMDB requests added      |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `catalog:update`           | one Wikidata query for P4985 and P11806                                                                                                                                    | 0                        |
| `rebuild`                  | the cast, main crew and studios of each Candidato, from the pinned `tmdb-extras` dump; those of each Título acrescentado, from the answer its age rating already asks for  | 0                        |
| a Lançamento joins         | the same credits, from the same answer                                                                                                                                     | 0                        |
| a person's page            | `/person/<id>` with `combined_credits` and `external_ids` appended: the request the page already made, with more in the answer. One cached before this is asked again once | 0, plus the checks below |
| an unmatched studio's page | `/company/<id>` and up to 3 pages each of `/discover/movie` and `/discover/tv`                                                                                             | up to 7 per studio       |

A title in those on-demand lists becomes a tconst through Wikidata's TMDB ids (P4947 and P4983: 83% of the Catálogo's films and 69% of its Séries de TV, on the database of 2026-12-08) or the list of the Títulos acrescentados. One without either, but with the title and year of a Catálogo title, is confirmed by its `external_ids`, 20 per page at most. Every answer stays in the sources' cache for 6 months, as TMDB's terms ask, but for "nothing found", below.

These pages are open to anyone, and any number is an address, so what they ask of TMDB has a limit (review of #3808):

- **Only a number no stored title credits, and that matches no entity, counts.** The process asks about 20 of those a minute, over all visitors (`UNKNOWN_PER_MINUTE`). Past that the read fails with `rate_limited` and says to try again in a minute. A number with a credit, a match or a cached answer never counts. We did not require a stored credit: the whole crew list of a title outside the Candidatos leads to people no table has.
- **One request names at most 20 studios by TMDB's number**, over what it includes and excludes.
- **"Nothing found" is kept for a day.** That is TMDB's 404, and also the answer about someone with no title in the Catálogo, which is replaced by an empty one: it is large, and any number has one.
- **An older cached answer serves when the new question fails**, as with a `/person` cached before #3819.

A page never writes to the database. A write under the Catálogo's scope would empty its memo and its cached reads for everyone (ADR 0018).

## Why not

- **TMDB edges in `arestas`.** Every signal would read them at once, and the snapshots would move for people who chose nothing. The choices of #3820 read them one by one.
- **An id of ours.** It would need a table in `users.sqlite` to survive a rebuild. TMDB's number is already stable.
- **The match by name.** Two people with one name would become one, and the error would then be saved in someone's choices.
- **Asking TMDB for every title in bulk.** The 178 thousand titles outside the Candidatos would be as many requests. Their pages ask on demand.

## Consequences

- `tmdb-person-<n>` in an address, a saved choice or an API answer is permanent.
- Without the `wikidata-tmdb` dump the pages still work. People match only when their page opens, and no studio matches. The dump is optional in the manifest, as every group added after the first, but `db:publish --build` refuses a manifest without it unless `--allow-missing-dumps` is passed.
- A title Wikidata has no TMDB id for can be missing from an unmatched person's page if TMDB is out.
- `creditos_tmdb` adds about 60 MB to the served database (14 thousand Candidatos at some 30 credits each) and `itens_tmdb` at most 14 MB, on 2.8 GB. The first is an estimate from synthetic rows at the real counts, since the dump on hand predates the crew and studios of #3813.
- `nomes_tmdb`, the names a search looks in, adds about 25 MB: 158 thousand names with their trigram index, on synthetic credits at the real counts. The rebuild fills it, and a Lançamento that joins adds its own.
- A filter by an unmatched studio in Explorar also has the titles TMDB lists for it on demand, as its page has. A Sessão reads the stored credits, which every Candidato has.
- A matched studio's page lists Wikidata's titles and the stored TMDB credits. It does not ask TMDB for the rest, so a title outside the Candidatos that only TMDB ties to that studio is missing.
- An entry with no title in the Catálogo has no page, and neither has an unmatched person TMDB marks as an adult performer.
