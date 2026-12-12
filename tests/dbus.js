// Run with dbus-run-session -- gjs -m tests/dbus.js.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {DbusProvider} from '../provider/dbusProvider.js';

const NAME = 'com.rtosta.DriveSync.Desktop';
const PATH = '/com/rtosta/DriveSync/Desktop';
const IFACE = 'com.rtosta.DriveSync.Desktop1';
const xml = `<node><interface name="${IFACE}"><property name="ApiVersion" type="u" access="read"/><property name="Snapshot" type="a{sv}" access="read"/></interface></node>`;
const delay = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { resolve(); return GLib.SOURCE_REMOVE; }));
function assert(condition, message) { if (!condition) throw new Error(message); }
const provider = new DbusProvider();
let latest;
provider.subscribe(value => { latest = value; });
async function until(predicate) {
    for (let i = 0; i < 100; ++i) {
        if (predicate()) return;
        await delay(50);
    }
    throw new Error('Timed out waiting for provider');
}
let revision = 50;
let health = 'healthy';
let apiVersion = 0;
let shared = true;
function snapshot() {
    return {revision: new GLib.Variant('t', revision), health: new GLib.Variant('s', health),
        details_shared: new GLib.Variant('b', shared),
        accounts: new GLib.Variant('aa{sv}', [{id: new GLib.Variant('s', 'test'), health: new GLib.Variant('s', health),
            ...(shared ? {label: new GLib.Variant('s', 'Test account')} : {})}])};
}
const bus = Gio.bus_get_sync(Gio.BusType.SESSION, null);
const object = Gio.DBusExportedObject.wrapJSObject(xml, {get ApiVersion() { return apiVersion; }, get Snapshot() { return snapshot(); }});
object.export(bus, PATH);
let name = Gio.bus_own_name_on_connection(bus, NAME, Gio.BusNameOwnerFlags.NONE, null, null);
try {
    await until(() => latest?.state === 'synced');
    assert(latest.accounts[0].label === 'Test account', 'Shared account label');
    revision = 51; shared = false;
    object.emit_property_changed('Snapshot', new GLib.Variant('a{sv}', snapshot()));
    await until(() => latest.accounts[0]?.label === 'Account 1');
    // Old snapshots must not replace newer information.
    revision = 49; health = 'needs-attention';
    object.emit_property_changed('Snapshot', new GLib.Variant('a{sv}', snapshot()));
    await delay(150);
    assert(latest.state === 'synced', 'Stale revision rejected');
    Gio.bus_unown_name(name); name = 0;
    await until(() => latest.state === 'disconnected');
    assert(latest.accounts.length === 0, 'Owner loss clears details');
    revision = 1; health = 'checking';
    name = Gio.bus_own_name_on_connection(bus, NAME, Gio.BusNameOwnerFlags.NONE, null, null);
    await until(() => latest.state === 'checking');
    Gio.bus_unown_name(name); name = 0;
    await until(() => latest.state === 'disconnected');
    apiVersion = 1;
    name = Gio.bus_own_name_on_connection(bus, NAME, Gio.BusNameOwnerFlags.NONE, null, null);
    await delay(250);
    assert(latest.state === 'disconnected', 'Incompatible API rejected');
    print('D-Bus API, privacy, stale revision, owner loss and restart tests passed');
} finally {
    if (name) Gio.bus_unown_name(name);
    object.unexport(); provider.dispose();
}
