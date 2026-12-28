// Over `cinema-listings.ts`: Guarulhos takes 6 s to answer its first page.
const site = globalThis as unknown as {
  offlineCinemaListing: (url: string) => Promise<Response>
}
const listing = site.offlineCinemaListing
site.offlineCinemaListing = async (input) => {
  const { hostname, search } = new URL(input)
  if (hostname === 'www.internacionalshopping.com' && !search)
    await new Promise((done) => setTimeout(done, 6000))
  return listing(input)
}
export {}
