// The photo of an article of the Guardian (#4537), in the app. Android writes every picture an `Image` asks the network
// for on the phone's disk and keeps it for as long as it likes, and the Guardian's terms let nobody keep one for a day.
// So the app reads it by itself and draws it from memory. What `fetch` reads goes to a disk cache too, unless the request
// says `no-store`: as a header, since React Native turns `cache: 'no-store'` into a number added to the address.

/** The picture at `address`, as a `data:` address. */
export async function readNewsPhoto(
  address: string,
  signal: AbortSignal,
): Promise<string> {
  const answer = await fetch(address, {
    credentials: 'omit',
    headers: { 'Cache-Control': 'no-store' },
    signal,
  })
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`)
  const picture = await answer.blob()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(new Error('unreadable'))
    reader.readAsDataURL(picture)
  })
}
