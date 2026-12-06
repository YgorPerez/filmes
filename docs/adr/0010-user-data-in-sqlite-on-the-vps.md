# User data lives in SQLite on the VPS, with accounts and claims

ADR 0005 kept Pessoas and Sessions as Markdown in filmes-dados, a private git repository with the VPS as its only writer. That fit two Donos and a Session per evening. Map #458 opens sign-up with Google: every account is a Dono, many write at once, and a git commit per write, pushed one at a time, cannot carry that. This ADR supersedes 0005.

## Decision

- **Everything that reads or writes user data goes through the `DataStore` seam** (`packages/engine/src/data/`, #463). It is keyed by the path the document has in filmes-dados (`people/<slug>.md`, `sessions/<id>.md`, `imports/...`, the Trakt snapshot), with `read`, `list`, `write`, `remove` and `transaction({ author, message }, use)`. The codecs (Pessoa, Session, import files) stay as they are and call the store. No code outside `src/data/` touches the data folder; a guard in `pnpm check` enforces it. A new kind of user data (a Casa, a review, a push subscription) is a new codec under a new path prefix on the store, never a table or a file of its own.
- **`users.sqlite` holds the same documents** (#465). A `documents(path, body)` table keeps the exact text or bytes the git store would write, so the codecs and `rebuild` read them unchanged and the export is a plain dump. WAL, `BEGIN IMMEDIATE`, its own migrations (`src/data/users-schema/`). `FILMES_DATA_STORE` picks the store (`git` or `sqlite`); `FILMES_USERS_DB` names the file, by default `<banco>-users.sqlite`.
- **A `changes` table replaces `git log`.** Each transaction that changes something writes one row with its author, message and paths; a transaction that changes nothing writes none, as git makes no empty commit.
- **The user store commits first, then the derived database.** They are two files, not one with `ATTACH`: WAL gives no atomic commit across attached files. A crash between the two is healed by the start-up reload, which still rebuilds the user part of the derived database by reading through the store.
- **filmes-dados becomes a nightly export** (#480): `VACUUM INTO` copies (7 daily, 4 weekly) and one git commit per night with that day's `changes` messages, pushed with the existing deploy key. A failure shows the existing admin banner. `db:publish --build` keeps reading filmes-dados, up to a day old; the start-up reload fills the gap.
- **The migration is a byte-for-byte import, checked by a round-trip export** (#477, `pnpm data:import`, `pnpm data:export`). The cutover (#483) is a wizard step whose rollback is an export followed by `FILMES_DATA_STORE=git`.
- **Accounts live in `users.sqlite` from day one**, whichever store is on, so sign-up does not wait for the cutover. An account is identified by Google's `sub`, not by the e-mail. Sign-up creates the account and her own Pessoa (`owner: true`, `self`): every account is Dono of her own Pessoa. The "not a Dono" login and the Trakt-only web session of ADR 0007 go away (#497).
- **Access is `person_access(person, account, self|keeper)`** (#516). The Donos of today get `keeper` on every Pessoa that exists when they first log in, so they keep seeing what they see now. A new Pessoa is kept by the account that created it; a guest of the Session link, by the Session Dono's account. A Session is visible to the accounts with access to its Dono and to the `self` account of each Presente. Slugs stay global and unique.
- **A Pessoa is claimed** (#518, #521) by matching verified e-mail at sign-up, or by a one-use, revocable signed link a keeper makes, valid 7 days. Keepers stay keepers after the claim; the claimed Pessoa can remove them. An account whose `self` Pessoa has Notas cannot claim a second one.
- **`auth.sqlite` is unchanged**: login sessions and OAuth tokens, still with no backup. MCP grants keep the account id (#524).

## Why

The data stays as documents because the codecs, `rebuild`, the test fixture and the hand-readable export all speak that shape; swapping the store behind one seam lets eleven maps keep writing while the storage moves. SQLite on the VPS gives concurrent writers one lock per process and a commit in microseconds, where a git commit and a push took seconds and serialised every Dono behind them. Keeping git as a nightly export keeps the history and the off-site backup ADR 0005 got for free.

## Consequences

- The audit trail is `changes`, not `git log`; the nightly commit groups a day's messages, so git history loses per-write authorship.
- Losing the VPS volume between two nights loses that day's writes unless a `VACUUM INTO` copy survives; losing `auth.sqlite` forces a new login, as before.
- Tests run on both stores (Vitest projects) and reach documents through `fixture.docs`, never the folder.
- A maintainer who sees `documents(path, body)` should not normalise it into tables: the codecs and the export depend on the exact bytes.
