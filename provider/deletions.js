import GLib from 'gi://GLib';
import {Surface} from './surface.js';

// Follows the deletions that wait for the user. onChange receives a list of
// {id, remote, provider, count, items, account}. items are {name, folder}; it is empty and
// account is null while the user does not share these details.
export class DeletionsProvider {
    constructor({onChange}) {
        this._surface = new Surface({
            iface: 'com.rtosta.DriveSync.Deletions1',
            property: 'Reviews',
            onChange: reviews => onChange(reviews.map(review => ({
                id: review.id,
                remote: review.target === 'remote',
                provider: review.provider_name,
                count: review.count,
                items: (review.items ?? []).map(([name, folder]) => ({name, folder})),
                account: review.account_name ?? null,
            }))),
            onReset: () => onChange([]),
        });
    }

    // onDone receives whether DriveSync accepted the answer for all the items.
    answer(id, trash, onDone) {
        this._surface.call('Answer', new GLib.Variant('(sb)', [id, trash]),
            reply => onDone(reply?.[0] === true));
    }

    dispose() {
        this._surface.dispose();
    }
}
