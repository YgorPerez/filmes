// The experiment requires isolation even for the single-thread build.
// Outside the lab the existing HTML player remains the sole owner.
export async function runPilot(
  support: { isolated: boolean; wasm: boolean },
  attempt: (mode: 'html' | 'wasm') => Promise<boolean | 'cancelled'>,
) {
  if (support.isolated && support.wasm) {
    const result = await attempt('wasm')
    if (result !== false) return result
  }
  return attempt('html')
}
