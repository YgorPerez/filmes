# Link previews are cards we draw, from what a visitor sees

A Finder link pasted into WhatsApp, Telegram, iMessage or Slack showed only the page title and the domain. Map #1993 gives every shared page a preview: a title, a description and a 1200×630 picture, the "card".

## Decision

- **The tags come from the server's `head()`, as a visitor.** A link-preview bot runs no JavaScript and is never logged in. So the tags are in the HTML the server renders, written by each route's `head()` with data its loader already read, and that data is what a visitor with no Conta sees. The root writes the site's defaults and the default card; a page with its own card writes over them through one helper (`linkPreview` in `frontend/src/ui/link-preview.ts`).
- **We draw the cards.** A card is a React component in `frontend/src/ui/ds/` that renders an SVG in the dark "Sala de cinema" tokens, with a story. Its route under `/cartao/` turns it into a JPEG at about q84 on our server (`frontend/src/platform/card-image.ts`): resvg and mozjpeg, both in WebAssembly, with the site's TTF fonts, and posters fetched only from `image.tmdb.org`. The Retrospectiva's PNG uses the same renderer.
- **A card's address is versioned by what it shows.** The page puts `?v=<hash of the card's data>` on `og:image`. The route draws the current data either way; when `v` matches, the response is cached for a day and the drawing stays in memory, and otherwise it is cached for a minute and not kept. A drawing that missed a poster is never kept, so the next request tries again. Two requests for the same drawing share it.
- **A card never shows a Pessoa's private data.** It shows the Catálogo, or what Visibilidade (`canSee`) lets a visitor see: never a Nota prevista, a reason to like a film, a Resenha, Votos or anything from a closed Perfil, even when the Pessoa sharing the link is logged in. What a visitor cannot see gets the default card.

## Why

Previews are read by bots, so client-side tags would never be seen, and a logged-in preview would leak a Pessoa's taste into a group chat. Drawing our own cards keeps them in the app's design, with real posters and Brazilian titles, and without a third-party image service. WebAssembly keeps the Docker image free of native binaries (Sharp, libvips) for one vCPU VPS. Versioning by content lets WhatsApp and the browsers cache a card for a day without serving a stale one after the data changes: a changed card has a new address.

## Consequences

- A new card is a component in `ui/ds/` with a story, a route in `routes/cartao/` that reads like its page as a visitor and calls `cardResponse`, and a `linkPreview` call in the page's `head()` whose `card.shows` is the same data the route draws. A new drawing of the same data bumps a `revision` in that data, or the old drawing stays cached for a day.
- Text in a card is fitted by an estimate of Archivo's letters (`ui/ds/card-text.ts`), never measured: a very wide title may end a little short of the edge.
- The pages stay `noindex`; previews do not change indexing.
