// Run with: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apply, replaceSteps, validateBoard, sampleBoard, summarize, matches, exportBoard, cardCount, LIMITS } from '../js/store.js';

function ids() {
  let n = 0;
  return () => `id${++n}`;
}

function board() {
  return sampleBoard(ids(), 1000);
}

/** Applies an action and checks that its inverse restores the board exactly. */
function roundTrip(start, action) {
  const done = apply(start, { ...action, at: 2000 });
  assert.equal(done.changed, true, `${action.type} should change the board`);
  const undone = apply(done.board, { ...done.inverse, at: 3000 });
  assert.equal(undone.changed, true, `undoing ${action.type} should change the board back`);
  assert.deepEqual(undone.board.columns, start.columns);
  assert.deepEqual(Object.keys(undone.board.cards).sort(), Object.keys(start.cards).sort());
  for (const id of Object.keys(start.cards)) {
    assert.equal(undone.board.cards[id].title, start.cards[id].title);
    assert.equal(undone.board.cards[id].notes, start.cards[id].notes);
  }
  return done.board;
}

test('the sample board has three columns of teaching cards', () => {
  const b = board();
  assert.deepEqual(b.columns.map((c) => c.title), ['To do', 'Doing', 'Done']);
  assert.equal(cardCount(b), 6);
  assert.equal(Object.keys(b.cards).length, 6);
});

test('adding a card puts it where asked and can be undone', () => {
  const b = board();
  const column = b.columns[1];
  const next = roundTrip(b, { type: 'card/add', card: { id: 'new', title: '  Write   tests ' }, columnId: column.id, index: 0 });
  assert.equal(next.columns[1].cardIds[0], 'new');
  assert.equal(next.cards.new.title, 'Write tests');
  assert.equal(next.cards.new.createdAt, 2000);
});

test('a card needs a title, an existing column and a fresh id', () => {
  const b = board();
  const columnId = b.columns[0].id;
  assert.equal(apply(b, { type: 'card/add', card: { id: 'x', title: '   ' }, columnId }).changed, false);
  assert.equal(apply(b, { type: 'card/add', card: { id: 'x', title: 'Hi' }, columnId: 'nope' }).changed, false);
  const existing = b.columns[0].cardIds[0];
  assert.equal(apply(b, { type: 'card/add', card: { id: existing, title: 'Hi' }, columnId }).changed, false);
});

test('editing keeps unchanged fields and records only what changed', () => {
  const b = board();
  const id = b.columns[0].cardIds[0];
  const result = apply(b, { type: 'card/edit', cardId: id, changes: { notes: 'New notes', title: b.cards[id].title }, at: 5 });
  assert.equal(result.changed, true);
  assert.deepEqual(result.inverse, { type: 'card/edit', cardId: id, changes: { notes: b.cards[id].notes } });
  assert.equal(result.board.cards[id].updatedAt, 5);
  roundTrip(b, { type: 'card/edit', cardId: id, changes: { title: 'Renamed', notes: '' } });
});

test('an edit that changes nothing, or blanks the title, is ignored', () => {
  const b = board();
  const id = b.columns[0].cardIds[0];
  assert.equal(apply(b, { type: 'card/edit', cardId: id, changes: { title: b.cards[id].title } }).changed, false);
  assert.equal(apply(b, { type: 'card/edit', cardId: id, changes: { title: '  ' } }).changed, false);
});

test('moving a card across columns and back', () => {
  const b = board();
  const id = b.columns[0].cardIds[1];
  const next = roundTrip(b, { type: 'card/move', cardId: id, toColumnId: b.columns[2].id, toIndex: 1 });
  assert.equal(next.columns[2].cardIds[1], id);
  assert.equal(next.columns[0].cardIds.includes(id), false);
});

test('reordering within a column and back', () => {
  const b = board();
  const [first, second, third] = b.columns[0].cardIds;
  const next = roundTrip(b, { type: 'card/move', cardId: first, toColumnId: b.columns[0].id, toIndex: 2 });
  assert.deepEqual(next.columns[0].cardIds, [second, third, first]);
});

test('a move to the same place, or with an index out of range, is handled', () => {
  const b = board();
  const id = b.columns[0].cardIds[0];
  assert.equal(apply(b, { type: 'card/move', cardId: id, toColumnId: b.columns[0].id, toIndex: 0 }).changed, false);
  const far = apply(b, { type: 'card/move', cardId: id, toColumnId: b.columns[1].id, toIndex: 99 });
  assert.equal(far.board.columns[1].cardIds.at(-1), id);
  const negative = apply(b, { type: 'card/move', cardId: id, toColumnId: b.columns[1].id, toIndex: -4 });
  assert.equal(negative.board.columns[1].cardIds[0], id);
});

test('deleting a card restores it in place, with its dates', () => {
  const b = board();
  const id = b.columns[0].cardIds[1];
  const done = apply(b, { type: 'card/delete', cardId: id });
  assert.equal(done.board.cards[id], undefined);
  const undone = apply(done.board, done.inverse);
  assert.deepEqual(undone.board.cards[id], b.cards[id]);
  assert.deepEqual(undone.board.columns, b.columns);
});

test('columns: add, rename, move and delete all reverse cleanly', () => {
  const b = board();
  roundTrip(b, { type: 'column/add', column: { id: 'c', title: 'Blocked' }, index: 1 });
  roundTrip(b, { type: 'column/rename', columnId: b.columns[0].id, title: 'Backlog' });
  roundTrip(b, { type: 'column/move', columnId: b.columns[0].id, toIndex: 2 });
  const gone = roundTrip(b, { type: 'column/delete', columnId: b.columns[0].id });
  assert.equal(gone.columns.length, 2);
  assert.equal(cardCount(gone), 3);
  assert.equal(Object.keys(gone.cards).length, 3);
});

test('the last column cannot be deleted', () => {
  let b = board();
  b = apply(b, { type: 'column/delete', columnId: b.columns[0].id }).board;
  b = apply(b, { type: 'column/delete', columnId: b.columns[0].id }).board;
  assert.equal(b.columns.length, 1);
  assert.equal(apply(b, { type: 'column/delete', columnId: b.columns[0].id }).changed, false);
});

test('renaming and replacing the board reverse cleanly', () => {
  const b = board();
  roundTrip(b, { type: 'board/rename', title: 'Job search' });
  const other = sampleBoard(() => Math.random().toString(36).slice(2), 1);
  const replaced = apply(b, { type: 'board/replace', board: other, reason: 'import' });
  assert.deepEqual(replaced.board, other);
  assert.deepEqual(apply(replaced.board, replaced.inverse).board, b);
});

test('actions from outside cannot reach Object.prototype or smuggle bad data', () => {
  const b = board();
  const col = b.columns[0].id;
  for (const id of ['__proto__', 'constructor', 'toString', 'has space', '']) {
    assert.equal(apply(b, { type: 'card/add', card: { id, title: 'x' }, columnId: col }).changed, false, id);
    assert.equal(apply(b, { type: 'card/delete', cardId: id }).changed, false, id);
  }
  assert.equal(apply(b, { type: 'board/replace', board: { columns: 'nope', cards: {} } }).changed, false);
  assert.equal(apply(b, { type: 'card/add', card: { id: 'ok', title: { toString: 1 } }, columnId: col }).changed, false);
  const added = apply(b, { type: 'column/add', column: { id: 'c9', title: 'New' }, cards: [{ id: '__proto__', title: 'bad' }, { id: 'good', title: '  Good  ', notes: 7 }] });
  assert.deepEqual(added.board.columns.at(-1).cardIds, ['good']);
  assert.equal(added.board.cards.good.title, 'Good');
  assert.equal(added.board.cards.good.notes, '');
  // A huge title is cut before any slow work.
  const start = Date.now();
  assert.equal(apply(b, { type: 'card/add', card: { id: 'big', title: 'x'.repeat(5e7) }, columnId: col }).board.cards.big.title.length, LIMITS.cardTitle);
  assert.ok(Date.now() - start < 500);
});

test('unknown actions change nothing', () => {
  const b = board();
  assert.equal(apply(b, { type: 'card/explode' }).changed, false);
  assert.equal(apply(b, /** @type {any} */ (null)).changed, false);
});

test('any sequence of changes, undone in reverse, restores the board', () => {
  // A small seeded generator, so a failure can be replayed.
  let seed = 42;
  const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const pick = (list) => list[Math.floor(random() * list.length)];
  const makeId = ids();

  for (let round = 0; round < 50; round++) {
    const start = sampleBoard(makeId, 1);
    let current = start;
    const inverses = [];
    for (let step = 0; step < 30; step++) {
      const cardIds = current.columns.flatMap((c) => c.cardIds);
      const column = pick(current.columns);
      const actions = [
        { type: 'card/add', card: { id: makeId(), title: `Card ${step}` }, columnId: column.id, index: Math.floor(random() * 5) },
        { type: 'column/add', column: { id: makeId(), title: `Column ${step}` }, index: Math.floor(random() * 4) },
        { type: 'column/rename', columnId: column.id, title: `Renamed ${step}` },
        { type: 'column/move', columnId: column.id, toIndex: Math.floor(random() * 4) },
        { type: 'column/delete', columnId: column.id },
        { type: 'board/rename', title: `Board ${step}` },
      ];
      if (cardIds.length) {
        const cardId = pick(cardIds);
        actions.push(
          { type: 'card/move', cardId, toColumnId: pick(current.columns).id, toIndex: Math.floor(random() * 6) },
          { type: 'card/edit', cardId, changes: { title: `Edited ${step}`, notes: random() > 0.5 ? 'notes' : '' } },
          { type: 'card/delete', cardId },
        );
      }
      const result = apply(current, { ...pick(actions), at: step });
      if (result.changed) {
        inverses.push(result.inverse);
        current = result.board;
      }
    }
    for (const inverse of inverses.reverse()) current = apply(current, inverse).board;
    assert.deepEqual(current.columns, start.columns, `round ${round}: columns`);
    assert.equal(current.title, start.title, `round ${round}: title`);
    for (const id of Object.keys(start.cards)) {
      assert.equal(current.cards[id]?.title, start.cards[id].title, `round ${round}: card ${id}`);
      assert.equal(current.cards[id]?.notes, start.cards[id].notes, `round ${round}: notes ${id}`);
    }
    assert.equal(Object.keys(current.cards).length, Object.keys(start.cards).length, `round ${round}: card count`);
  }
});

test('validation accepts an export and repairs broken references', () => {
  const b = board();
  assert.deepEqual(validateBoard(exportBoard(b, 0), 0), b);

  const broken = structuredClone(b);
  broken.columns[0].cardIds.push('missing', broken.columns[1].cardIds[0]);
  broken.columns.push({ ...broken.columns[0] });
  const repaired = validateBoard(broken, 0);
  assert.equal(repaired.columns.length, 3, 'duplicate column dropped');
  assert.equal(repaired.columns[0].cardIds.includes('missing'), false, 'dangling id dropped');
  const all = repaired.columns.flatMap((c) => c.cardIds);
  assert.equal(new Set(all).size, all.length, 'no card in two places');
});

test('validation drops ids that could break out of an attribute', () => {
  const hostile = {
    columns: [
      { id: '"><img src=x onerror=alert(1)>', title: 'Bad', cardIds: [] },
      { id: 'good', title: 'Good', cardIds: ['ok', 'x y', '__proto__'] },
    ],
    cards: { ok: { title: 'Fine' }, 'x y': { title: 'Spaced' } },
  };
  const result = validateBoard(hostile, 0);
  assert.deepEqual(result.columns.map((c) => c.id), ['good']);
  assert.deepEqual(result.columns[0].cardIds, ['ok']);
});

test('validation rejects files that are not boards', () => {
  assert.throws(() => validateBoard(null), /not a Docket board/);
  assert.throws(() => validateBoard({ columns: 'no' }), /not a Docket board/);
  assert.throws(() => validateBoard({ columns: [], cards: {} }), /no columns/);
  const many = { columns: Array.from({ length: LIMITS.columns + 1 }, (_, i) => ({ id: `c${i}`, title: 'x', cardIds: [] })), cards: {} };
  assert.throws(() => validateBoard(many), /at most/);
});

test('search ignores case and accents and needs every word', () => {
  const card = { id: 'a', title: 'Café menu', notes: 'Print the new prices', createdAt: 0, updatedAt: 0 };
  assert.equal(matches(card, 'cafe'), true);
  assert.equal(matches(card, 'MENU prices'), true);
  assert.equal(matches(card, 'menu wine'), false);
  assert.equal(matches(card, '   '), true);
});

test('journal wording names the card and where it went', () => {
  const b = board();
  const id = b.columns[0].cardIds[0];
  const action = { type: 'card/move', cardId: id, toColumnId: b.columns[1].id, toIndex: 0 };
  const after = apply(b, action).board;
  assert.deepEqual(summarize(action, b, after), { verb: 'Moved', subject: 'Drag this card to Doing', detail: 'To do → Doing' });
  const del = { type: 'card/delete', cardId: id };
  assert.equal(summarize(del, b, apply(b, del).board).detail, 'from To do');
});

test('replaceSteps reproduces a whole new board as steps', () => {
  const before = sampleBoard(ids(), 0);
  const target = {
    title: 'Imported',
    columns: [
      { id: before.columns[2].id, title: 'Finished', cardIds: [] },
      { id: 'fresh', title: 'Later', cardIds: ['k1', before.columns[0].cardIds[0]] },
    ],
    cards: {
      k1: { id: 'k1', title: 'Kept from file', notes: 'n', createdAt: 5, updatedAt: 5 },
      [before.columns[0].cardIds[0]]: { ...before.cards[before.columns[0].cardIds[0]], title: 'Renamed' },
    },
  };
  const steps = replaceSteps(before, target);
  assert.ok(steps);
  const result = apply(before, { type: 'batch', actions: steps, reason: 'import' });
  assert.deepEqual(result.board.columns, target.columns);
  assert.equal(result.board.title, 'Imported');
  assert.equal(result.board.cards.k1.createdAt, 5);
  assert.equal(summarize({ type: 'batch', actions: steps, reason: 'import' }, before, result.board).verb, 'Imported board');
  const back = apply(result.board, result.inverse);
  assert.deepEqual(back.board.columns, before.columns);
});
