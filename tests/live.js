// Observe the production Flatpak without reading private application storage.
import GLib from 'gi://GLib';
import {DbusProvider} from '../provider/dbusProvider.js';
const loop = new GLib.MainLoop(null, false);
const provider = new DbusProvider();
let connected = false;
let lost = false;
let previous;
provider.subscribe(value => {
    if (value.availability !== previous) {
        print(`availability=${value.availability} accounts=${value.accounts.length}`);
        previous = value.availability;
    }
    if (value.availability === 'available') {
        if (connected && lost) { print('RECONNECTED'); provider.dispose(); loop.quit(); }
        else if (!connected) { connected = true; print('CONNECTED'); }
    } else if (connected && value.availability === 'unavailable') {
        if (value.accounts.length) throw new Error('Stale account details');
        lost = true; print('DISCONNECTED');
    }
});
GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 60, () => {
    printerr('Lifecycle test timed out'); provider.dispose(); loop.quit();
    return GLib.SOURCE_REMOVE;
});
loop.run();
if (!connected || !lost || previous !== 'available') throw new Error('Incomplete lifecycle');
