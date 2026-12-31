// The server asks TMDB's image host for the posters of a card (`card-image.ts`):
// here that host has none, as it has none of the fixture's made-up names, so no
// card waits for the network (#6042). The browsers' own are in `image-host.ts`.
const network = globalThis.fetch

globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input)
  return url.startsWith('https://image.tmdb.org/')
    ? new Response(null, { status: 404 })
    : network(input, init)
}
