// Selects which of the transfers published by DriveSync the island follows. It has
// no Shell dependencies.
import {STATE} from './batch.js';

const STATES = {
    running: STATE.RUNNING,
    waiting: STATE.RUNNING,
    // It failed, and DriveSync tries again by itself.
    retrying: STATE.RUNNING,
    done: STATE.DONE,
    failed: STATE.FAILED,
};

export class TransferList {
    // automatic: include what DriveSync transfers without the user asking for it.
    constructor(automatic) {
        this._automatic = automatic;
        this._past = null;
    }

    update(transfers) {
        // What ended before the island existed is no news.
        this._past ??= new Set(transfers
            .filter(({state}) => state === 'done' || state === 'failed').map(({id}) => id));
        const items = new Map();
        for (const transfer of transfers) {
            const state = STATES[transfer.state];
            if (!state || this._past.has(transfer.id) ||
                !(transfer.requested || this._automatic))
                continue;
            // DriveSync retries automatic work and reports lasting problems in its status.
            if (state === STATE.FAILED && !transfer.requested)
                continue;
            // One row per item: a new attempt replaces the result of the previous one.
            // Active transfers come first and results from the newest to the oldest.
            const id = transfer.item ?? transfer.id;
            if (items.has(id))
                continue;
            items.set(id, {
                id,
                transfer: transfer.id,
                name: transfer.file_name ?? null,
                message: transfer.message ?? null,
                upload: transfer.direction === 'upload',
                cancellable: transfer.cancellable,
                state,
                retrying: transfer.state === 'retrying',
                received: transfer.completed ?? 0,
                total: transfer.total ?? null,
            });
        }
        return [...items.values()];
    }
}
