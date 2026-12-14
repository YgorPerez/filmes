#!/usr/bin/env node
// Diff-based code-health gate (map #1725, ticket #1755), adapted from
// `b2c-next`: runs `fallow health`, `fallow dead-code`, and (for `frontend`)
// `react-doctor --json` on both the merge base and HEAD, failing only when
// HEAD is worse. A deliberate regression passes with a person's
// `code-health-reviewed` label; no agent adds it.
//
//   node scripts/check-code-health.ts [base] [--report <file>]
//
// `base` defaults to `origin/master`. PR labels come from the `LABELS` env var
// (a JSON array of label names). Plain `node` runs this file (erasable TS).

import { spawnSync } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import {
  type CodeHealth,
  codeHealthReport,
  codeHealthTargets,
  type DoctorJson,
  type HealthJson,
  readCodeHealth,
  regressions,
} from './code-health.ts'

const ROOT = resolve(import.meta.dirname, '..')
const WORKSPACE_NODE_MODULES = [
  'node_modules',
  'frontend/node_modules',
  'packages/engine/node_modules',
  'packages/mcp-server/node_modules',
]

function git(...args: string[]): string {
  const result = spawnSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  if (result.status !== 0)
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`)
  return result.stdout.trim()
}

function jsonOf(pkgDir: string, tool: string, toolArgs: string[]) {
  const bin = join(pkgDir, 'node_modules/.bin', tool)
  const result = spawnSync(bin, toolArgs, {
    cwd: pkgDir,
    encoding: 'utf8',
    maxBuffer: 128 * 1024 * 1024,
  })
  if (!result.stdout.trim())
    throw new Error(
      `${tool} ${toolArgs.join(' ')} in ${pkgDir} printed nothing (${result.status}): ${result.stderr}`,
    )
  return JSON.parse(result.stdout) as never
}

function measurePackage(
  tree: string,
  pkg: 'frontend' | 'packages/engine',
): CodeHealth {
  const pkgDir = join(tree, pkg)
  let doctor: DoctorJson | undefined
  if (pkg === 'frontend') {
    const outDir = mkdtempSync(join(tmpdir(), 'code-health-doctor-'))
    const doctorReport = join(outDir, 'doctor.json')
    try {
      spawnSync(
        join(pkgDir, 'node_modules/.bin/react-doctor'),
        [
          '--json',
          '--json-out',
          doctorReport,
          '--no-score',
          '--no-supply-chain',
          '-y',
          '.',
        ],
        { cwd: pkgDir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
      )
      if (!existsSync(doctorReport))
        throw new Error(`react-doctor did not write ${doctorReport}`)
      doctor = JSON.parse(readFileSync(doctorReport, 'utf8')) as DoctorJson
    } finally {
      rmSync(outDir, { recursive: true, force: true })
    }
  }
  return readCodeHealth({
    health: jsonOf(pkgDir, 'fallow', [
      'health',
      '--format',
      'json',
    ]) as HealthJson,
    deadCode: jsonOf(pkgDir, 'fallow', [
      'dead-code',
      '--format',
      'json',
    ]) as Record<string, unknown>,
    doctor,
  })
}

type Side = 'base' | 'head'

function treeArchive(side: Side, mergeBase: string) {
  if (side === 'base')
    return spawnSync('git', ['archive', '--format=tar', mergeBase], {
      cwd: ROOT,
      maxBuffer: 2 * 1024 * 1024 * 1024,
    })
  const present = git('ls-files', '--cached', '--others', '--exclude-standard')
    .split('\n')
    .filter((file) => file !== '' && existsSync(join(ROOT, file)))
  return spawnSync('tar', ['-c', '-f', '-', '-T', '-'], {
    cwd: ROOT,
    input: present.join('\n'),
    maxBuffer: 2 * 1024 * 1024 * 1024,
  })
}

function measureSide(
  side: Side,
  mergeBase: string,
  targets: { frontend: boolean; engine: boolean },
): { frontend?: CodeHealth; engine?: CodeHealth } {
  const tree = mkdtempSync(join(tmpdir(), `code-health-${side}-`))
  try {
    const archive = treeArchive(side, mergeBase)
    const extract = spawnSync('tar', ['-x', '-C', tree], {
      input: archive.stdout,
    })
    if (archive.status !== 0 || extract.status !== 0)
      throw new Error(
        `could not copy the ${side} tree: ${archive.stderr.toString('utf8')}`,
      )
    for (const nm of WORKSPACE_NODE_MODULES) {
      const src = join(ROOT, nm)
      const dst = join(tree, nm)
      if (existsSync(src) && !existsSync(dst)) symlinkSync(src, dst)
    }
    return {
      frontend: targets.frontend ? measurePackage(tree, 'frontend') : undefined,
      engine: targets.engine
        ? measurePackage(tree, 'packages/engine')
        : undefined,
    }
  } finally {
    rmSync(tree, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: { report: { type: 'string' } },
  })
  const reportFile = options.report
  const baseBranch = positionals[0] ?? 'origin/master'

  const publish = (report: string) => {
    console.log(report)
    if (reportFile) writeFileSync(reportFile, `${report}\n`)
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`)
  }

  const mergeBase = git('merge-base', baseBranch, 'HEAD')
  const files = [
    ...git('diff', '--name-only', '--no-renames', mergeBase).split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ].filter(Boolean)

  const targets = codeHealthTargets(files)
  if (targets.skip !== undefined) {
    publish(`### Code health\n\nNot measured: ${targets.skip}.`)
    process.exit(0)
  }

  const head = measureSide('head', mergeBase, targets)
  const base = measureSide('base', mergeBase, targets)

  const found: string[] = []
  if (base.frontend && head.frontend)
    for (const msg of regressions(base.frontend, head.frontend))
      found.push(`[frontend] ${msg}`)
  if (base.engine && head.engine)
    for (const msg of regressions(base.engine, head.engine))
      found.push(`[packages/engine] ${msg}`)

  const parsedLabels: unknown = JSON.parse(process.env.LABELS ?? '[]')
  const labels = Array.isArray(parsedLabels)
    ? parsedLabels.filter((label): label is string => typeof label === 'string')
    : []

  const { passed, report } = codeHealthReport({ found, labels })
  publish(
    `${report}\n\nMeasured against ${mergeBase.slice(0, 8)}, the merge base with ${baseBranch}.`,
  )
  process.exit(passed ? 0 : 1)
}
