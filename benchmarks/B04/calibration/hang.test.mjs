import { test } from 'node:test';

test('never finishes', () => {
  for (;;) {
    // spin
  }
});
