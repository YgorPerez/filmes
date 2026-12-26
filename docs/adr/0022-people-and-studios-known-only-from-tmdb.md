# People and studios known only from TMDB are links of their own, outside `arestas`

A person or a studio had a page only when Wikidata knew it. TMDB fills the roles Wikidata leaves empty (#3813) and the whole crew list (#3814), so many names on a title's page led nowhere, and a Filme acrescentado's cast and director were missing from those people's pages (#2511). The Dono decided that they get pages, and that the Recomendação does not read them yet (spec #3808).

## Decision

- **An id is TMDB's number with its kind: `tmdb-person-<n>` and `tmdb-company-<n>`.** TMDB numbers people and companies apart, so the number alone is ambiguous once #3820 keeps both as targets. The id is never a name and never one of ours, so a `rebuild` cannot change it. It goes wherever a QID goes: `DetailEntity.id`, `CastMember.id`, `FullCrewMember.id`, `/nome/<id>` and `/estudio/<id>`.
- **An entry matches a Catálogo entity by an external id, never by its name.** Two tests, in this order:
  1. Wikidata's own statement of the TMDB number, P4985 for a person and P11806 for a company, in `itens_tmdb`. `catalog:update` asks for it in one more query (`wikidata-tmdb`), only for the people and studios of the Catálogo's titles.
  2. For a person the table does not have, TMDB's `/person` answer: its IMDb id against `atores_imdb`, then its Wikidata id against `entidades`. This runs when the page opens.

  TMDB gives a company no IMDb id, so P11806 is a studio's only match. The one place a name still counts is older than this ADR: TMDB's cast row takes the Catálogo's actor of the same name _on the same title_ (#563).

- **When a match appears, the old address leads to the matched page.** The engine answers `tmdb-person-7` with the page of `Q42`, whose `id` is `Q42`, and the route redirects when the two differ. Nothing is written: the match is read each time. So a wrong match on Wikidata goes away with the next dump, and the old address works again.
- **What a Pessoa saves about an entry keeps the TMDB id and is read through the match** (#3820). A saved choice is never rewritten. While there is no match it applies to the TMDB credits. After one, it applies to the entity.
- **The credits go into `creditos_tmdb`, one Fato each**, with Fonte `TMDB` and the day of the answer. The `fato_id` comes from the title, the kind, TMDB's number, the role, the Fonte and the day. The name and the match are not in it, so neither a renamed person nor a new match changes it. A Filme acrescentado's credits are dated the day it joined, as its age rating is (ADR 0018), so the rebuild gives them the `fato_id` the join gave.
- **No signal, Restrição or Veto reads `creditos_tmdb` or `itens_tmdb`.** They are not in `arestas` because everything that ranks reads `arestas`. A test compares the whole output of a Recomendação with and without them.

## Where the data comes from

| When                       | What                                                                                                                                                                       | TMDB requests added      |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `catalog:update`           | one Wikidata query for P4985 and P11806                                                                                                                                    | 0                        |
| `rebuild`                  | the cast, main crew and studios of each Candidato, from the pinned `tmdb-extras` dump; those of each Filme acrescentado, from the answer its age rating already asks for   | 0                        |
| a Lançamento joins         | the same credits, from the same answer                                                                                                                                     | 0                        |
| a person's page            | `/person/<id>` with `combined_credits` and `external_ids` appended: the request the page already made, with more in the answer. One cached before this is asked again once | 0, plus the checks below |
| an unmatched studio's page | `/company/<id>` and up to 3 pages each of `/discover/movie` and `/discover/tv`                                                                                             | up to 7 per studio       |

A title in those on-demand lists becomes a tconst through Wikidata's TMDB ids (P4947 and P4983: 83% of the Catálogo's films and 69% of its Séries de TV, on the database of 2026-12-08) or the list of the Filmes acrescentados. One without either, but with the title and year of a Catálogo title, is confirmed by its `external_ids`, 20 per page at most. Every answer stays in the sources' cache for 6 months, as TMDB's terms ask.

A page never writes to the database. A write under the Catálogo's scope would empty its memo and its cached reads for everyone (ADR 0018).

## Why not

- **TMDB edges in `arestas`.** Every signal would read them at once, and the snapshots would move. #3820 brings them in one use at a time.
- **An id of ours.** It would need a table in `users.sqlite` to survive a rebuild. TMDB's number is already stable.
- **The match by name.** Two people with one name would become one, and the error would then be saved in someone's choices.
- **Asking TMDB for every title in bulk.** The 178 thousand titles outside the Candidatos would be as many requests. Their pages ask on demand.

## Consequences

- `tmdb-person-<n>` in an address, a saved choice or an API answer is permanent.
- Without the `wikidata-tmdb` dump the pages still work. People match only when their page opens, and no studio matches. The dump is optional in the manifest, as every group added after the first.
- A title Wikidata has no TMDB id for can be missing from an unmatched person's page if TMDB is out.
- `creditos_tmdb` adds about 60 MB to the served database (14 thousand Candidatos at some 30 credits each) and `itens_tmdb` at most 14 MB, on 2.8 GB. The first is an estimate from synthetic rows at the real counts, since the dump on hand predates the crew and studios of #3813.
- A matched studio's page lists Wikidata's titles and the stored TMDB credits. It does not ask TMDB for the rest, so a title outside the Candidatos that only TMDB ties to that studio is missing.
- An entry with no title in the Catálogo has no page, and neither has an unmatched person TMDB marks as an adult performer.
