// What a script uses that a Chromium does not have yet, by MDN's data on
// browsers: the globals, their members and constructors, any method called
// that came later, and the options given to one that was there without them.
import data from '@mdn/browser-compat-data/forLegacyNode'
import { type AnyNode, type Expression, parse, type Program } from 'acorn'

/** A feature of `@mdn/browser-compat-data`, and the ones under it. */
type Feature = { [name: string]: Feature }
type Compat = { support: { chrome?: Support | Support[] } }
type Support = { version_added: string | false; flags?: unknown }

const { api, javascript } = data as unknown as {
  api: Feature
  javascript: { builtins: Feature }
}
const { builtins } = javascript

/** The rest of the data, `__compat` aside, is by name. */
const under = (feature: Feature | undefined) =>
  Object.entries(feature ?? {}).filter(([name]) => name !== '__compat')

/** Undefined when the data has no such name, or does not say. */
function isIn(feature: Feature | undefined, version: number) {
  const compat: unknown = feature?.['__compat']
  const chrome = (compat as Compat | undefined)?.support.chrome
  if (!chrome) return undefined
  const [now] = [chrome].flat()
  const added = parseInt(String(now!.version_added).replace('≤', ''), 10)
  return !now!.flags && added <= version
}

const OPTION = /^(?:\w*options|init|descriptor)_(\w+)_parameter$/
/** The options of a function, by name. */
const optionsOf = (feature: Feature | undefined): [string, Feature][] =>
  under(feature).flatMap(([name, inner]): [string, Feature][] => {
    const option = OPTION.exec(name)?.[1]
    return option ? [[option, inner]] : optionsOf(inner)
  })

/** Every node of the script. */
function* nodesOf(node: object): Generator<AnyNode> {
  if ('type' in node) yield node as AnyNode
  for (const inner of Object.values(node) as unknown[])
    if (inner && typeof inner === 'object') yield* nodesOf(inner)
}

/** The name in `x.name` and `x['name']`. */
function memberName(node: Expression | AnyNode) {
  if (node.type !== 'MemberExpression') return undefined
  const { computed, property } = node
  if (!computed && property.type === 'Identifier') return property.name
  return property.type === 'Literal' ? String(property.value) : undefined
}
/** `Intl.ListFormat` of the expression that names it, from a global. */
function pathOf(node: AnyNode): string[] | undefined {
  if (node.type === 'Identifier')
    return ['window', 'self', 'globalThis'].includes(node.name)
      ? []
      : [node.name]
  const name = memberName(node)
  const before =
    node.type === 'MemberExpression' ? pathOf(node.object) : undefined
  return name !== undefined && before ? [...before, name] : undefined
}
const named = (path: readonly string[]) => {
  const [first, ...rest] = path
  if (first === undefined) return undefined
  const find = (from: Feature | undefined) =>
    rest.reduce<Feature | undefined>(
      (at, name) => at?.[`${name}_static`] ?? at?.[name],
      from,
    )
  const own = (tree: Feature) =>
    Object.hasOwn(tree, first) ? tree[first] : undefined
  return find(own(builtins)) ?? find(own(api))
}

/** Every method there is by a name, of whatever has it. */
function methods() {
  const found = new Map<string, Feature[]>()
  const intl = under(builtins.Intl)
  for (const [, owner] of [...under(builtins), ...under(api), ...intl])
    for (const [name, feature] of under(owner)) {
      const plain = name.replace(/_static$/, '')
      found.set(plain, [...(found.get(plain) ?? []), feature])
    }
  return found
}

/** What of `code` came after Chromium `version`, sorted. A method is by its
 * name alone, so one of the script's own that is called as a later one of the
 * browser's is named too. */
export function newerThan(version: number, code: string): string[] {
  const program: Program = parse(code, {
    ecmaVersion: 'latest',
    sourceType: 'module',
  })
  const known = methods()
  const later = (feature: Feature | undefined) =>
    isIn(feature, version) === false
  const found = new Set<string>()

  /** What `callee` is by the data: one feature, or every method so called. */
  function datesOf(callee: AnyNode) {
    const path = pathOf(callee)
    const exact = path && named(path)
    if (exact) return { dated: [exact], label: path.join('.') }
    const method = memberName(callee) ?? ''
    return { dated: known.get(method) ?? [], label: `.${method}` }
  }
  function called(callee: AnyNode, options: Expression[]) {
    const { dated, label } = datesOf(callee)
    const dates = dated.map((each) => isIn(each, version))
    if (dates.includes(false) && !dates.includes(true))
      found.add(label.startsWith('.') ? `${label}()` : label)
    const taken = dated.flatMap(optionsOf)
    for (const name of options.flatMap(keysOf)) {
      const about = taken.filter(([option]) => option === name)
      if (about.length > 0 && about.every(([, option]) => later(option)))
        found.add(`${label}({ ${name} })`)
    }
  }
  const keysOf = (node: Expression) =>
    node.type !== 'ObjectExpression'
      ? []
      : node.properties.flatMap((each) =>
          each.type === 'Property' && each.key.type === 'Identifier'
            ? [each.key.name]
            : [],
        )

  for (const node of nodesOf(program)) {
    const path = pathOf(node)
    if (path?.length && later(named(path))) found.add(path.join('.'))
    if (node.type === 'CallExpression' || node.type === 'NewExpression')
      called(
        node.callee,
        node.arguments.filter((each) => each.type !== 'SpreadElement'),
      )
  }
  return [...found].toSorted()
}
