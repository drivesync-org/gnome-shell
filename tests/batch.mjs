import assert from 'node:assert/strict';
import {DownloadBatch, STATE, SHOW_AFTER, DONE_FOR, fraction} from '../downloads/batch.js';

const file = (id, state = STATE.RUNNING, received = 0, total = 100) =>
    ({id, name: `${id}.bin`, state, received, total});
const ids = ({rows}) => rows.map(({id}) => id);

// A short download never shows up.
let batch = new DownloadBatch();
batch.update([file('a')], 0);
assert.deepEqual(batch.view(0), {rows: [], next: SHOW_AFTER});
batch.update([file('a', STATE.DONE, 100)], 500);
assert.deepEqual(batch.view(500), {rows: [], next: null});

// A longer one does, stays for a moment when it ends and leaves by itself,
// even when the source forgets it at once.
batch = new DownloadBatch();
batch.update([file('a')], 0);
assert.deepEqual(ids(batch.view(SHOW_AFTER)), ['a']);
batch.update([file('a', STATE.DONE, 100)], 5000);
batch.update([], 5100);
assert.deepEqual(ids(batch.view(5100)), ['a']);
assert.equal(batch.view(5100).next, 5000 + DONE_FOR);
assert.deepEqual(batch.view(5000 + DONE_FOR), {rows: [], next: null});

// A cancelled download disappears immediately.
batch = new DownloadBatch();
batch.update([file('a')], 0);
batch.view(SHOW_AFTER);
batch.update([], 2000);
assert.deepEqual(ids(batch.view(2000)), []);

// A finished file keeps counting until the whole batch ends.
batch = new DownloadBatch();
batch.update([file('a'), file('b')], 0);
batch.view(SHOW_AFTER);
batch.update([file('a', STATE.DONE, 100), file('b', STATE.RUNNING, 50)], 2000);
batch.update([file('b', STATE.RUNNING, 50)], 9000);
assert.deepEqual(ids(batch.view(9000)), ['a', 'b']);
assert.equal(fraction(batch.view(9000).rows), 0.75);

// A failure is shown at once and only leaves when dismissed.
batch = new DownloadBatch();
batch.update([file('a')], 0);
batch.update([file('a', STATE.FAILED, 60)], 100);
batch.update([], 200);
assert.deepEqual(ids(batch.view(1e6)), ['a']);
batch.dismissFailures();
batch.update([file('a', STATE.FAILED, 60)], 1e6);
assert.deepEqual(ids(batch.view(1e6)), []);

// Unknown sizes have no percentage.
assert.equal(fraction([file('a', STATE.RUNNING, 10, null)]), null);
assert.equal(fraction([file('a', STATE.FAILED)]), null);
console.log('Download batch tests passed');
