import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kickerExtras } from './readerSections.js';

test('kickerExtras keeps what each section says, in order, and drops the silent ones', () => {
  const sections = [
    { section: { id: 'a', kicker: (state) => `${state.n} found` }, state: { n: 2 } },
    { section: { id: 'b' }, state: {} },
    { section: { id: 'c', kicker: () => null }, state: {} },
    { section: { id: 'd', kicker: (state) => state.n > 0 && 'shown' }, state: { n: 0 } },
    { section: { id: 'e', kicker: () => 'last' }, state: {} },
  ];
  assert.deepEqual(kickerExtras(sections), [{ id: 'a', node: '2 found' }, { id: 'e', node: 'last' }]);
});
