/** Whether `base` is an http(s) address ending in `/`, as an addon's
 * address from the environment must be. */
export function addonAddress(base: string | undefined): base is string {
  return Boolean(base && /^https?:\/\/[^/?#]+\/(?:[^?#]*\/)?$/.test(base))
}
