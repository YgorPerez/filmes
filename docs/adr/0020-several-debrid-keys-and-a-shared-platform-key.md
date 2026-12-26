# Several debrid keys per Casa, and a shared platform key

A Casa keeps one debrid key today, and only Real-Debrid resolves sources on the server. When that account fails, the Casa loses its debrid. A Casa whose members never open a debrid account has none at all (#3434, map #3432).

## Decision

Each debrid service is a `DebridClient`: what an account holds, open a file, add a torrent, remove what was added, and what the service can do (convert for a browser, check a cache in bulk). The ranking stays one list of files for every key. The name avoids "provider", which the glossary rules out for a debrid service.

A Casa keeps at most one key per service. An admin may also keep one **platform key** (Chave do Finder) per service, shared by the Casas an admin authorizes. It serves a Casa with no key, or one whose keys are all refused, without premium or down. It opens only what the service already has cached, so one Casa never fills the download slots the others share.

Platform keys are sealed like the Casa's (`FILMES_DEBRID_CHAVE`), in a table of their own. No key, of a Casa or of the platform, leaves the server: `GET /api/tv/debrid` is retired.

## The risk the Owner accepted

Sharing one account among Casas goes against the terms of all four services, read on 2026-12-24. [Real-Debrid](https://real-debrid.com/terms), [AllDebrid](https://alldebrid.com/tos/) and [Premiumize](https://www.premiumize.me/legal) allow only the account's holder. [TorBox](https://torbox.app/terms) forbids sharing a key without written permission, though a [help article](https://support.torbox.app/en/articles/9836406-can-i-use-my-account-with-many-different-ip-s) allows friends and family. A ban takes the key from every authorized Casa at once. The Owner chose this knowing it. The code does not try to hide the sharing from the services. It does avoid adding an address of its own to a Real-Debrid key in use (see the video proxy below).

## Alternatives

- **One platform account per Casa, TorBox only.** A ban would reach one Casa, at about US$3 a month each. This was the agent's recommendation. The Owner preferred one shared key.
- **The TorBox partner programme.** It creates an account per user under an approved plan. It needs approval and an existing user base. It is the way out if the shared key is banned.
- **Only the Casa's own keys.** No terms problem, but every Casa would need someone to open a debrid account.
- **Exhaust one key's files before the next key.** Simpler, but a 720p file on the first key would beat a dubbed 1080p file cached on the second.

## Consequences

Real-Debrid has no usable cache check, so its platform key adds a torrent to learn whether it is cached and removes it when it is not. That spends requests from a limit every authorized Casa shares. There is no cap per Casa: Operações counts opens per Casa and day, with the Conferências do arquivo apart, and an admin withdraws the authorization by hand.

The server deletes only the entries it recorded as its own (`check-entries.ts`), so a torrent another play uses stays. Real-Debrid says whether a file is ready only after the file is selected, and selecting starts the fetch when it is not. The server deletes the entry as soon as Real-Debrid says it is downloading.

A play asks every key that works what it holds, and ranks the files once (`held-files.ts`, `debridWays`). Each file ranks by the key it would open through, because what a page can play depends on whether that service converts. A key whose account fails leaves the play, and the ranking runs again without it (`key-pool.ts`). A key slow to answer is waited for only a moment once another one holds the file that leads.

The answer to a play names the key that opened the file with an HMAC of the Casa, the service and the key. A later request about that file sends it back, and the server refuses it once the Casa may not use that key.

A Conferência do arquivo uses the same keys (`track-check.ts`). One list of files and one limit serve all of them, and each key looks at files on its own, so a check waits only for a play that uses the same account (`playTurn`). A play uses every key while it asks what they hold, and after that only the one it opens through. TorBox's cached torrent is ready as soon as it is added, so its state cannot say whether the check made the entry: the account's list and TorBox's answer to the add do.

A key whose account fails rests in the server's memory (`key-rests.ts`), and the other keys go first meanwhile. A restart only asks the service once more. An entry the account no longer has (`entry_gone`) ends the play like an outage, but it says nothing of the key, which keeps its turn. So does a key whose request fails with a code about something else than the account, such as a hoster that is down or too many downloads.

A `DebridClient` that tells its cache keeps the two ways of adding apart: `add` takes only what is cached, and `fetch` has the service download the rest. The client of a platform key is built without `fetch`, so no path through it can start a download. A limit on downloads (no free slot, the hourly or the monthly limit) is `account_full`: the key works for what is cached, so it does not rest and brings in no platform key. Another key of the Casa goes on with that play.

TorBox returns its link from a call that carries the key in the query. Only the server makes that call, and it hands out no link that contains the key or leads back to TorBox's API: such a link counts as an outage of the account (`torbox-client.ts`). The Owner let the client ship on that check, before the test with a real account (#3445) showed what the link looks like. If TorBox does put the key in it, nothing plays through TorBox: the video proxy (#3618) reads only the links this client hands out.

TorBox keeps torrents and Usenet in two sets of calls that follow the same rules, so one client serves both from a table of endpoints. Each set numbers its entries from its own sequence, so the id of a Usenet entry carries a `usenet-` prefix: without it, a torrent and an NZB with the same number would be one entry to `check-entries.ts`. An NZB is named by the MD5 of its link exactly as the addon wrote it, which is how TorBox names it. A plan without Usenet is remembered per key and kind (`leavesOut` in `key-rests.ts`), apart from the rests, because the key still plays torrents. `fetch` and the Conferência do arquivo go through the same table, so an NZB is fetched only where a torrent would be, and a check lists the account's Usenet only when it has an NZB to look at.

A page reads a debrid's file through the Finder's server when the file's host lets no page read it (`video-proxy.ts`, #3618): TorBox once the host refuses the page, Real-Debrid once its converter gave nothing. That makes the server one more address on the key, and Real-Debrid may block a key that plays from several at once. So a Real-Debrid file starts there only while no other network plays on the same key, a Casa's or the platform's, and it is checked again after two minutes with no read (`real-debrid-proxy.ts`). When Real-Debrid refuses the server's own address, only this path rests, for every key, and the keys play on from the devices. All of it is in memory: a restart forgets who plays.
