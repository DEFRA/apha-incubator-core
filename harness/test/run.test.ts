// Runs the whole harness with the echo agent, which prints each prompt and changes nothing.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { makeService, servicePackage } from './helpers.ts'

const RUN = join(import.meta.dirname, '../run.ts')

function harness(service: string, ...args: string[]) {
  writeFileSync(join(service, '.prompt.md'), 'Add a risk history page')
  return spawnSync(
    process.execPath,
    [RUN, '--service', service, '--prompt', join(service, '.prompt.md'), '--agent', 'echo', ...args],
    { encoding: 'utf8' }
  )
}

function runFolder(service: string): string {
  const runs = join(service, '.agent-runs')
  return join(runs, readdirSync(runs)[0])
}

describe('harness run', () => {
  it('builds, checks, gets role reports, builds again and checks again', () => {
    const service = makeService({
      'package.json': servicePackage({ checks: [{ name: 'ok', command: 'echo fine' }] })
    })

    const result = harness(service, '--roles', 'review,qa')

    assert.equal(result.status, 0, result.stderr)
    const dir = runFolder(service)
    assert.deepEqual(
      readdirSync(dir).filter((name) => name.endsWith('.prompt.md')).sort(),
      ['01-build.prompt.md', '03-review.prompt.md', '04-qa.prompt.md', '05-build.prompt.md']
    )
    const feedback = readFileSync(join(dir, '05-build.prompt.md'), 'utf8')
    assert.match(feedback, /### review\n\n# Role: code reviewer/)
    assert.match(readFileSync(join(dir, 'summary.md'), 'utf8'), /Result: all checks pass/)
  })

  it('sends failing check output back until attempts run out', () => {
    const service = makeService({
      'package.json': servicePackage({ checks: [{ name: 'lint', command: 'echo "src/a.js: no-unused-vars"; exit 1' }] })
    })

    const result = harness(service, '--roles', '', '--fix-attempts', '1')

    assert.equal(result.status, 1)
    const dir = runFolder(service)
    assert.match(readFileSync(join(dir, '03-fix.prompt.md'), 'utf8'), /### lint[\s\S]*no-unused-vars/)
    assert.match(readFileSync(join(dir, 'summary.md'), 'utf8'), /Result: checks failing/)
  })

  it('refuses to start on a service with uncommitted changes', () => {
    const service = makeService()
    writeFileSync(join(service, 'src/index.js'), 'changed')

    const result = harness(service)

    assert.equal(result.status, 1)
    assert.match(result.stderr, /has uncommitted changes/)
  })
})
