import GLib from 'gi://GLib';
import {TransferList} from '../downloads/transferList.js';
import {Surface} from './surface.js';

// Follows the file transfers of DriveSync. onChange receives a list for the island.
export class TransfersProvider {
    constructor({automatic, onChange}) {
        let list = null;
        this._surface = new Surface({
            iface: 'com.rtosta.DriveSync.Transfers1',
            property: 'Transfers',
            onChange: transfers => onChange(list.update(transfers)),
            onReset: () => {
                list = new TransferList(automatic);
                onChange([]);
            },
        });
    }

    // The transfer leaves the list when DriveSync has stopped it.
    cancel(id) {
        this._surface.call('Cancel', new GLib.Variant('(s)', [id]));
    }

    dispose() {
        this._surface.dispose();
    }
}
