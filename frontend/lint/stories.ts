// Only stories in the design system exercise its primitives (ADR 0008).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { parseSync } from 'vite-plus'

const ROOT = resolve(import.meta.dirname, '..')

const PIECE = /\.tsx$/
const NOT_A_PIECE = /\.(stories|test)\.tsx$/

function files(folder: string): string[] {
  if (!existsSync(folder)) return []
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
}

const slashed = (path: string) => path.split(sep).join('/')

/** The path, relative to `frontend/`, with `/` and without `.tsx`, of each
 * value import of the file that points inside `src/`: the relative one and
 * the `#/` alias. */
function imported(root: string, file: string): string[] {
  const { program } = parseSync(file, readFileSync(file, 'utf8'))
  return program.body.flatMap((node) => {
    if (node.type !== 'ImportDeclaration' || node.importKind === 'type')
      return []
    const from = String(node.source.value)
    const target = from.startsWith('#/')
      ? join(root, 'src', from.slice(2))
      : from.startsWith('.')
        ? join(dirname(file), from)
        : null
    return target ? [slashed(relative(root, target)).replace(/\.tsx$/, '')] : []
  })
}

/** Each `src/ui/ds/` piece no story imports, relative to `frontend/`. */
export function piecesWithoutStory(root = ROOT): string[] {
  const entries = files(join(root, 'src', 'ui', 'ds'))
  const pieces = entries
    .filter((path) => PIECE.test(path) && !NOT_A_PIECE.test(path))
    .map((path) => slashed(relative(root, path)))
  const seen = new Set(
    entries
      .filter((path) => path.endsWith('.stories.tsx'))
      .flatMap((path) => imported(root, path)),
  )
  return pieces.filter((piece) => !seen.has(piece.replace(/\.tsx$/, ''))).sort()
}

if (import.meta.main) {
  const missing = piecesWithoutStory()
  for (const piece of missing)
    console.error(
      `[stories] ${piece}: no story imports this piece. Write a \`<name>.stories.tsx\` next to it that shows it, or put it in an existing story.`,
    )
  if (missing.length > 0) process.exit(1)
}
