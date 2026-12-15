# A Finder TV device belongs to one Casa

A shared TV needs the current members of a Casa, their suggestions and a way to record what they watched (#1810, map #1802). A Google login on the TV would give everyone holding the remote access to a Dono's account. A link for one Pessoa would have to be shared or replaced whenever the group changes.

## Decision

The app issues one revocable bearer token per installation. A Dono member approves the pairing on a phone and explicitly chooses the Casa. The TV never receives a login cookie. Any Dono member can disconnect a device from the Casa page. Whoever can use the remote can act for any current member within the TV operations.

1. The TV posts to `/api/tv/codigo`. It displays the eight-letter `code` and the QR (`qrSvg`, encoding the returned `url`). The QR opens `/tv?codigo=…` on the configured app origin. Visiting the URL only fills the form. A same-origin submission with a logged-in Dono is required.
2. The TV alone keeps the separate random 256-bit `pollToken`. It posts to `/api/tv/token` with that bearer every `interval` seconds. HTTP 202 means pending. One successful poll receives `deviceToken` and the public device `id`. HTTP 410 means start again. The short code alone cannot collect a grant.
3. Subsequent requests use `Authorization: Bearer <deviceToken>`. The token is the Casa slug and 256 random bits separated by a dot. The slug selects a document and proves nothing. Under `tv_devices` in that Casa, the DataStore keeps only the SHA-256 digest of the whole token, a random public id and the pairing day. The TV can show the last four hex digits of the id to match the Casa page. A deleted Casa leaves no grant for a new Casa that takes its slug.
4. Every device operation checks the grant and current membership. The TV opens a fresh Sessão via `recommendSession`, under a Dono member (prefer a Presente), with exactly the chosen Presentes. It may confirm only an eligible film in a Sessão opened by this device for this Casa. The ordinary web rule for a Dono among the Presentes stays in force. The TV receives film metadata and, from `GET debrid`, its own Casa's debrid service and key (#1812), which it needs to play. It never receives another Casa's key, a Pessoa's e-mail, Evidence or anything a Dono's login would see.

## HTTP contract

All replies are JSON and private, with caching disabled. A missing or revoked bearer gets HTTP 401. The API accepts member slugs, IMDb film ids and integer ratings from 1 to 10.

| Request under `/api/tv/` | Input                                           | Result                                                                                                                                                                                                                                        |
| ------------------------ | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET `perfis`             | —                                               | Casa slug, name and profiles with initials, avatar colours and each one's `playbackProfile` (#1811).                                                                                                                                          |
| POST `prateleiras`       | `{person}`                                      | One member's shelf rows with film cards                                                                                                                                                                                                       |
| POST `sessao`            | `{attendees: [slug, slug, …]}`                  | Session id in `session` and ranked `films`                                                                                                                                                                                                    |
| POST `hoje`              | `{session, film}`                               | Confirmed film and session                                                                                                                                                                                                                    |
| POST `assistida`         | `{film, viewers: [{person, rating?}, …], day?}` | Film and viewing day. `day` (`YYYY-MM-DD`) is the day she watched, Hoje when absent; a day after Hoje or more than 7 days before it is `invalid_usage`. Send the group at the watch threshold, then each optional rating with the same `day`. |
| GET `debrid`             | —                                               | The Casa's debrid service and key (#1812) as `{debrid: {service, key}}`, or `{debrid: null}` without one; 503 when the server cannot open the stored key.                                                                                     |

## Consequences

The current single server keeps up to 512 pending exchanges in memory for ten minutes, at most ten per client IP. Approval reserves the code before the Casa write. A restart during pairing or loss of the one successful poll response requires a new code. An approved but uncollected device can be removed on the Casa page. Multiple replicas would need one shared, atomic exchange store. Issued tokens survive restarts and work until revoked. They belong in the TV's secure storage and never in URLs or logs.

The engine writes the group's Assistidas with the day the TV sends, or Hoje without one. The TV queues reports made offline and retries them, so it sends the day of the viewing: a retry after midnight still lands on that day. The 7 days bound the queue and keep a TV from back-dating a viewing further. A repeated report for the same member, film and day keeps one Finder TV entry. A later Nota updates it and a retry with no Nota preserves the previous one.

The server encrypts each Casa's debrid key with AES-256-GCM under `FILMES_DEBRID_CHAVE`, hashed once with SHA-256 and no key derivation function. That value must therefore be random and high entropy (32 random bytes, as `prepare-vps.sh` makes it), never a passphrase. Changing it leaves every stored key unreadable until each Casa saves its key again, and `GET debrid` answers 503 meanwhile.
