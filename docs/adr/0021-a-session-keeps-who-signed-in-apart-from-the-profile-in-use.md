# A session keeps who signed in apart from the profile in use

A browser where a Conta signed in may open the profile of someone who shares a Casa with it (spec #3671). The site had one identity per request, which was at once whose pages these are and who may export, delete or connect. One of the two would have to lie.

## Decision

`auth.sqlite` keeps both, on the row of the session: the Conta that signed in, as always, and the profile in use, in nullable columns that a migration adds. A session without a profile is in its own Conta's, so the image from before runs on the same file. `Auth.profileSession` is the only reader and answers `none`, `choose` or `active`.

**Closed unless opened.** What already asked who is logged in (`currentOwner`, `identity`, `ownerMiddleware`) now fails with a 403 in a profile someone else opened. An ordinary route opts in, through `currentActor`, `actingIdentity` or `profileMiddleware`. A route that nobody thought about refuses. `frontend/src/platform/access-inventory.test.ts` lists every way into the site as `acting`, `signed`, `login` or `public`, and fails on one that is missing. `login` answers about who signed in whatever profile is open: the faces of the menu, which are the way out of a profile and so cannot refuse in one.

**A page says whose it is.** All tabs of a browser share the profile, so a tab may be behind. Each request of a page carries the Pessoa it was drawn for (`x-finder-profile`, `packages/finder/web-profile.ts`), and the site refuses one for another with a 409. A write that names nobody passes only in one's own profile: that is a page from before the header.

**A child's limit is on the answer.** `profileMiddleware` takes every title over her limit out of what a server function returns (`platform/child-profile.ts`), so a new page is within it without a rule of its own. A page of the Catálogo narrows its filters too, or its counts and pages would be wrong. A Session is narrowed in the engine, where its request is read.

**The engine is told too.** `RunOptions.borrowed` names the Pessoa instead of an `account`, and the engine refuses with `borrowed_profile` what takes a sign-in. It is a name and not a flag because a Pessoa without a Conta has no `account` to pass, and a run without one sees everything.

**Each opening is a snapshot.** The session keeps the revision of both memberships and the salt of the PIN. Someone who leaves the Casa and comes back, or sets the same PIN again, has another revision, so the profile stays closed. When the engine says the opening is over, the row is marked closed and the browser chooses. When the engine cannot answer, nothing opens and nothing is marked.

**The proof of the PIN is a second cookie**, HttpOnly and with no Max-Age, whose hash is on the row for six hours. The server's limit is there because a browser that restores its tabs also restores such cookies. A Casa's browser keeps its proofs in memory, so it has a cookie of the same kind that only names this opening of the browser (`openingCookie`). A request without it finds no PIN typed and nobody watching by one; the Casa itself stays.

**A Casa's browser answers with nobody signed in.** A browser that entered with the Casa's password (#3679) has no session in `auth.sqlite`. Its profile is kept with the Casa's session in memory (`platform/shared-browsers.ts`), as the same snapshot, and `Auth.profileSession` reads it when no login came: `active`, `borrowed`, and `signed` null. So everything above holds there without a second path, and whatever takes a sign-in refuses. The membership of who signed in has no counterpart, so the snapshot stands on the Casa's password instead: the engine checks it at every request. A personal login always wins, also one with the sign-up step pending, and it closes the pages and the proofs that were open there: whoever signs out finds the Casa asking who is watching. The Casa's own page (`/perfis`, `/api/casa/*`) still names whoever it shows and checks each PIN itself, so it runs outside the open profile (`asCasaBrowser`, `fromCasaBrowser`); nothing else may.

## On a device (#3680)

A phone or a TV has no session row. It has the token of its Casa and the proofs of the PINs typed on it, and each request names a profile: in `x-finder-profile` on `/api/pessoal/*`, which only the phone asks, and in the body on the pages of a profile in `/api/tv/*` (`TV_SOCIAL`). `deviceProfile` (`platform/device-profile.ts`) is the only answer to whether that token opens that profile, for both, and gives an engine that runs with `RunOptions.borrowed`. So a device is always "someone else", the TV too: `ownSignIn` refuses there, and an admin's profile sees what anyone's does. `/api/pessoal/*` without the header is as before: only her own `finder` token opens it, so an app from before keeps working.

- **An allowlist, checked before the token.** `OPEN_TO_CASA` and the reads, Sessão and Amigos actions in `finder-personal.ts` are what a borrowed profile may ask there. Everything else is a 403 `borrowed_profile`: the site link, the data export, the Casa's password, an approval. The app's own list (`PersonalRoutes.kt`) says the same, and the server does not trust it.
- **The same failure, the same answer.** A token the Casa does not know is a 401, and only that, because a device signs out on it. A profile that is locked, or not of the Casa, is a 403. An engine that cannot say is a 503, with its reason in the log.
- **A child's limit is on the answer here too** (`withinLimit`), whichever route gives it, Estatísticas included.
- **Editar perfil and Reprodução take no approval (#3671).** `/api/tv/meu-perfil` reads and changes them as the profile in use. The PIN is refused there by name. The PIN and her files stay behind the approval of her own Conta (`administrar`), which runs as her account and is no borrowed profile.
- **A 401 on `/api/pessoal/*` does not sign the device out by itself.** The app asks `/api/tv/perfis` first, because a site rolled back to before this knows no Casa's token on this route.
- **An edit's receipt is by account.** A borrowed run has no e-mail, so the receipt is kept under the Pessoa's own account. A Pessoa without a Conta has none: the version checks of the edit make a second delivery harmless.

## Consequences

- What would outlast an opened profile takes her own sign-in, or opening one profile would open others for good: creating a Casa, putting someone in one, and the birth year that keeps titles from a child's own profile. Putting someone who has a Conta in a Casa asks nobody. The Casa's file keeps who has not been told yet (`newcomers`), and she gets an Aviso that leads to her PIN.
- The Política de privacidade says who opens a profile, what stays closed and what a PIN does (version 9, #3681). A change to any of the three, or to how long an opened profile lasts, changes that text.
- "Só eu" and "privada" keep something off her Perfil and away from her followers, not from who opens her profile. So no text says "só você vê" of them.
- The previous image does not know the columns, and would read a browser in someone else's profile as the Conta that signed in, without its PIN. So while a session has a profile, `expires_at` is 0 and `login_expires_at` keeps the real one: after a rollback, that image sees a login that ended, and asks for Google. The same goes for a closed profile and for one's own opened with a PIN. Every query on when a login ends uses `LOGIN_ENDS`. During a deploy, a sign-in on the old image may sweep such a session, which signs that browser out.
- What a session asked and waits for Google (`asked_actions`) is dropped when the profile changes, and is finished only in the profile of who signed in.
- `/oauth/authorize` treats a browser in someone else's profile as one with no login, and sends it to Google. A code is never for the profile in use.
