// What ART saw run on the TV (#4703), from `cmd package dump-profiles` of
// Android 9 to the rules of a Baseline Profile
// (https://developer.android.com/topic/performance/baselineprofiles/manually-create-measure).
// `tv-latency-run.ts profile` captures it.

const PRIMITIVES: Record<string, string> = {
  void: 'V',
  boolean: 'Z',
  byte: 'B',
  short: 'S',
  char: 'C',
  int: 'I',
  long: 'J',
  float: 'F',
  double: 'D',
}

const SECTIONS: Record<string, string> = {
  'hot methods': 'H',
  'startup methods': 'S',
  'post startup methods': 'P',
  classes: 'class',
}

/** `java.lang.String[]` as `[Ljava/lang/String;`. */
function descriptor(type: string) {
  const [name = ''] = type.split('[]')
  const arrays = '['.repeat((type.length - name.length) / 2)
  return arrays + (PRIMITIVES[name] ?? `L${name.replaceAll('.', '/')};`)
}

/** One rule for each method, with all its flags, and for each class. */
export function profileRules(dump: string) {
  const methods = new Map<string, string>()
  const classes = new Set<string>()
  let section: string | undefined
  // What was compiled before is not what ran now.
  const [ran = ''] = dump.split('=== reference profile')
  for (const raw of ran.split('\n')) {
    const line = raw.trim().replace(/,$/, '')
    if (!line || /^(===|ProfileInfo|base\.apk)/.test(line)) continue
    const named = SECTIONS[line.replace(/:$/, '')]
    if (named) {
      section = named
      continue
    }
    if (section === 'class') {
      classes.add(descriptor(line))
      continue
    }
    // A hot method ends with the types its calls met, in brackets.
    const method = /^(\S+) ([^\s(]+)\.([^.(\s]+)\(([^)]*)\)/.exec(line)
    if (!section || !method) throw new Error(`Not a profile's line: ${line}`)
    const [, result = '', owner = '', name = '', taken = ''] = method
    const given = taken.split(', ').filter(Boolean).map(descriptor).join('')
    const rule = `${descriptor(owner)}->${name}(${given})${descriptor(result)}`
    const flags = methods.get(rule) ?? ''
    if (!flags.includes(section)) methods.set(rule, flags + section)
  }
  return [
    ...[...methods].map(([rule, flags]) => flags + rule).sort(),
    ...[...classes].sort(),
  ]
}
