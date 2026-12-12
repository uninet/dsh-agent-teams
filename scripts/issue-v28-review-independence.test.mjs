#!/usr/bin/env node
/**
 * Regression tests for V28: a member must never review work it authored, even
 * after a reassignment rotates the task's current assignee/attempt; artifacts
 * judged by a verdict must be read from the authoring workspace, not the
 * reviewer's cwd.
 *
 * Run: node --test scripts/issue-v28-review-independence.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { reviewAssigneeError, reviewArtifactWorkspace } from '../lib/quality-gates.js'
import {
  activateTaskAttempt, beginTaskAttempt, invalidateTaskAttempt,
} from '../lib/state.js'

test('V28-A: current-assignee-only check is bypassed by reassignment (regression fixture)', () => {
  // w2 authored t6 then the captain reassigned it to captain. Current assignee
  // differs from w2, so a naive check would let w2 review its own old work.
  const t6 = { id: 't6', kind: 'implementation', assignee: 'captain', attempt: 2 }
  assert.equal(reviewAssigneeError([t6], 't6', 'w2'), undefined,
    'documenting the old defect as the baseline the fix must change')
})

test('V28-A: attemptLog blocks a former author from reviewing the old task', () => {
  const t6 = {
    id: 't6', kind: 'implementation', assignee: 'captain', attempt: 2,
    attemptLog: [{ attempt: 1, assignee: 'w2' }, { attempt: 2, assignee: 'captain' }],
  }
  const err = reviewAssigneeError([t6], 't6', 'w2')
  assert.match(err, /w2.*owns reviewed task "t6".*independent reviewer/)
  // An independent reviewer is still allowed.
  assert.equal(reviewAssigneeError([t6], 't6', 'w3'), undefined)
  // The current owner is still blocked.
  assert.match(reviewAssigneeError([t6], 't6', 'captain'), /independent reviewer/)
})

test('V28-A: backward compatibility - no attemptLog falls back to current assignee', () => {
  const t = { id: 't1', kind: 'implementation', assignee: 'alice', attempt: 1 }
  assert.match(reviewAssigneeError([t], 't1', 'alice'), /independent reviewer/)
  assert.equal(reviewAssigneeError([t], 't1', 'bob'), undefined)
})

test('V28-B: attempt lifecycle records an immutable (attempt, assignee) history', () => {
  const task = { id: 't1', status: 'pending', dependencies: [], assignee: undefined, attempt: 0 }
  beginTaskAttempt(task, 'w2')
  assert.equal(task.attempt, 1)
  assert.deepEqual(task.attemptLog, [{ attempt: 1, assignee: 'w2' }])
  // reassignment invalidates w2's attempt and moves the task to the captain
  invalidateTaskAttempt(task, 'captain', true)
  beginTaskAttempt(task, 'captain')
  assert.equal(task.attempt, 2)
  assert.deepEqual(task.attemptLog, [
    { attempt: 1, assignee: 'w2' },
    { attempt: 2, assignee: 'captain' },
  ])
  // repeated activation of the same generation is idempotent
  activateTaskAttempt(task, 'captain')
  assert.equal(task.attemptLog.length, 2)
})

test('V28-B: the recorded history is what review independence checks', () => {
  const task = { id: 't6', status: 'pending', dependencies: [], attempt: 0 }
  beginTaskAttempt(task, 'w2')
  invalidateTaskAttempt(task, 'captain', true)
  beginTaskAttempt(task, 'captain')
  assert.match(reviewAssigneeError([task], 't6', 'w2'), /independent reviewer/)
})

test('V28-C (F6): verdicts bind to the authoring workspace, not the reviewer cwd', () => {
  const authored = '/ws/author'
  const reviewersCwd = '/ws/reviewer'
  const team = {
    id: 't', name: 't', tasks: [
      { id: 't6', kind: 'implementation', completionWorkspace: authored },
    ],
  }
  const review = { id: 't7', kind: 'review', reviewedTaskId: 't6' }
  assert.equal(reviewArtifactWorkspace(team, review, reviewersCwd), authored)
  // No completionWorkspace recorded (legacy task) -> fall back to caller cwd.
  const legacyTeam = { ...team, tasks: [{ id: 't6', kind: 'implementation' }] }
  assert.equal(reviewArtifactWorkspace(legacyTeam, review, reviewersCwd), reviewersCwd)
})
