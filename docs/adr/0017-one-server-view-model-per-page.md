# One server view model per page, read by the web and the app

The site, the Android phone and the Android TV each draw their own screens: the web in React with Tailwind, the phone and the TV in React Native, the TV laid out for the D-pad. Before map #2146 each host also got its own data. The web routes read the engine through `frontend/src/platform/`, and the app API in `households.ts` sent a stripped copy (a card was only id, title, year, poster, synopsis and kind). A field added to a web page never reached the phone or the TV, and the app looked poorer than the site.

## Decision

- **The server builds what a page shows once.** Each page, and each piece several pages share, has one view model: a plain JSON type in `packages/finder` (the contract every host imports) and one builder on the server in `frontend/src/platform/` that fills it from the engine for the Pessoa who looks. Amended 2026-12-26 (#3671): who looks is the profile in use, whoever opened it (ADR 0021). The builder makes no poorer page for a member of the Casa: her private entries are there, on the phone, the TV and the web. What differs is outside the page's own data: her e-mail, what takes her own sign-in, and the titles over a child's limit, which are taken out of the finished answer.
- **The web route and the app API read the same builder.** The route's loader or server function calls it, and the app's endpoint returns what it built without picking fields. A host may lay its own facts beside the view model (where she stopped, a still for the hero), but never drops or renames one of its fields.
- **Each host draws it its own way.** What a field says in words lives next to the contract in `packages/finder` (a stamp, a facts line), so the web, the phone and the TV say it the same; how it looks stays in each host.
- **The card comes first.** `TitleCard` (`packages/finder/title-card.ts`) is the poster of a title: id, kind, title, year, poster, IMDb rating, her Já vi, her Nota prevista and how much she played. `titleCards` (`frontend/src/platform/title-cards.ts`) builds it from the engine's `filmTileMeta`, `personSeenOf` and her playback positions. Explorar on the web, the Prateleiras of the web home, a visitor's Hoje, and the app's Explorar, search and shelves all read it.

## Why

Parity has to come from where the data is made, not from each host remembering to copy a field. One builder means one place to add a fact and one test of it at the server's seam; the contract in `packages/finder` makes TypeScript report every host that has not drawn the new field yet. Keeping the drawing per host keeps the TV's D-pad layout and the phone's native feel, which a shared web view would lose.

## Consequences

- A page ticket (the title page, Explorar, Você, Amigos, Listas, Sessões) adds its type to `packages/finder`, its builder to `frontend/src/platform/`, has the web route and the app endpoint return it, and moves the hosts onto it. It does not add an app-only endpoint that shapes the data again.
- A field a visitor must not see (her Nota prevista, her Já vi) is left out by the builder when no Pessoa looks, so every host gets the same answer for the same reader.
- The view model is JSON the app can keep offline as it came, since it is the same for every host.
