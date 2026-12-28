/** Answer a worker's request for its app server. */
export async function serverRequest(
  target: string,
  files: readonly string[],
  workers: number,
  give: (file: string, place: number) => Promise<string>,
) {
  const query = URL.parse(target, 'http://localhost')?.searchParams
  const file = query?.get('file')
  const slot = query?.get('place')
  const place = Number(slot)
  // A rejected start would stay in the pool until eviction or teardown.
  if (!file || !files.includes(file))
    return { status: 400, body: 'Missing or unknown e2e file' }
  if (!slot || !/^\d+$/u.test(slot) || place >= workers)
    return { status: 400, body: 'Invalid e2e worker' }
  return { status: 200, body: await give(file, place) }
}
