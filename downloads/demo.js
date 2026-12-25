// Simulated downloads for trying the island in the Devel extension.
import GLib from 'gi://GLib';
import {STATE} from './batch.js';

const TICK = 100;
const MB = 1000 * 1000;

// Seconds are how long each download takes; failAt is a fraction.
const SCENARIOS = {
    single: [{name: 'Budget 2026.xlsx', size: 48 * MB, seconds: 9}],
    several: [
        {name: 'Vacation in Salvador - full video.mp4', size: 420 * MB, seconds: 14},
        {name: 'Presentation.odp', size: 36 * MB, seconds: 6},
        {name: 'Photos.zip', size: 150 * MB, seconds: 10},
    ],
    failure: [{name: 'Contract.pdf', size: 24 * MB, seconds: 8, failAt: 0.6}],
};

export class DownloadDemo {
    constructor(publish) {
        this._publish = publish;
        this._downloads = [];
        this._sequence = 0;
        this._timer = 0;
    }

    start(scenario) {
        for (const {name, size, seconds, failAt = null} of SCENARIOS[scenario]) {
            const id = `demo-${++this._sequence}`;
            this._downloads.push({
                id, transfer: id, name, upload: false, cancellable: true, state: STATE.RUNNING,
                received: 0, total: size, step: size * TICK / (seconds * 1000), failAt,
            });
        }
        this._timer ||= GLib.timeout_add(GLib.PRIORITY_DEFAULT, TICK, () => this._tick());
        this._publish(this._downloads);
    }

    cancel(id) {
        this._downloads = this._downloads.filter(download => download.id !== id);
        this._publish(this._downloads);
    }

    _tick() {
        for (const download of this._downloads) {
            download.received = Math.min(download.received + download.step, download.total);
            if (download.failAt !== null && download.received >= download.total * download.failAt)
                download.state = STATE.FAILED;
            else if (download.received === download.total)
                download.state = STATE.DONE;
        }
        this._publish(this._downloads);
        // The island keeps what ended for as long as it is worth showing.
        this._downloads = this._downloads.filter(({state}) => state === STATE.RUNNING);
        if (this._downloads.length > 0)
            return GLib.SOURCE_CONTINUE;
        this._timer = 0;
        return GLib.SOURCE_REMOVE;
    }

    dispose() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
    }
}
