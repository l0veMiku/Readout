import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isChunkLoadError } from './chunkError.ts';

test('detects stale hashed chunk errors from Vite and the browser', () => {
  assert.equal(isChunkLoadError(new Error('error loading dynamically imported module: https://x/assets/BoxChartLazy-a.Btnix4.js')), true);
  assert.equal(isChunkLoadError(new Error('Failed to fetch dynamically imported module: /assets/x.js')), true);
  assert.equal(isChunkLoadError(new Error('Loading chunk 12 failed.')), true);
  assert.equal(isChunkLoadError(new Error('Importing a module script failed.')), true);
  assert.equal(isChunkLoadError(new Error('Cannot read properties of undefined')), false);
});
