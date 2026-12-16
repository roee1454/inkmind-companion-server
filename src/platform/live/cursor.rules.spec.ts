import {
  canCatchUp,
  cursorAfter,
  formatCursor,
  parseCursor,
} from './cursor.rules.js';

describe('cursor', () => {
  it('reads back what it writes, and refuses anything else', () => {
    expect(parseCursor(formatCursor({ tx: 812n, seq: 40n }))).toEqual({
      tx: 812n,
      seq: 40n,
    });
    for (const bad of ['', '1', '1:', 'a:1', '1:2:3', '-1:2', ' 1:2'])
      expect(parseCursor(bad)).toBeNull();
  });

  it('orders by transaction first, then by row', () => {
    expect(cursorAfter({ tx: 2n, seq: 1n }, { tx: 1n, seq: 9n })).toBe(true);
    expect(cursorAfter({ tx: 1n, seq: 9n }, { tx: 1n, seq: 8n })).toBe(true);
    expect(cursorAfter({ tx: 1n, seq: 8n }, { tx: 1n, seq: 8n })).toBe(false);
  });

  it('lets a client catch up while nothing it has not seen was pruned', () => {
    expect(canCatchUp({ tx: 5n, seq: 99n }, 100n, 140n)).toBe(true);
    expect(canCatchUp({ tx: 5n, seq: 120n }, 100n, 140n)).toBe(true);
    expect(canCatchUp({ tx: 5n, seq: 140n }, null, 140n)).toBe(true);
  });

  it('sends a client back to a full load when rows it never saw were pruned, or the cursor is foreign', () => {
    expect(canCatchUp({ tx: 5n, seq: 50n }, 100n, 140n)).toBe(false);
    expect(canCatchUp({ tx: 5n, seq: 50n }, null, 140n)).toBe(false);
    expect(canCatchUp({ tx: 5n, seq: 900n }, 100n, 140n)).toBe(false);
  });
});
