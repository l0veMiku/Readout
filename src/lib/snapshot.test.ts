import assert from 'node:assert/strict';
import test from 'node:test';
import { PRO_MODE_OFF } from '../types.ts';
import { SNAPSHOT_TTL_MS, isSnapshotFresh, isWorkspaceSnapshot } from './snapshot.ts';

const now = Date.UTC(2026, 10, 29, 12, 0, 0);

const snapshot = {
  version: 1 as const,
  savedAt: now - 1000,
  title: '测试问卷',
  dataset: {
    fileName: 'test.csv',
    importedAt: new Date(now).toISOString(),
    encoding: 'utf-8',
    skippedRows: 0,
    headers: [],
    rows: [],
    questions: [],
    groups: [],
  },
  aiResults: {},
  pro: PRO_MODE_OFF,
  pick: null,
  corrVars: [],
};

test('a snapshot is valid only within the 24 hour window', () => {
  assert.equal(isSnapshotFresh(now - 1000, now), true);
  assert.equal(isSnapshotFresh(now - SNAPSHOT_TTL_MS + 1, now), true);
  assert.equal(isSnapshotFresh(now - SNAPSHOT_TTL_MS, now), false);
  assert.equal(isSnapshotFresh(now + 1, now), false);
  assert.equal(isSnapshotFresh(Number.NaN, now), false);
});

test('malformed or old-version snapshots are rejected', () => {
  assert.equal(isWorkspaceSnapshot(snapshot), true);
  assert.equal(isWorkspaceSnapshot({ ...snapshot, version: 2 }), false);
  assert.equal(isWorkspaceSnapshot({ ...snapshot, dataset: null }), false);
  assert.equal(isWorkspaceSnapshot({ ...snapshot, pick: { group: 'g' } }), false);
  assert.equal(isWorkspaceSnapshot(null), false);
});
