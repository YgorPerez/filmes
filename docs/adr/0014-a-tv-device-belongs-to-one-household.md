# A Finder TV device belongs to one Casa

A shared TV needs the current members of a Casa, their suggestions and a way to record what they watched (#1810, map #1802). A Google login on the TV would give everyone holding the remote access to a Dono's account. A link for one Pessoa would have to be shared or replaced whenever the group changes.

## Decision

The app issues one revocable bearer token per installation. A Dono member approves the pairing on a phone and explicitly chooses the Casa. The TV never receives a login cookie. Any Dono member can disconnect a device from the Casa page. The remote can act for current members within TV operations, subject to each profile's PIN.

1. The TV posts to `/api/tv/codigo`. It displays the eight-letter `code` and the QR (`qrSvg`, encoding the returned `url`). The QR opens `/tv?codigo=…` on the configured app origin. Visiting the URL only fills the form. A same-origin submission with a logged-in Dono is required.
2. The TV alone keeps the separate random 256-bit `pollToken`. It posts to `/api/tv/token` with that bearer every `interval` seconds. HTTP 202 means pending. One successful poll receives `deviceToken` and the public device `id`. HTTP 410 means start again. The short code alone cannot collect a grant.
3. Subsequent requests use `Authorization: Bearer <deviceToken>`. The token is the Casa slug and 256 random bits separated by a dot. The slug selects a document and proves nothing. Under `tv_devices` in that Casa, the DataStore keeps only the SHA-256 digest of the whole token, a random public id and the pairing day. The TV can show the last four hex digits of the id to match the Casa page. A deleted Casa leaves no grant for a new Casa that takes its slug.
4. Every device operation checks the grant and current membership. The TV opens a fresh Sessão via `recommendSession`, under a Dono member (prefer a Presente), with exactly the chosen Presentes. It may confirm only an eligible film in a Sessão opened by this device for this Casa. The ordinary web rule for a Dono among the Presentes stays in force. The legacy TV receives film metadata and, before cutover only, from `GET debrid`, its own Casa's debrid service and key (#1812), which it needs to play. It never receives another Casa's key, a Pessoa's e-mail, Evidence or anything a Dono's login would see.

## HTTP contract

All replies are JSON and private, with caching disabled. A missing or revoked bearer gets HTTP 401. The API accepts member slugs, IMDb film ids and integer ratings from 1 to 10.

| Request under `/api/tv/` | Input                                           | Result                                                                                                                                                                                                                                        |
| ------------------------ | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET `perfis`             | —                                               | Casa slug, name and profiles with initials, avatar colours and each one's `playbackProfile` (#1811).                                                                                                                                          |
| POST `prateleiras`       | `{person}`                                      | One member's shelf rows with film cards                                                                                                                                                                                                       |
| POST `sessao`            | `{attendees: [slug, slug, …]}`                  | Session id in `session` and ranked `films`                                                                                                                                                                                                    |
| POST `hoje`              | `{session, film}`                               | Confirmed film and session                                                                                                                                                                                                                    |
| POST `assistida`         | `{film, viewers: [{person, rating?}, …], day?}` | Film and viewing day. `day` (`YYYY-MM-DD`) is the day she watched, Hoje when absent; a day after Hoje or more than 7 days before it is `invalid_usage`. Send the group at the watch threshold, then each optional rating with the same `day`. |
| GET `debrid`             | —                                               | Before cutover only (410 afterwards). The Casa's debrid service and key (#1812) as `{debrid: {service, key}}`, or `{debrid: null}` without one; 503 when the server cannot open the stored key.                                               |

## Consequences

The current single server keeps up to 512 pending exchanges in memory for ten minutes, at most ten per client IP. Approval reserves the code before the Casa write. A restart during pairing or loss of the one successful poll response requires a new code. An approved but uncollected device can be removed on the Casa page. Multiple replicas would need one shared, atomic exchange store. Issued tokens survive restarts and work until revoked. They belong in the TV's secure storage and never in URLs or logs.

The engine writes the group's Assistidas with the day the TV sends, or Hoje without one. The TV queues reports made offline and retries them, so it sends the day of the viewing: a retry after midnight still lands on that day. The seven-day limit applies to legacy `assistida` reports. Downloaded playback uses the event protocol below. A repeated report for the same member, film and day keeps one Finder TV entry. A later Nota updates it and a retry with no Nota preserves the previous one.

The server encrypts each Casa's debrid key with AES-256-GCM under `FILMES_DEBRID_CHAVE`, hashed once with SHA-256 and no key derivation function. That value must therefore be random and high entropy (32 random bytes, as `prepare-vps.sh` makes it), never a passphrase. Changing it leaves every stored key unreadable until each Casa saves its key again, and `GET debrid` answers 503 meanwhile.

## Server-side playback resolution (#1874, map #1843)

A paired Android device or browser sends `POST /api/tv/resolver` with its bearer and JSON
`{"household":"casa-do-bruno","attendees":["bruno","iara"],"film":"tt0000001"}`.
For an episode use the series IMDb id and add both `season` and `episode` as positive integers.
A same-origin browser with a personal Conta can omit the bearer and request only its own profile in a Casa it belongs to.
An explicit Authorization header always takes precedence over cookies. Check the device and every current member on every request and again after provider I/O.
The resolver checks the unlock for every protected attendee at the same boundary as membership, including quality changes.

Only the playing device receives `{"url":"https://media.example/fixture.mp4","next":1}`.
It fetches bytes directly and can retry with `"from":1` after a player failure. Finder skips unsupported or failed candidates in order. Exhaustion returns 404, revoked access 401 and unavailable configuration 503. Treat the URL as a bearer capability. Keep it out of logs, controller events, history and persistent caches. Send the title and episode to the TV and let it resolve independently.

An entry may declare `"resolution":720` (video height in pixels). With `"qualities":true` in the request, the response includes the selected resolution if known and a `qualities` array of distinct configured heights for this title and Casa. The list contains no media URLs. A new request with `"resolution":480` resolves only that height, with the same authorization and fallback rules. Unlabelled sources remain available for the default request. No transcoding is implied.

### Source and provider policy

The operator supplies an ordered JSON array in `FILMES_PLAYBACK_SOURCES` for authorized media only. Each entry uses the request's household, film and optional season and episode, plus either:

- `"url":"https://media.example/fixture.mp4"` for a public, credential-free HTTPS asset. Only use stable public media here. Remove entries before a Casa slug is reused.
- `"service":"premiumize","folder":"…","file":"…","verifiedCrossNetwork":true` for a file in that Casa's account after the check below. Finder calls [Premiumize folder/list](https://www.premiumize.me/api) with a bearer header and selects the file's CDN link by id. The API documents this link without guaranteeing that another network can use it. Leave the flag absent pending verification. Recheck after account, provider or network policy changes.

The request cannot supply source URLs, provider ids, keys or verification. An explicit source list takes precedence, including an empty list.

When the list is unset, a Dono can verify a Real-Debrid Premium account and enable it for the addon sources under the current encrypted credential. Rotating the key requires a fresh opt-in. On playback the server queries the public addons (a configured Torrentio, Brazuca Torrents and public MediaFusion, #1935) by catalog id and episode coordinates, merges their torrents by infoHash and ranks them (plays on the device, audio in the profile's language, quality up to the device cap, already held by the account, seeds), checks access again before adding the selected magnet, selects the video and requests a direct link with remote traffic disabled. Only Real-Debrid receives the bearer. The player must request a different source explicitly to avoid consuming quota on speculative fallback. Pending jobs are reused for one hour in the same server process. A saved key alone does not authorize playback. A Casa without Real-Debrid enabled gets the same ranked torrents back as `torrent_only`, for the hand-off to the app, and no addon ever receives a key.
[Real-Debrid](https://api.real-debrid.com/) has dedicated-server and sharing restrictions and a separate remote traffic option.
[AllDebrid](https://docs.alldebrid.com/) documents IP blocks and server refusals.
[TorBox](https://support.torbox.app/en/articles/9836406-can-i-use-my-account-with-many-different-ip-s) allows multiple IPs, but [links expire](https://support.torbox.app/en/articles/15315517-why-are-my-download-links-not-working). Account access alone does not demonstrate playback of a server-issued link.

### Cutover

1. Leave the variable unset on the existing deployment until validation. The legacy endpoint refuses Real-Debrid credentials even when the variable is unset. The resolver requires explicit Casa activation in this mode. In an isolated fixture deployment, setting the variable (even to an empty or malformed value) disables GET debrid for every bearer. Keep it set to `[]` to stop playback safely.
2. With authorized test media and a test Casa, verify the provider permits this use. On a staging resolver and a paired device on a different public network, verify playback, seeking and retry without a service credential on the device. Repeat in a browser including CORS and byte ranges. Record provider, date, client, outcome and expiry, never keys or URLs. No live provider or two-network playback has been verified yet.
3. Upgrade clients, drain old instances, set the variable on every instance and verify GET debrid returns 410 with an existing grant. Never roll back to a build or configuration that redistributes keys. Rotate previously disclosed keys at each provider, save replacements in the Casa and clear legacy device caches. Changing the server encryption key cannot revoke a provider credential.
4. Revoke existing provider links where possible. Otherwise previously issued URLs may work until expiry, including after unpairing. Revocation stops new resolution. Public assets remain public.

## Live controls (#1875, map #1843)

Every TV with Finder on its screen can be controlled (#3035, Owner decision of 2026-12-23). That includes one that signed in with the Casa password and one paired before this rule. The app says it is a TV on the code request and on the password sign-in (`X-Finder-Device: android-tv`), and `target` keeps that with the grant so that a TV is never taken for a phone. The header is a statement, not hardware attestation, and `target` opens nothing: a TV without it can still be controlled. There is no receiver checkbox.

The consent is a scan. "Conectar celular" on the TV asks for a code, and its QR opens `/controle?codigo=…`. A code works once, lasts five minutes, belongs to one TV and dies with that TV's connection. A phone of the same Casa that claims it becomes a remembered remote, with no prompt on the TV. A used, expired or unknown code, or one of another Casa, is refused with that reason; the answer never names the other Casa. Five wrong codes in a minute make a phone wait. Opening the address in a browser claims nothing.

The TV remembers a phone in its own grant, `tv_devices.<tv>.remotes.<phone id>` with the Pessoa who scanned and the day. The entry holds no secret: the phone proves itself with its own bearer each time. It goes away when someone removes the phone in "Controles conectados", when the phone or the TV signs out or is disconnected, and when the Pessoa who scanned leaves the Casa. A remembered phone takes the TV again after either side or the server restarts, with no scan.

Nitro accepts `/api/tv/ao-vivo` through the Nginx upgrade map. A single process holds live connections. The TV keeps one connection while Finder is on its screen, in the app and in the player (`open`), and the player borrows it for its Presentes (`viewing`). The server checks the grant, the membership and the entry through the app on every delivery, and every 15 seconds on open connections with nothing to deliver, so a removed phone or TV is cut off within seconds. If the app cannot answer, a delivery fails closed and the device connects again. The close codes tell the device what to do: 1008, its access is gone and it stops; 4001, the TV forgot this phone; anything else, connect again.

A remote acts as the TV's own remote control. It needs membership and a remembered phone, never a PIN proof: a locked profile's PIN is still asked on the TV. Reports contain playback fields only. Each playback command consumes a nonce for the last report and the TV checks its media generation, sample and monotonic age. The TV sends actual state after actions, on seek completion and every 2.5 seconds. A report expires after ten seconds. Never log typed text, codes or PINs.

The same connection carries the remote for all of Finder (#3036): `key`, `volume`, `text` and `submit` to the TV, with the same check on every delivery and no nonce, and `screen` back, with where the TV is, its volume and the focused field's name and kind. `screen` never holds a field's value. A key goes `down` and `up`; the phone repeats `down` every second while it is held and the TV lets go after 2.5 seconds of silence, so a phone that drops does not leave an arrow pressed.

The TV needs no accessibility service and no system permission, so the remote works only inside Finder. Arrows and OK enter by `InputMethodManager.dispatchKeyEventFromInputMethod`, because `ViewRootImpl` moves the focus only for keys that pass its own input stages: dispatching to the decor view reaches the views and moves nothing. Back goes straight to the focused window instead, because Android 16 takes it before those stages. Dialogs have their own window, found with `WindowInspector` from Android 10 on; below that the keys reach only the activity.

Apps from before #3035, and the site until #3040, keep the older frames: the TV opens a viewing with `host`, each sender asks with `request`, someone approves on the TV, and the approval ends with the viewing, the connection or 30 idle minutes. `host` still requires `target`. A TV on `open` never shows in their `list`. Keep the resolver deployment gate above in place.

## Shared web access (#1845)

A Dono member sets or replaces both fields on the Casa page. The Casa document stores a SHA-256 digest of the normalized identifier and a salted scrypt password verifier. Identifier uniqueness is checked inside the same DataStore transaction as the write. Personal exports and anonymized copies omit the verifier.

On the web, a same-origin form posts to `/api/casa/entrar`. The server keeps the Casa slug and credential revision returned by `signInHousehold` behind an opaque HttpOnly cookie. Only the current server process knows the sessions, up to 4,096 for at most one day. A restart requires signing in again. The browser navigates between `/perfis` and `/perfis?pessoa=…`. Each read checks the credential revision and current membership. Replacing the credentials invalidates old sessions even when the identifier stays the same. Signing out deletes that browser session.

The shared screens in `@filmes/finder/screens` take platform renderers for the fields, submit control and profile choices. Native sign-in can reuse the engine verification and these screens. An installation needs a separately revocable grant (#1846). Keep the credential revision on the server and keep both kinds of shared access separate from personal authentication and the legacy TV key endpoint.

## Personal web playback (#1849, map #1843)

The film page and the search sheet show a start or resume action to a member with a configured film. Only an explicit play request resolves a link. On media failure the browser sends the previous response's `next` as `from` and keeps the playhead. Native track selection depends on the browser exposing the corresponding audio and text tracks.

A same-origin personal session can post `posicao` and `assistida` with the Casa slug in `household`, for its own Pessoa only. Membership is checked inside each write. The browser uses the TV's existing per-day viewing and its scale, reporting past 90% (#1816) and reusing the returned day when the viewer chooses a rating. An Authorization header always selects the device path.

## Shared web playback (#1850, map #1843)

A same-origin POST to `/api/casa/escolher` redirects one viewer to personal shelves or opens a fresh group Session and redirects to `/perfis?sessao=…`. Following a film link adds `filme`. Neither Back nor a reload creates a Session. The browser login retains its last eight groups for navigation. The Session records a namespaced digest of that browser's random token in the existing opening-device field. No device grant is issued.

Only the Casa endpoints accept this login. Before opening a group Session, the browser collects each required PIN. The server checks the exact group, current membership and each proof when restoring the saved Session, exploring, resolving a source, confirming the film and writing activity. An edit invalidates the saved version even if the original viewers return. A PIN reset requires a fresh proof for that viewer. Successful resolution confirms the group film and binds subsequent reports to the resolved film for that selection. The picker posts the designated attendee in `escolha`. Keep this choice through PIN prompts, store it with the browser group and use its playback preferences. A filtered group retains that choice while the viewer remains selected. Otherwise the profile exploring supplies it. A report past 90% records all selected viewers together. Each optional Nota reuses that day and the same viewers, so skipping or retrying preserves earlier Notas. The shared picker and rating prompt in `@filmes/finder/screens` take platform controls.

## Film playback position (#1858)

Read the current position with `POST /api/tv/posicao` and `{film, attendees}` on a paired device or `{film, household, person}` in a personal session. The device uses its own Casa and the browser can act only for its owner. A shared browser posts `{film, household, attendees, session}` to `/api/casa/posicao` after resolving that film. A solo Casa profile sends an empty session. For group playback (#1859), the device sends the selected attendee slug in `chooser`. The TV retains its own chooser and attendees when receiving a title, even from a controller outside the group. The shared browser server takes the chooser from the saved group regardless of request order. Start at that attendee’s position in this Casa, or zero if absent. Single viewers and legacy devices omitting the field retain the first-attendee default. The reply contains `film`, `position` in milliseconds and `revisions` in attendee order.

On a player-confirmed pause, paused seek or exit, send the same request with the confirmed `position` and the last acknowledged `revisions`. Serialize writes for the title. The transaction checks all members and revisions before updating any of them. A stale or repeated request fails with 400. Never rebase an old sample onto fresh revisions. Read again when opening the film. Completion advances the revision even from position zero to reject late pauses. After a failed write, send the next sample with the last acknowledged revisions. Only a revision-checked write of position zero completes playback. The browser sends it when playback crosses the viewing threshold, independently of the Assistida. History and Nota reports never change positions because even an undated first report may be a retry after another device paused.

## Source choice (#1855, map #1843)

With `sources: true`, the resolver includes `sources`, the one-based numbers of eligible entries in the same Casa and title (including episode coordinates). These are the same numbers as `next`, so a skipped entry can leave a gap. The provider or local decoder may still fail to play an eligible file. Only the resolved entry carries a URL.

A choice of N sends `from: N - 1`. A media error sends `from: next` and exhaustion leaves the choices available for retry. Resolution checks permissions again. The prepared TV player reports its actual number as `source` with the new generation, never a URL or a provider id. This number is independent of picture resolution and is local to that title on that receiver.

On a phone, online episodes use the same resolution protocol as films. Picture-in-picture controls target the active Media3 player. Source changes keep the playhead, play intent and manual track choices for that episode. Match by language and track identity, keep captions off when explicitly disabled, and fall back to the profile when a choice is missing. Never reuse a track number across sources.

## Shared Android access (#1846)

Phones and TVs can post the Casa identifier and password to `/api/tv/entrar`. It shares the browser's failed-attempt limit. After verifying the password, the engine rechecks the credential revision inside the write transaction and issues a new device grant marked `shared`. Kotlin stores the bearer in the same protected slot as a QR grant. Neither the password nor a personal cookie is needed on subsequent requests.

A Dono can remove one installation by its public id. Replacing Casa credentials removes all shared grants in that transaction and preserves QR pairings. Shared grants can request playback and record Assistidas and Notas for current members. They cannot fetch the legacy debrid key. A TV that entered this way is controlled like any other (see Live controls).

## Profile PIN (#1848)

A personal Conta can set, replace or remove a four-digit PIN on its own Pessoa or one it keeps. Check the live person_access row inside the write. The salt and scrypt verifier stay in users.sqlite, outside documents, exports and anonymous copies. Removing the last access deletes the verifier. Personal playback already requires that Conta and its own Pessoa.

A shared login or QR grant lists protected members with `locked: true`. POST `/api/tv/desbloquear` with the device bearer and JSON fields `person` and `pin` for each locked attendee. Append each returned `unlock` to the bearer with a dot, including for the live socket. Five failed attempts from one client in a minute block further attempts for a minute. A proof authenticates the device, current random PIN salt and six-hour expiry with a server-process HMAC key. Restarting the server or resetting the PIN invalidates proofs. The shared browser keeps proofs server-side for the active profile and its group, bound to a random session. Each discovery request checks the primary profile and every selected attendee. Returning to the picker or switching the primary profile clears the proofs. Controlling a TV grants no proof. Legacy debrid credentials are unavailable while any member is locked.

Android keeps server proofs in memory across activities and clears them at the picker. Delivery acknowledges each viewer separately so a locked viewer keeps their own pending entries in order.

## Temporary Conta and Casa administration (#1877)

The profile picker and the list of members have different lifetimes. Selecting viewers changes no membership. The personal pages keep their URLs, server rendering and forms. The site, phone and TV share the Perfil and Histórico switches. Phones open the remaining personal actions in the system browser, with Google sign-in when necessary. On TV these actions require a separate personal device. Neither a shared installation nor a temporary administrator receives a personal login or a profile unlock.

| Action                                                                                                                                   | Authority                                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Public profile and history visibility                                                                                                    | Personal Conta for self on the site or a separate temporary approval for that same Pessoa                                |
| Own name, keepers, blocks, data export, imports and deletion                                                                             | Personal browser. Keep private data, identity changes, linked accounts and irreversible actions off shared installations |
| Notifications                                                                                                                            | The personal browser that owns the push subscription                                                                     |
| Set, replace or remove a PIN and edit playback preferences                                                                               | Personal Conta for self or a Pessoa it keeps                                                                             |
| Create or delete a Casa, pair a new installation, approve administration, change defaults, lists or collection                           | Existing personal routes and engine checks                                                                               |
| Rename, add or remove members, disconnect devices, replace shared credentials, choose streaming services, replace or remove a debrid key | Dono member on the personal page or an installation acting under that member's temporary approval                        |

A paired or password-connected installation posts `start` to `/api/tv/administrar`. It displays a QR of the Casa page with the device and the ADM code in the query, and the code itself only when asked (#3039). Opening that page fills the form and approves nothing. Only Kotlin holds the random proof. A same-origin form on the personal Casa page posts the code, Casa and exact device id to `/api/tv/aprovar`. Approval consumes the code. The server checks the current account, Dono, membership and device. A casting nonce has no role in this exchange.

For Conta, the installation names the selected member in `personal` when starting. A separate EU code requires the personal form for that installation. The signed-in Dono must be that member. A keeper cannot consent for someone else. The approval covers only opening the visibility controls and setting `public` and `history` for that slug. The server never accepts those changes under ADM. Neither scope authorizes PIN changes, and a PIN unlock grants neither scope. The server binds the account ID and verifies the current account, membership revision and device inside the visibility write. The two scopes replace each other. The installation receives only the name, slug and switch states for Conta, with no account identifiers, activity or credentials.

The installation sends `open`, then individual actions. Each accepted request consumes its proof before a write. The server runs the existing operations as the approving Conta. Inside the write transaction, after any password derivation or service lookup, the engine checks that the approval is still active, the same Dono still belongs to the Casa and the device id still has the original token hash. Each new membership gets a random revision in the Casa document. Removing a member drops that revision, so adding the same Pessoa back cannot revive an old approval. An existing membership without a revision keeps that value until removal.

A successful self-disconnect or password change that revokes this installation returns only `{ "saved": true, "signedOut": true }`. The device drops its grant and returns to login. Downloads remain available with their local protection. Only explicit sign-out clears the files and verifiers. Otherwise the server checks access again before returning the updated page and a fresh proof. The response omits credentials. Exit, Back and backgrounding drop local access and request cancellation. The server expires pending requests and idle sessions after five minutes. A new request replaces the previous one for that installation. A lost response requires starting over. The single process keeps up to 512 entries, all lost on restart.

## Local playback after removal (#1863)

An online PIN unlock also enrolls a salted PBKDF2 verifier in the installation's Keystore-encrypted preferences. The Downloads PIN prompt checks it locally. Five failures block attempts for a minute. Opening the picker or restarting requires a fresh PIN. Local access never contributes a proof to the bearer. The last PIN successfully verified online on this device protects the files until another successful unlock or a confirmed removal of the PIN. When a PIN first appears after a download, the authenticated device roster supplies a recovery credential for that PIN revision. It contains the public installation id and an HMAC of that id keyed by the random 128-bit PIN salt. It contains neither the salt nor a PIN verifier. Kotlin keeps it in the encrypted lock slot only until enrollment, outside the JavaScript bridge. A previously enrolled verifier still takes precedence.

After removal, the first unlock of an unenrolled library needs connectivity. Only `desbloquear` accepts this credential as a bearer. It checks the credential against the current profile salt and checks the PIN under the normal attempt limit. Success returns only `{"confirmed":true}`. It cannot issue a grant, a profile proof or a media URL. Kotlin rechecks that the same credential still protects the library before enrolling the local verifier. A server restart preserves this capability. Replacing or removing the PIN invalidates it. A legacy library with neither a verifier nor a recovery credential needs the original live grant for enrollment. If neither path remains, keep the files locked. Supporting recovery in that case would require a separate owner authorization.

Cache playback preferences per profile in the encrypted settings slot, accepting the old autoplay boolean on upgrade. Local playback selects compatible audio and subtitle tracks only after checking file access. It needs neither the grant nor a remote lookup.

Keep the latest Casa roster separate from the last known protection of each library. Removing a member ends their online requests, transfers and live control while other members keep their grant. A rejected device grant ends all of them. Neither event expires or deletes completed media. A replacement pairing requires explicit sign-out while files remain. Sign-out removes the local libraries and their verifiers.

## Episode playback position (#1860)

Use the film position endpoint and add `season`, `episode` (positive ordinal) and `episodeId` (IMDb id), with the series IMDb id in `film`. All three must identify the same unambiguous catalog entry. One revision per viewer and series prevents a delayed pause in the previous episode from replacing the next one. The designated chooser supplies the position only for the requested episode and Casa.

Send `completed: true` with position zero when the player reaches the viewing threshold. A seek back to zero leaves the episode open. The same transaction records the episode once for each viewer. The shelf finds the next numbered episode with a configured source in that Casa, skipping ambiguous ordinals. With no successor the series leaves the shelf. A reconnect retries an unacknowledged completion before the latest replay pause, using only acknowledged revisions. Once playback moves to a new title, retry the previous episode through the history endpoint alone. Reading progress consumes no write quota. A conflict requires reopening playback. Downloaded files retain their separate offline queue.

## Downloaded playback (#1865)

A phone saves one event per confirmed pause, completion or rating in encrypted device preferences before delivery. Each event has a random UUID, the local calendar day of viewing, the device time in epoch milliseconds and the membership revision from the last roster. A rating reuses the completion time with a new ID. Only the viewer of the download participates. Offer the next download according to the profile countdown setting. Keep the previous episode available to rate.

On reconnect, refresh the roster before sending any event. Drop events whose membership is absent or has changed, including a removal followed by a new invitation. Wait for an online unlock for a protected profile. A local PIN grants file access only. Losing the grant discards pending events and leaves completed files and their local protection in place until sign-out.

Send one authenticated `POST /api/tv/sincronizar` per event. Use `{id, person, membership, film, day, at, position, completed?, rating?}` and the same optional `season`, `episode`, `episodeId` triple as `posicao`. A completion has position zero. A rating is an integer from 1 through 10 on a completed event. Any valid viewing day through Hoje is accepted. The server checks the grant, current membership revision and PIN inside the write. An original membership without a revision uses an empty string.

The server saves the receipt in the viewer's `playback_events` alongside the position and history through the DataStore. Keep receipts across restarts because the phone may miss an acknowledgement indefinitely. Check receipts after authorization and before looking up a possibly removed episode. The phone removes only the acknowledged or permanently invalid (HTTP 400) event. Keep locked profiles queued until online unlock and retry transport and server failures. Ordinary online writes retain their revision checks and record server time. Offline events advance the viewer's revision only when the viewing time is strictly newer. A missing time, future time, time inconsistent with the viewing day, tie or legacy position with unknown time preserves existing progress. Authorized history still applies on the viewing day. Keep the last reliable rating time in `playback_ratings` per film and day, or per episode, independently of progress. A later pause cannot suppress a rating. Once a reliable rating exists, only a strictly later reliable rating replaces it. The phone clock is an estimate and cannot establish ordering between devices with undetected clock skew.

## Casting and replacement (#1878)

A connected phone or an approved browser browses the Casa's eligible titles through `POST /api/tv/transmitir` with `household` and its own `attendees`. The response contains only catalog titles and unambiguous episode metadata. This request cannot select the people on the TV.

A ready TV accepts `start`. During playback the sender asks for confirmation before sending `replace`. Both carry the film id and, for an episode, the series id in `film` plus `episodeId`, `season` and `episode`. A confirmation stays bound to the displayed media generation. The first accepted command spends the sample across all controllers. Track and source choices are one-based numbers from the prepared player. Subtitle zero disables captions. The receiver determines the successor for `next`. A next-episode offer allows replacement as well as advancing.

`start` and `replace` need a player on the TV to report. A TV with nothing playing takes a title through `title` instead (#3037). The phone sends the same film and episode fields. The server checks the connection and the membership as for any delivery, and passes it to the TV with the phone's id (`controller`) and the person chosen there (`chooser`), both taken from the connection and never from the frame. The TV answers `opening`, `asking`, `nobody` (no profile chosen on it) or `busy`, and the server returns the answer only to that phone. A TV with a player open answers `busy`, so this frame never replaces what is on. The title plays for the people chosen on the TV. When `chooser` is someone else, the TV asks whose choice it is, with the PIN of a locked profile, and closes the player it opened for the question if the answer is no or the phone leaves.

With `film`, `transmitir` answers about that film alone, which lets a Casa whose sources come from add-ons, with no list of its own, cast any title it can play.

For a film outside its local results the TV requests `title: true` from the resolver. Only a successful device resolution can include the catalog title, under the TV's own grant and viewers. The prepared player passes the film id and title to the detail screen. A controller cannot supply the display name.

The same viewing retains the TV's chooser, group and connected phones. Pause the outgoing player and wait for the revision-checked checkpoint before opening the replacement. A failed pause write keeps the old player. Before reading the next position, the serial worker retries a failed completion with the original revisions. After that point it retries only the missing history, so the new episode keeps its revisions.

## Next episode (#1861)

The designated chooser's playback profile supplies `autoplay`, enabled by default. A personal Conta changes it under Você → Reprodução, or a keeper opens Reprodução from the Pessoa’s page (#2044). The device retains the last setting per profile for local playback, separate from PIN proofs. Offline advancement checks the unlocked library again before opening the file.

With `successor: true`, an episode resolution includes `nextEpisode` only for an unambiguous later episode with an authorized source in this Casa. The field carries catalog metadata. Starting that episode still requires a fresh resolution and position read. Completion at the watch threshold only updates history. Actual playback end offers ten seconds to cancel, or just a manual action when disabled.

A TV with an offer reports `countdown: true` while counting and `false` for manual next. Only a connected controller with a fresh sample can send `cancel` while counting or `next` for either offer. Expiry and manual commands consume the same offer on the Android main thread. Normal transport controls resume with the next prepared player or a replay.
