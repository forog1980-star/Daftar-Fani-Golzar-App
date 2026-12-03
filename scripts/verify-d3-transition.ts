import assert from 'node:assert/strict';
import * as d3 from 'd3';
import 'd3-transition';

// Regression guard: D3 transition must be installed on the same selection
// instance returned by the application's D3 namespace import.
const selection = d3.select(null);
assert.equal(
  typeof (selection as unknown as { transition?: unknown }).transition,
  'function',
  'D3 transition extension is not registered on d3.select() selections'
);

console.log('D3 transition runtime extension is registered.');
