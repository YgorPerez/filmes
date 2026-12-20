# Lançamentos join the Catálogo at runtime, kept by a list in users.sqlite

Until now the Catálogo came only from `rebuild`. The served database was a file built from the pinned dumps, and at runtime the engine wrote only user Fatos into it. A Lançamento under the dumps' 100-vote floor, which is most upcoming films, had no row: no page, no Já vi, no Watchlist, no Nota (spec #2457). The Dono decided that every Lançamento with an IMDb id is a normal film.

## Decision

- **A Lançamento joins the Catálogo when the releases list is read** (#2459). For each one with a tconst (TMDB's `external_ids`) and no `filmes` row, the engine writes a minimal row: TMDB's pt-BR and original titles, the year of its Brazilian date, `kind` film, no votes and no IMDb rating. The titles go into `titulos` and the search tables (`titulos_busca` and its FTS index), so the film can be found at once. The code calls it a Filme acrescentado (`CatalogAddition`, `packages/engine/src/catalog/additions.ts`).
- **It goes through the engine's one write connection, in a `DataStore` transaction.** The same transaction puts the tconst, TMDB's id and the day on the list of the Filmes acrescentados (`DataStore.addToCatalog`, read back with `catalogAdditions`). The author is the engine, and the transaction runs with no `AccountAccess`, so reading a page never spends a Conta's write limit. If the write fails, for example in maintenance, the list is served as it is and the next read adds the film.
- **The list lives in `users.sqlite`, in its own table** (`catalog_additions`, a `users-schema` migration), read and written only through the `DataStore`. The `git` store keeps it as `catalog/additions.csv` in filmes-dados. `data:export` writes that CSV, `data:import` reads it back into the table, and the backup's `VACUUM INTO` and the nightly export carry it. A film never leaves the list.
- **The connection memo forgets the Catálogo when a film joins.** `Connection.memo` (#888) kept values computed from the Catálogo for the life of a file. A transaction whose paths include the list's (`catalog/...`) bumps the catalog version of the cache of results and starts a new memo generation.
- **The Candidato rules do not change.** With no votes and no rating, a Filme acrescentado fails the `[catalog]` thresholds until a rebuild loads its numbers. It still shows up wherever `filmes` is read: the Galeria, search, marks, Histórico and Stats.

## Why

The served database is replaced on every deploy (ADR 0006): the deploy takes an online backup of the live file with its WAL, migrates the copy, and swaps it in. A runtime row is in that backup, so a plain migrate-and-swap keeps it. A `db:publish --build` from filmes-dados would not, and the list is what lets `rebuild` (#2460) bring every added film back. A list kept only in the served database would die with the next rebuild.

The list is not a Pessoa's document, so it does not fit ADR 0010's rule that new user data is a document under a path prefix. It is the operator's record of which films the Catálogo took on, shared by every Pessoa. A table gives it a key that refuses a second entry, and a read with no parsing. It stays behind the `DataStore` seam, with the git store's CSV under its own path prefix, so `rebuild`, the export and both test stores reach it the same way, and only the VPS writes the real one (ADR 0010).

## Consequences

- The served database now has two kinds of runtime writes: user Fatos and Catálogo rows. A rebuild that ignores the list drops pages people have shared, so `rebuild` must load every tconst on it (#2460). It takes a tconst the pinned IMDb dump has from the dump, under the vote floor, and any other from TMDB's `/movie/<id>` answer through the sources' cache. With no TMDB answer (no key, TMDB down) the film stays out of that one database and stays on the list, so the next rebuild brings it back; the rebuild does not fail for it.
- Changing `filmes`, `titulos` or the search tables means checking `insertAddedFilm` too: it writes the same rows a rebuild's steps write.
- `catalog/` is the list's path prefix in both stores and in the cache scopes of `Sqlite`. A document under it would clear the Catálogo memo on every write.
- The `changes` trail and the nightly commit list each addition as `catalog add <tconst>...` by `filmes`.
