import assert from 'node:assert/strict';
import {DownloadBatch, STATE, NEXT_ATTEMPT_WITHIN, SHOW_AFTER, DONE_FOR, fraction} from '../downloads/batch.js';
import {ReviewQueue, isAnswerable} from '../downloads/reviewQueue.js';
import {TransferList} from '../downloads/transferList.js';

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
batch.hide();
batch.update([file('a', STATE.FAILED, 60)], 1e6);
assert.deepEqual(ids(batch.view(1e6)), []);

// Unknown sizes have no percentage.
assert.equal(fraction([file('a', STATE.RUNNING, 10, null)]), null);
assert.equal(fraction([file('a', STATE.FAILED)]), null);

// Another attempt replaces a dismissed failure, and a result keeps the known size.
batch = new DownloadBatch();
batch.update([file('a')], 0);
batch.update([file('a', STATE.FAILED)], 100);
batch.view(100);
batch.hide();
batch.update([file('a')], 200);
assert.deepEqual(ids(batch.view(200 + SHOW_AFTER)), ['a']);
batch.update([file('a', STATE.DONE, 0, null)], 5000);
assert.equal(fraction(batch.view(5000).rows), 1);

// The moment without any attempt changes nothing, unless the user gave it up.
batch.update([], 2000);
assert.deepEqual(ids(batch.view(2000)), ['a']);
batch.update([file('a', STATE.RUNNING, 5, 10)], 2300);
assert.deepEqual(ids(batch.view(9000)), ['a']);
batch.update([{...file('a'), retrying: true}], 9000);
batch.update([], 9100);
assert.equal(batch.view(9100).next, 9100 + NEXT_ATTEMPT_WITHIN);
assert.deepEqual(batch.view(9100 + NEXT_ATTEMPT_WITHIN), {rows: [], next: null});
batch.update([{...file('a'), retrying: true}], 20000);
batch.view(20000 + SHOW_AFTER);
batch.giveUp('a');
batch.update([], 22000);
assert.deepEqual(ids(batch.view(22000)), []);

// Hiding leaves the downloads alone: only a failure or a new file shows up again.
batch = new DownloadBatch();
batch.update([file('a'), file('b')], 0);
batch.view(SHOW_AFTER);
batch.hide();
batch.update([file('a', STATE.RUNNING, 50), file('b', STATE.DONE)], 2000);
assert.deepEqual(batch.view(9000), {rows: [], next: null});
batch.update([file('a', STATE.RUNNING, 60), file('c')], 9000);
assert.deepEqual(ids(batch.view(9000 + SHOW_AFTER)), ['c']);
batch.update([file('a', STATE.FAILED), file('c')], 12000);
assert.deepEqual(ids(batch.view(12000)), ['a', 'c']);

const transfer = (id, state, extra = {}) =>
    ({id, state, direction: 'download', requested: true, cancellable: true, ...extra});
const listed = (list, ...transfers) => list.update(transfers).map(({id, state}) => [id, state]);

// Only files the user opened, unless automatic synchronization is included too.
const automatic = {requested: false, cancellable: false};
assert.deepEqual(listed(new TransferList(false),
    transfer('1', 'waiting'), transfer('2', 'running', automatic), transfer('3', 'new')),
[['1', STATE.RUNNING]]);
assert.deepEqual(listed(new TransferList(true),
    transfer('1', 'running'), transfer('2', 'running', automatic)),
[['1', STATE.RUNNING], ['2', STATE.RUNNING]]);

// Earlier results are no news, and automatic failures belong to the status.
let list = new TransferList(true);
assert.deepEqual(listed(list, transfer('1', 'failed')), []);
assert.deepEqual(listed(list, transfer('1', 'failed'), transfer('2', 'failed'),
    transfer('3', 'failed', automatic)), [['2', STATE.FAILED]]);

// A new attempt takes the place of the previous result of the same item.
list = new TransferList(false);
list.update([]);
assert.deepEqual(listed(list, transfer('2', 'running', {item: 'x'}),
    transfer('1', 'failed', {item: 'x'})), [['x', STATE.RUNNING]]);
assert.deepEqual(list.update([transfer('4', 'running', {
    item: 'y', file_name: 'y.pdf', message: null, direction: 'upload', completed: 3, total: 9,
})]), [{
    id: 'y', transfer: '4', name: 'y.pdf', message: null, upload: true, cancellable: true,
    state: STATE.RUNNING, retrying: false, received: 3, total: 9,
}]);

// Between two attempts the download is still running and keeps its progress.
batch = new DownloadBatch();
batch.update([file('a', STATE.RUNNING, 4, 10)], 0);
batch.update([{...file('a', STATE.RUNNING, 0, null), retrying: true}], 100);
assert.equal(fraction(batch.view(SHOW_AFTER).rows), 0.4);

// A decision about one set of deletions never applies to another.
const queue = new ReviewQueue();
assert.equal(queue.current, null);
queue.update([{id: '1'}, {id: '2'}]);
queue.settle('1');
assert.equal(queue.current.id, '2');
queue.restore('1');
assert.equal(queue.current.id, '1');
queue.settle('1');
queue.update([{id: '3'}]);
assert.equal(queue.current.id, '3');
queue.update([{id: '1'}]);
assert.equal(queue.current.id, '1');

// Nothing goes to the trash from the panel unless all of it is visible there.
const names = count => Array.from({length: count}, () => ({name: 'a', folder: false}));
assert.equal(isAnswerable({count: 2, items: names(2)}), true);
assert.equal(isAnswerable({count: 2, items: []}), false);
assert.equal(isAnswerable({count: 30, items: names(20)}), false);
assert.equal(isAnswerable({count: 6, items: names(6)}), false);

console.log('Download batch tests passed');
