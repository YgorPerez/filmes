import { describe, expect, test } from 'vite-plus/test'
import {
  isMapping,
  parseYaml,
  pyDate,
  pyIterate,
  pyReprValue,
  pyStrValue,
  pyTruthy,
  stringifyYaml,
  yamlToJson,
  YamlError,
  type YamlValue,
} from '../../src/data/yaml.ts'
import { pyFloat, pyInt } from '../../src/index.ts'
describe('YAML as PyYAML reads it', () => {
  test.each([
    ['a: [unclosed\n', /sufficiently indented/],
    ['a: !!binary aGk=\n', /Unresolved tag/],
    ['a: <<\n', /no constructor|could not determine a constructor/],
    ['{<<: 1}\n', /mappings for merging/],
    ['? [a]\n: 1\n', /unhashable key/],
    ['a: 0b_\n', /invalid literal for int\(\) with base 2/],
    ['a: =\n', /tag:yaml.org,2002:value/],
    ['a: "\x7f"\n', /unacceptable character #x007f/],
  ])('refuses what PyYAML refuses: %j', (text, message) => {
    expect(() => parseYaml(text)).toThrow(message)
  })

  test('timestamps become the str() of the date or datetime', () => {
    const at = (text: string) => {
      const value = parseYaml(`v: ${text}\n`)
      return isMapping(value) ? value.get('v') : undefined
    }
    expect(at('2026-11-20')).toBe('2026-11-20')
    expect(at('2026-1-5 1:02:03')).toBe('2026-01-05 01:02:03')
    expect(at('2026-11-20T10:00:00.5Z')).toBe(
      '2026-11-20 10:00:00.500000+00:00',
    )
    expect(at('2026-11-20 10:00:00 -3:30')).toBe('2026-11-20 10:00:00-03:30')
    expect(at('2026-11-20 10:00:00 -0')).toBe('2026-11-20 10:00:00+00:00')
    for (const bad of [
      '2026-02-30',
      '0000-01-01',
      '2026-13-01',
      '2026-11-20 24:00:00',
      '2026-11-20 10:60:00',
      '2026-11-20 10:00:60',
      '2026-11-20 10:00:00+24',
    ])
      expect(() => at(bad)).toThrow(YamlError)
  })
})

describe("Python's view of a value", () => {
  test('truthiness, str(), repr() and iteration', () => {
    const map = new Map<string, YamlValue>([['a', [pyInt(1), null, true]]])
    expect(
      (
        [
          '',
          'x',
          null,
          true,
          false,
          pyInt(0),
          pyInt(2n),
          pyFloat(0),
          pyFloat(0.5),
          [],
          [null],
          new Map(),
          map,
        ] satisfies YamlValue[]
      ).map((value) => pyTruthy(value)),
    ).toEqual([
      false,
      true,
      false,
      true,
      false,
      false,
      true,
      false,
      true,
      false,
      true,
      false,
      true,
    ])
    expect(pyTruthy(undefined)).toBe(false)
    expect(pyReprValue(map)).toBe("{'a': [1, None, True]}")
    expect(pyStrValue(map)).toBe("{'a': [1, None, True]}")
    expect(pyStrValue(pyFloat(4))).toBe('4.0')
    expect(pyIterate('Ana')).toEqual(['A', 'n', 'a'])
    expect(pyIterate(map)).toEqual(['a'])
    expect(pyIterate([true])).toEqual([true])
    expect(() => pyIterate(pyInt(1))).toThrow("'int' object is not iterable")
    expect(() => pyIterate(null)).toThrow("'NoneType'")
    expect(() => pyIterate(false)).toThrow("'bool'")
    expect(() => pyIterate(pyFloat(1))).toThrow("'float'")
  })
})

describe('a date the engine writes', () => {
  test('goes plain, as PyYAML writes a date, and reads back as its text', () => {
    const text = stringifyYaml(
      new Map<string, YamlValue>([
        ['date', pyDate('2026-11-20')],
        ['text', '2026-11-20'],
      ]),
    )

    expect(text).toBe("{date: 2026-11-20, text: '2026-11-20'}\n")
    expect(parseYaml(text)).toEqual(
      new Map([
        ['date', '2026-11-20'],
        ['text', '2026-11-20'],
      ]),
    )
  })

  test('is a date to Python', () => {
    const date = pyDate('2026-01-05')

    expect(pyTruthy(date)).toBe(true)
    expect(pyStrValue(date)).toBe('2026-01-05')
    expect(pyReprValue(date)).toBe('datetime.date(2026, 1, 5)')
    expect(yamlToJson(new Map([['d', date]]))).toEqual({ d: '2026-01-05' })
    expect(() => pyIterate(date)).toThrow(
      "TypeError: 'datetime.date' object is not iterable",
    )
  })
})
