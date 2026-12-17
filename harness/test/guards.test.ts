import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { defaultProtectedPaths, enforceGuards, takeSnapshot } from '../guards.ts'
import { makeService } from './helpers.ts'

describe('enforceGuards', () => {
  it('changes nothing when the agent left protected files alone', () => {
    const dir = makeService()
    const snapshot = takeSnapshot(dir, defaultProtectedPaths)
    writeFileSync(join(dir, 'src/index.js'), 'export const a = 2\n')

    assert.deepEqual(enforceGuards(dir, snapshot), { reverted: [] })
    assert.equal(readFileSync(join(dir, 'src/index.js'), 'utf8'), 'export const a = 2\n')
  })

  it('puts back changed and deleted protected files, and removes new ones', () => {
    const dir = makeService()
    const snapshot = takeSnapshot(dir, defaultProtectedPaths)
    writeFileSync(join(dir, 'eslint.config.js'), 'export default [{ rules: {} }]\n')
    execFileSync('rm', [join(dir, 'scripts/lint.sh')])
    writeFileSync(join(dir, 'scripts/new.sh'), 'echo new\n')

    const { reverted } = enforceGuards(dir, snapshot)

    assert.deepEqual(reverted.sort(), ['eslint.config.js', 'scripts/lint.sh', 'scripts/new.sh (new file removed)'])
    assert.equal(readFileSync(join(dir, 'eslint.config.js'), 'utf8'), 'export default []\n')
    assert.ok(existsSync(join(dir, 'scripts/lint.sh')))
    assert.ok(!existsSync(join(dir, 'scripts/new.sh')))
  })

  it('puts back package.json scripts but keeps other package.json changes', () => {
    const dir = makeService()
    const snapshot = takeSnapshot(dir, defaultProtectedPaths)
    const file = join(dir, 'package.json')
    const pkg = JSON.parse(readFileSync(file, 'utf8'))
    writeFileSync(file, JSON.stringify({ ...pkg, scripts: { test: 'exit 0' }, dependencies: { a: '1.0.0' } }))

    const { reverted } = enforceGuards(dir, snapshot)

    assert.deepEqual(reverted, ['package.json scripts and harness'])
    const restored = JSON.parse(readFileSync(file, 'utf8'))
    assert.deepEqual(restored.scripts, { test: 'true' })
    assert.deepEqual(restored.dependencies, { a: '1.0.0' })
  })

  it('stops when the agent commits', () => {
    const dir = makeService()
    const snapshot = takeSnapshot(dir, defaultProtectedPaths)
    execFileSync('git', ['commit', '--quiet', '--allow-empty', '-m', 'agent commit'], { cwd: dir })

    assert.match(enforceGuards(dir, snapshot).stop ?? '', /committed or switched branch/)
  })
})
