import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { brief } from '../context.ts'

describe('brief', () => {
  it('includes the prompt and every text file in an attached folder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'harness-context-'))
    writeFileSync(join(dir, 'prompt.md'), 'Add a page\n')
    mkdirSync(join(dir, 'adr/node_modules'), { recursive: true })
    writeFileSync(join(dir, 'adr/one.md'), 'Decision one')
    writeFileSync(join(dir, 'adr/node_modules/skip.md'), 'Not this')
    writeFileSync(join(dir, 'adr/image.png'), Buffer.from([0x89, 0x00, 0x01]))

    const text = brief(join(dir, 'prompt.md'), [join(dir, 'adr')])

    assert.match(text, /## Feature\n\nAdd a page/)
    assert.match(text, /Decision one/)
    assert.doesNotMatch(text, /Not this/)
    assert.match(text, /image\.png\n\n\(Skipped: binary/)
  })

  it('has no context section when nothing is attached', () => {
    const dir = mkdtempSync(join(tmpdir(), 'harness-context-'))
    writeFileSync(join(dir, 'prompt.md'), 'Add a page')

    assert.equal(brief(join(dir, 'prompt.md'), []), '## Feature\n\nAdd a page')
  })
})
