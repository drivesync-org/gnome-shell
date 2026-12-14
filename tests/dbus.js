// Run with dbus-run-session -- gjs -m tests/dbus.js.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {DbusProvider} from '../provider/dbusProvider.js';

const NAME = 'com.rtosta.DriveSync.Desktop';
const PATH = '/com/rtosta/DriveSync/Desktop';
const IFACE = 'com.rtosta.DriveSync.Indicator1';
const xml = `<node><interface name="${IFACE}"><property name="ApiVersion" type="u" access="read"/><property name="Presentation" type="a{sv}" access="read"/></interface></node>`;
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
let title = 'Synchronized';
let apiVersion = 0;
let shared = true;
let cards = true;
const card = text => ({title: new GLib.Variant('s', text),
    description: new GLib.Variant('s', `${text}.`),
    icon: new GLib.Variant('s', 'object-select-symbolic'), tone: new GLib.Variant('s', 'success')});
function snapshot() {
    return {panel_icon: new GLib.Variant('s', 'drivesync-synced-symbolic'), revision: new GLib.Variant('t', revision), health: new GLib.Variant('s', 'healthy'),
        details_shared: new GLib.Variant('b', shared),
        ...(cards ? {home_card: new GLib.Variant('a{sv}', card(title)),
            account_cards: new GLib.Variant('aa{sv}', [
                {id: new GLib.Variant('s', 'test'),
                    name: new GLib.Variant('s', shared ? 'Test account' : 'Account 1'),
                    ...card(title)},
                {id: new GLib.Variant('s', 'second'), name: new GLib.Variant('s', 'Account 2'),
                    provider_name: new GLib.Variant('s', 'Google Drive'), ...card(title)}])} : {})};
}
const bus = Gio.bus_get_sync(Gio.BusType.SESSION, null);
const object = Gio.DBusExportedObject.wrapJSObject(xml, {get ApiVersion() { return apiVersion; }, get Presentation() { return snapshot(); }});
object.export(bus, PATH);
let name = Gio.bus_own_name_on_connection(bus, NAME, Gio.BusNameOwnerFlags.NONE, null, null);
const emit = () => object.emit_property_changed('Presentation', new GLib.Variant('a{sv}', snapshot()));
try {
    await until(() => latest?.home.title === 'Synchronized');
    assert(latest.availability === 'available', 'Available snapshot');
    assert(latest.accounts.length === 2, 'Every account card');
    assert(latest.accounts[0].name === 'Test account', 'Shared account name');
    assert(latest.accounts[1].provider === 'Google Drive', 'Provider name');
    revision = 51; shared = false; title = 'Attention required';
    emit();
    await until(() => latest.accounts[0]?.name === 'Account 1');
    assert(latest.home.title === 'Attention required', 'Live card update');
    // Old snapshots must not replace newer information.
    revision = 49; title = 'Stale';
    emit();
    await delay(150);
    assert(latest.home.title === 'Attention required', 'Stale revision rejected');
    // A producer without cards is incompatible and exposes no accounts.
    revision = 52; cards = false;
    emit();
    await until(() => latest.availability === 'incompatible');
    assert(latest.accounts.length === 0, 'Incompatible snapshot clears accounts');
    revision = 53; cards = true; title = 'Synchronized';
    emit();
    await until(() => latest.availability === 'available');
    Gio.bus_unown_name(name); name = 0;
    await until(() => latest.availability === 'unavailable');
    assert(latest.accounts.length === 0, 'Owner loss clears details');
    revision = 1; title = 'Verifying synchronization';
    name = Gio.bus_own_name_on_connection(bus, NAME, Gio.BusNameOwnerFlags.NONE, null, null);
    await until(() => latest.home.title === 'Verifying synchronization');
    Gio.bus_unown_name(name); name = 0;
    await until(() => latest.availability === 'unavailable');
    apiVersion = 1;
    name = Gio.bus_own_name_on_connection(bus, NAME, Gio.BusNameOwnerFlags.NONE, null, null);
    await until(() => latest.availability === 'incompatible');
    print('D-Bus cards, privacy, stale revision, incompatibility, owner loss and restart tests passed');
} finally {
    if (name) Gio.bus_unown_name(name);
    object.unexport(); provider.dispose();
}
