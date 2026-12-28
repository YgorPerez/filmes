# Markdown and git are the store, and the VPS is its only writer

**Superseded by [ADR 0010](0010-user-data-in-sqlite-on-the-vps.md)** (map #458): user data moves to `users.sqlite` on the VPS behind the `DataStore` seam, and filmes-dados becomes its nightly export.

Pessoas and Sessions live as Markdown with YAML frontmatter in filmes-dados, a private git repository, and everything else is derived: the SQLite database is rebuilt from the catalog dumps plus those files. Online, two Donos write through the web app and the MCP connector, and Ygor used to edit the files and run the engine on his own machine.

## Decision

- **Pessoas and Sessions stay Markdown in filmes-dados.** No database becomes the source of truth for them.
- **The VPS is the only writer.** Every write is a commit authored by the logged-in Pessoa and pushed with a deploy key that can write to that repository only. Nobody else pushes to filmes-dados after launch; a hand fix goes through the app, or through a commit the VPS pulls before its next write.
- **A failed push stays queued and is retried.** The commit is already in the VPS clone, so the write counts; after repeated failures the admin sees a banner.
- **The derived SQLite is built off the VPS, never on it.** Every week a GitHub Actions runner builds, checks and ships it by itself (#4075, `.github/workflows/weekly-catalog.yml`). By hand it is built on the Owner's PC (Windows, with the GPU in its WSL; until 2026-12-26 on servidor-azul, which died with its catalog) and shipped by `pnpm db:publish`. Both send it with rsync and swap it blue/green. The plot vectors and the Tags do modelo of new titles need the GPU and Claude Code, so they only come from the PC. What a runner cannot download again waits in a private folder on the VPS (`catalog:store`), since the repository, its logs, artifacts and caches are public. The on-demand sources' cache is a separate file that survives the swap. Web login sessions and OAuth tokens live in `auth.sqlite`, with no backup; a web session can belong to a Pessoa who is not a Dono, only for `/trakt` (ADR 0007). Trakt access and refresh tokens are encrypted with a VPS environment key and tied to the Pessoa and verified email. Disconnecting deletes the local grant and revokes the token on Trakt; a refresh token Trakt refuses deletes the grant too.

## Why

The files are readable and editable by hand, and git gives history, authorship and backup for free; the data is small (a few Pessoas, a Session per evening). A single writer removes merge conflicts and races between the two Donos and a hand edit, which a git store cannot resolve on its own.

## Consequences

- Writes are serialised on the VPS; the engine never writes filmes-dados from a test or from another machine (tests use `tests/fixture/dados`).
- Losing the VPS volume loses at most the queued pushes; losing `auth.sqlite` forces a new login and Trakt reconnection.
