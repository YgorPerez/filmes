import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { NARUTO, type useAnime } from '../anime-shows.ts'

const ANIME_SIMKL = 900

/** Naruto, whose entry has four episodes as here, or two that are two each. */
export const mappedScene = async (
  scene: ReturnType<typeof useAnime>,
  ranged: boolean,
) => {
  scene.add(NARUTO, [4])
  const file = join(scene.recordings, 'anime/mappings.json')
  const map = JSON.parse(readFileSync(file, 'utf8')) as Record<
    string,
    Record<string, Record<string, string>>
  >
  const ranges: Record<string, string> = ranged
    ? { '1-2': '1-4|-2' }
    : { '1-4': '1-4' }
  for (const key of ['anidb:239:R', 'anilist:20', 'mal:20']) {
    const entry = map[key]
    if (!entry) continue
    for (const to of Object.keys(entry)) {
      if (to.includes('show')) delete entry[to]
      else entry[to] = ranged ? { '1-2': '1-2' } : { '1-4': '1-4' }
    }
    entry[`imdb_show:${NARUTO}:s1`] = ranges
  }
  writeFileSync(file, JSON.stringify(map))
  await scene.update()
  const [entry] = await scene.entries(NARUTO)
  const simkl = entry!.sites.find(({ site }) => site === 'simkl')
  return { scene, simkl: Number(simkl?.id ?? ANIME_SIMKL) }
}
