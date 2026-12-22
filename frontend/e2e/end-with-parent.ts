// Loaded first (`--import`) by what the e2e starts: the process ends when
// the one that started it does, however that one ended (#2886). It holds the
// other end of this standard input, and the system closes it even on a
// SIGKILL, on Linux and on Windows.
import { isMainThread } from 'node:worker_threads'

// A worker thread runs the preloads again, with an input of its own.
if (isMainThread) {
  const end = () => process.exit(1)
  process.stdin.on('end', end).on('close', end).on('error', end).resume()
  // The input alone never keeps the process up.
  ;(process.stdin as typeof process.stdin & { unref?(): void }).unref?.()
}
