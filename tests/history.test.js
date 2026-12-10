// Run with: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply, sampleBoard, sampleIds } from '../js/store.js';
import { compareOps, mergeOps, replay, rootOf, timeline, insights, isOp } from '../js/history.js';

const DAY = 86400000;

function genesisOp(board = sampleBoard(sampleIds(), 0)) {
  return { id: 'genesis:test', clock: 0, device: '', action: { type: 'board/replace', board, reason: 'genesis', at: 0 } };
}

/** A device that keeps a sorted log and the board it replays to. */
function device(name, ops = [genesisOp()]) {
  const self = {
    name,
    ops: [...ops].sort(compareOps),
    clock: Math.max(0, ...ops.map((op) => op.clock)),
    get board() { return replay(self.ops); },
    commit(action) {
      const result = apply(self.board, action);
      if (!result.changed) return false;
      self.clock++;
      self.ops.push({ id: `${name}:${self.clock}`, clock: self.clock, device: name, action });
      return true;
    },
    receive(remote) {
      const merged = mergeOps(self.ops, remote);
      self.ops = merged.ops;
      self.clock = Math.max(self.clock, ...merged.incoming.map((op) => op.clock));
      return merged;
    },
  };
  return self;
}

/** A seeded random number generator, so a failure can be replayed. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function randomAction(board, random, makeId, at) {
  const cards = Object.keys(board.cards);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const column = pick(board.columns);
  switch (Math.floor(random() * 7)) {
    case 0: return { type: 'card/add', card: { id: makeId(), title: `Card ${makeId()}`, notes: '' }, columnId: column.id, index: Math.floor(random() * 4), at };
    case 1: return cards.length ? { type: 'card/edit', cardId: pick(cards), changes: { title: `Edited ${Math.floor(random() * 1000)}` }, at } : null;
    case 2: return cards.length ? { type: 'card/delete', cardId: pick(cards), at } : null;
    case 3: return { type: 'column/rename', columnId: column.id, title: `Col ${Math.floor(random() * 100)}`, at };
    case 4: return { type: 'column/add', column: { id: makeId(), title: 'Extra' }, index: Math.floor(random() * 4), at };
    default: return cards.length ? { type: 'card/move', cardId: pick(cards), toColumnId: pick(board.columns).id, toIndex: Math.floor(random() * 5), at } : null;
  }
}

test('replaying the log gives the same board as applying each change', () => {
  const a = device('A');
  let board = a.board;
  const random = seeded(7);
  let n = 0;
  for (let i = 0; i < 120; i++) {
    const action = randomAction(board, random, () => `a${++n}`, 1000 + i);
    if (!action) continue;
    const result = apply(board, action);
    if (a.commit(action)) board = result.board;
  }
  assert.deepEqual(a.board, board);
});

test('two devices editing offline converge to the same board, whichever merges first', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const random = seeded(seed);
    const a = device('A');
    const b = device('B');
    let ids = 0;
    for (let round = 0; round < 4; round++) {
      for (let i = 0; i < 15; i++) {
        const who = random() < 0.5 ? a : b;
        const action = randomAction(who.board, random, () => `${who.name}${++ids}`, 1000 + ids);
        if (action) who.commit(action);
      }
      // Sync in a random direction first; both must agree afterwards.
      const [first, second] = random() < 0.5 ? [a, b] : [b, a];
      first.receive(second.ops);
      second.receive(first.ops);
      assert.deepEqual(a.board, b.board, `seed ${seed}, round ${round}`);
      assert.deepEqual(a.ops.map((op) => op.id), b.ops.map((op) => op.id));
    }
  }
});

test('merging is idempotent and reports what each side lacked', () => {
  const a = device('A');
  const b = device('B');
  const col = a.board.columns[0].id;
  a.commit({ type: 'card/add', card: { id: 'x', title: 'From A' }, columnId: col, at: 1 });
  b.commit({ type: 'card/add', card: { id: 'y', title: 'From B' }, columnId: col, at: 2 });
  const first = a.receive(b.ops);
  assert.equal(first.incoming.length, 1);
  assert.deepEqual(first.outgoing.map((op) => op.id), ['A:1']);
  const again = a.receive(b.ops);
  assert.equal(again.incoming.length, 0);
  assert.ok(a.board.cards.x && a.board.cards.y);
});

test('a change to a card the other device deleted becomes a no-op', () => {
  const a = device('A');
  const b = device('B');
  const cardId = a.board.columns[0].cardIds[0];
  a.commit({ type: 'card/delete', cardId, at: 1 });
  b.commit({ type: 'card/edit', cardId, changes: { title: 'Still here?' }, at: 2 });
  a.receive(b.ops);
  b.receive(a.ops);
  assert.deepEqual(a.board, b.board);
});

test('operations from another device are checked before they are used', () => {
  assert.equal(isOp({ id: 'a', clock: 1, device: 'A', action: { type: 'card/add' } }), true);
  assert.equal(isOp({ id: 'a', clock: -1, device: 'A', action: { type: 'x' } }), false);
  assert.equal(isOp({ id: 'a', clock: 1, device: 'A' }), false);
  assert.equal(isOp(null), false);
  const a = device('A');
  const merged = a.receive([{ junk: true }, 'text', { id: 'B:1', clock: 1, device: 'B', action: { type: 'nonsense' } }]);
  assert.equal(merged.incoming.length, 1);
  assert.deepEqual(replay(merged.ops), replay([genesisOp()]));
});

test('histories that started from different boards do not share a root', () => {
  const other = sampleBoard(() => Math.random().toString(36).slice(2), 5);
  assert.notEqual(rootOf([genesisOp()]), rootOf([{ ...genesisOp(other), id: 'genesis:other' }]));
});

test('the timeline gives the board after any step, past its checkpoints', () => {
  const a = device('A');
  const random = seeded(11);
  let n = 0;
  for (let i = 0; i < 200; i++) {
    const action = randomAction(a.board, random, () => `t${++n}`, 5000 + i);
    if (action) a.commit(action);
  }
  const line = timeline(a.ops);
  assert.equal(line.length, a.ops.length);
  for (const count of [0, 1, 63, 64, 65, 129, a.ops.length]) {
    assert.deepEqual(line.boardAt(count), replay(a.ops, count), `step ${count}`);
  }
  assert.equal(line.steps[0].verb, 'Started board');
  assert.equal(line.steps.length, a.ops.length);
});

test('insights measure cycle time, time per column and throughput', () => {
  const now = new Date(2026, 0, 20, 12).getTime();
  const a = device('A');
  const [todo, doing, done] = a.board.columns.map((c) => c.id);
  const t0 = now - 5 * DAY;
  a.commit({ type: 'card/add', card: { id: 'k', title: 'Ship it', createdAt: t0 }, columnId: todo, at: t0 });
  a.commit({ type: 'card/move', cardId: 'k', toColumnId: doing, toIndex: 0, at: t0 + DAY });
  a.commit({ type: 'card/move', cardId: 'k', toColumnId: done, toIndex: 0, at: t0 + 3 * DAY });
  a.commit({ type: 'card/add', card: { id: 'w', title: 'Waiting', createdAt: now - 2 * DAY }, columnId: doing, at: now - 2 * DAY });

  const result = insights(a.ops, { now, days: 7 });
  assert.equal(result.cycle.samples, 1);
  assert.ok(Math.abs(result.cycle.avgDays - 3) < 1e-9);
  assert.equal(result.done.title, 'Done');
  assert.equal(result.throughput.reduce((s, d) => s + d.count, 0), 1);
  assert.equal(result.throughput.length, 7);
  assert.deepEqual(result.aging.map((x) => x.cardId), ['w']);
  assert.ok(Math.abs(result.aging[0].days - 2) < 1e-9);
  const doingStats = result.columns.find((c) => c.id === doing);
  // 'k' stayed 2 days; 'w' has been there 2 days so far; the samples have unknown start times.
  assert.equal(doingStats.samples, 2);
  assert.ok(Math.abs(doingStats.avgDays - 2) < 1e-9);
  assert.equal(result.flow.at(-1).counts.length, 3);
});

test('a column added after Done does not take its place as done', () => {
  const now = new Date(2026, 0, 20, 12).getTime();
  const a = device('A');
  const [todo, doing, done] = a.board.columns.map((c) => c.id);
  const t0 = now - 4 * DAY;
  a.commit({ type: 'column/add', column: { id: 'wait', title: 'Waiting on others' }, index: 3, at: t0 });
  a.commit({ type: 'card/add', card: { id: 'k', title: 'Ship it', createdAt: t0 }, columnId: todo, at: t0 });
  a.commit({ type: 'card/move', cardId: 'k', toColumnId: done, toIndex: 0, at: t0 + DAY });
  a.commit({ type: 'card/add', card: { id: 'w', title: 'Chase reply', createdAt: t0 }, columnId: 'wait', at: t0 + DAY });

  const result = insights(a.ops, { now, days: 7 });
  assert.equal(result.done.title, 'Done');
  assert.equal(result.throughput.reduce((s, d) => s + d.count, 0), 1);
  // The finished card is not waiting; the card in the column after Done is.
  assert.deepEqual(result.aging.map((x) => x.cardId), ['w']);
  assert.equal(result.cycle.samples, 1);
  void doing;
});

test('with no column named like Done, the last column counts', () => {
  const a = device('A');
  const last = a.board.columns.at(-1);
  a.commit({ type: 'column/rename', columnId: last.id, title: 'Shelf', at: Date.now() });
  assert.equal(insights(a.ops).done.title, 'Shelf');
});
test('a live update with only new operations counts as related', () => {
  assert.equal(rootOf([{ id: 'AAAA:5', clock: 5, device: 'AAAA', action: { type: 'board/rename', title: 'x' } }]), '');
  assert.equal(rootOf([{ id: 'AAAA:5', clock: 5, device: 'AAAA', action: { type: 'board/rename', title: 'x' } }, genesisOp()]), genesisOp().id);
});

test('a merge applied on top of the current board matches a full replay', () => {
  for (const seed of [11, 12, 13, 14]) {
    const random = seeded(seed);
    const a = device('A');
    const b = device('B');
    let ids = 0;
    for (let round = 0; round < 10; round++) {
      // Sometimes only one side changes (a live update), sometimes both.
      for (let i = 0; i < 6; i++) {
        const who = round % 3 === 0 && random() < 0.5 ? a : b;
        const action = randomAction(who.board, random, () => `${who.name}${++ids}`, 1000 + ids);
        if (action) who.commit(action);
      }
      const fast = mergeOps(a.ops, b.ops, a.board);
      assert.deepEqual(fast.board, replay(fast.ops), `seed ${seed}, round ${round}`);
      a.receive(b.ops);
      b.receive(a.ops);
    }
  }
});
