// The last step of `pnpm build`: a Brotli copy (`<file>.br`) of each script
// and style sheet of the site, which Nginx gives to who takes it
// (`../nginx/filmes.conf`, #4913). They are some 17% smaller than the gzip
// Nginx makes as it answers, and cost the VPS nothing: too slow to make for
// each answer, they are made once, here.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.
import { readdirSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { brotliCompress, constants } from 'node:zlib'

const compress = promisify(brotliCompress)

/** Under this a file fits in the first packets either way. */
const SMALLEST = 1024

/** Writes the copies in `folder`: how many, and the bytes before and after. */
export async function brotliAssets(folder: string) {
  const names = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(?:js|css)$/.test(entry.name))
    .map(({ name }) => join(folder, name))
  const sum = { files: 0, from: 0, to: 0 }
  // Node compresses a few at a time, in its own threads.
  await Promise.all(
    names.map(async (path) => {
      const source = await readFile(path)
      if (source.length < SMALLEST) return
      const copy = await compress(source, {
        params: {
          [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
          [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
          [constants.BROTLI_PARAM_SIZE_HINT]: source.length,
        },
      })
      await writeFile(`${path}.br`, copy)
      sum.files++
      sum.from += source.length
      sum.to += copy.length
    }),
  )
  return sum
}

if (import.meta.main) {
  const { files, from, to } = await brotliAssets(
    join(import.meta.dirname, '../.output/public/assets'),
  )
  console.log(`Brotli: ${files} files, ${from} to ${to} bytes.`)
}
