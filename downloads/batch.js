// Decides which downloads deserve attention and for how long. It has no Shell
// dependencies, so its timing can be tested without a session.
export const STATE = Object.freeze({RUNNING: 'running', DONE: 'done', FAILED: 'failed'});

// Short downloads never show up: a panel that flashes tells the user nothing.
export const SHOW_AFTER = 1500;
export const DONE_FOR = 1800;
// DriveSync lists nothing for a moment while one attempt gives way to the next.
export const NEXT_ATTEMPT_WITHIN = 1000;

// Downloads are {id, transfer, name, message, upload, cancellable, state, retrying,
// received, total}. retrying marks a running one that waits for its next attempt.
// total is null when unknown and name is null when the user does not share it.
// message is the reason of a failure, or null.
// upload marks a file on its way to the cloud.
// Files that finish stay in the batch until all of them do, so that the overall
// progress never goes back because one of them ended.
export class DownloadBatch {
    constructor() {
        this._entries = new Map();
        this._dismissed = new Set();
    }

    // Takes everything the source currently knows. A running download that is no
    // longer listed was cancelled; one that ended is kept until it was displayed.
    update(downloads, now) {
        const listed = new Set(downloads.map(({id}) => id));
        for (const [id, entry] of this._entries) {
            if (listed.has(id) || entry.state !== STATE.RUNNING)
                continue;
            if (entry.retrying)
                entry.missingAt ??= now;
            else
                this._entries.delete(id);
        }
        for (const id of this._dismissed) {
            if (!listed.has(id))
                this._dismissed.delete(id);
        }
        for (const download of downloads) {
            const old = this._entries.get(download.id);
            if (download.state !== STATE.FAILED)
                this._dismissed.delete(download.id);
            else if (this._dismissed.has(download.id))
                continue;
            if (download.state === STATE.DONE && (!old?.shown || old.hidden)) {
                this._entries.delete(download.id);
                continue;
            }
            // A result carries no measurement of its own.
            const total = download.total ?? old?.total ?? null;
            this._entries.set(download.id, {
                ...download,
                total,
                received: download.state === STATE.DONE ? total
                    : download.retrying ? old?.received ?? 0 : download.received,
                since: old?.since ?? now,
                shown: old?.shown ?? false,
                hidden: download.state !== STATE.FAILED && (old?.hidden ?? false),
                endedAt: download.state === STATE.RUNNING ? null : old?.endedAt ?? now,
            });
        }
    }

    // The user cancelled it, so no other attempt is expected.
    giveUp(id) {
        const entry = this._entries.get(id);
        if (entry)
            entry.retrying = false;
    }

    // Takes everything out of sight. The downloads go on, and one that fails comes back.
    hide() {
        for (const [id, entry] of this._entries) {
            if (entry.state === STATE.FAILED)
                this._dismissed.add(id);
            if (entry.state === STATE.RUNNING)
                entry.hidden = true;
            else
                this._entries.delete(id);
        }
    }

    // Returns the downloads to display and when to ask again, or null when only a
    // new update can change the answer.
    view(now) {
        let next = null;
        const later = time => {
            next = Math.min(next ?? time, time);
        };
        for (const [id, {missingAt = null}] of this._entries) {
            if (missingAt === null)
                continue;
            if (now - missingAt >= NEXT_ATTEMPT_WITHIN)
                this._entries.delete(id);
            else
                later(missingAt + NEXT_ATTEMPT_WITHIN);
        }
        const entries = [...this._entries.values()].filter(({hidden}) => !hidden);
        for (const entry of entries) {
            if (entry.state === STATE.FAILED || now - entry.since >= SHOW_AFTER)
                entry.shown = true;
            else if (!entry.shown)
                later(entry.since + SHOW_AFTER);
        }
        const running = entries.filter(({state}) => state === STATE.RUNNING);
        const done = entries.filter(({state}) => state === STATE.DONE);
        if (running.length === 0 && done.length > 0) {
            const end = Math.max(...entries.map(({endedAt}) => endedAt)) + DONE_FOR;
            if (now >= end)
                done.forEach(({id}) => this._entries.delete(id));
            else
                later(end);
        }
        return {rows: entries.filter(({id, shown}) => shown && this._entries.has(id)), next};
    }
}

// Overall fraction, or null when any size is unknown.
export function fraction(rows) {
    const measured = rows.filter(({state}) => state !== STATE.FAILED);
    if (measured.length === 0 || measured.some(({total}) => !total))
        return null;
    const sum = key => measured.reduce((value, row) => value + row[key], 0);
    return Math.min(sum('received') / sum('total'), 1);
}
