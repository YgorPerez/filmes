/** The box with the Programa's name in it, or out of it. */
export function withPreset(text: string, preset: string, on: boolean) {
  const without = text
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '' && part !== preset)
  return (on ? [...without, preset] : without).join(', ')
}
