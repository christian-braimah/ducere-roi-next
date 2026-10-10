import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  checkWorkspaceId,
  normalizeWorkspaceId,
  WORKSPACE_NOT_CONFIGURED,
} from '../src/lib/server/workspaceConfig.ts'

describe('normalizeWorkspaceId', () => {
  it('keeps a Firestore project id, trimmed', () => {
    assert.equal(normalizeWorkspaceId('AbC123xyz'), 'AbC123xyz')
    assert.equal(normalizeWorkspaceId('  AbC123xyz \n'), 'AbC123xyz')
  })

  it('treats unset or blank as not configured', () => {
    assert.equal(normalizeWorkspaceId(undefined), null)
    assert.equal(normalizeWorkspaceId(null), null)
    assert.equal(normalizeWorkspaceId(''), null)
    assert.equal(normalizeWorkspaceId('   '), null)
  })

  it('refuses values that are not a single Firestore document id', () => {
    assert.equal(normalizeWorkspaceId('projects/AbC123'), null)
    assert.equal(normalizeWorkspaceId('.'), null)
    assert.equal(normalizeWorkspaceId('..'), null)
    assert.equal(normalizeWorkspaceId('__reserved__'), null)
  })
})

describe('checkWorkspaceId', () => {
  it('accepts the workspace id', () => {
    assert.deepEqual(checkWorkspaceId('AbC123', 'AbC123'), { ok: true, id: 'AbC123' })
  })

  it('answers 404 for any other project id, like a project that does not exist', () => {
    assert.deepEqual(checkWorkspaceId('someoneElsesProject', 'AbC123'), {
      ok: false,
      status: 404,
      message: 'Project not found',
    })
    // Exact match only: case and padding matter, as in Firestore.
    assert.equal(checkWorkspaceId('abc123', 'AbC123').ok, false)
    assert.equal(checkWorkspaceId(' AbC123', 'AbC123').ok, false)
    assert.equal(checkWorkspaceId('', 'AbC123').ok, false)
  })

  it('answers 503 when no workspace is configured, whatever id is asked for', () => {
    for (const id of ['AbC123', '', 'anything']) {
      assert.deepEqual(checkWorkspaceId(id, null), { ok: false, status: 503, message: WORKSPACE_NOT_CONFIGURED })
    }
  })

  it('names the env var to set in the 503 message', () => {
    assert.match(WORKSPACE_NOT_CONFIGURED, /DEFAULT_PROJECT_ID/)
  })
})
