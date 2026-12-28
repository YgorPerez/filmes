// Over `cinema-listings.ts`: one mall's site takes the connection and never
// answers, so its read ends only at the server's limit of 5 s.
const site = globalThis as unknown as {
  offlineCinemaListing: (url: string) => Promise<Response>
}
const listing = site.offlineCinemaListing
site.offlineCinemaListing = async (url) => {
  if (new URL(url).hostname !== 'www.internacionalshopping.com')
    return listing(url)
  await new Promise((done) => setTimeout(done, 5000))
  throw new DOMException('The operation timed out', 'TimeoutError')
}
export {}
