// Run with dbus-run-session -- gjs -m tests/dbus.js.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {DbusProvider} from '../provider/dbusProvider.js';
import {DeletionsProvider} from '../provider/deletions.js';
import {TransfersProvider} from '../provider/transfers.js';

const NAME = 'com.rtosta.DriveSync.Desktop';
const PATH = '/com/rtosta/DriveSync/Desktop';
const IFACE = 'com.rtosta.DriveSync.Indicator1';
const xml = `<node><interface name="${IFACE}"><property name="ApiVersion" type="u" access="read"/><property name="Presentation" type="a{sv}" access="read"/></interface></node>`;
const transfersXml = `<node><interface name="com.rtosta.DriveSync.Transfers1"><property name="ApiVersion" type="u" access="read"/><property name="Transfers" type="aa{sv}" access="read"/><method name="Cancel"><arg type="s" direction="in"/><arg type="b" direction="out"/></method><method name="Present"><arg type="b" direction="in"/></method></interface></node>`;
const deletionsXml = `<node><interface name="com.rtosta.DriveSync.Deletions1"><property name="ApiVersion" type="u" access="read"/><property name="Reviews" type="aa{sv}" access="read"/><method name="Answer"><arg type="s" direction="in"/><arg type="b" direction="in"/><arg type="b" direction="out"/></method><method name="Present"><arg type="b" direction="in"/></method></interface></node>`;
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
    Gio.bus_unown_name(name); name = 0;

    // A DriveSync without the transfers interface shows nothing and causes no error.
    let listed = null;
    const transfers = new TransfersProvider({automatic: false, onChange: list => { listed = list; }});
    name = Gio.bus_own_name_on_connection(bus, NAME, Gio.BusNameOwnerFlags.NONE, null, null);
    await delay(300);
    assert(listed.length === 0, 'No transfers from an older DriveSync');
    Gio.bus_unown_name(name); name = 0;

    let active = ['1', '2'];
    const variant = () => new GLib.Variant('aa{sv}', active.map(id => ({
        id: new GLib.Variant('s', id), direction: new GLib.Variant('s', 'download'),
        state: new GLib.Variant('s', 'running'), requested: new GLib.Variant('b', true),
        cancellable: new GLib.Variant('b', true), completed: new GLib.Variant('t', 5)})));
    let present = [];
    const service = Gio.DBusExportedObject.wrapJSObject(transfersXml, {
        ApiVersion: 0,
        get Transfers() { return variant().deepUnpack(); },
        Cancel(id) {
            active = active.filter(other => other !== id);
            service.emit_property_changed('Transfers', variant());
            return true;
        },
        Present(value) { present.push(value); },
    });
    service.export(bus, PATH);
    name = Gio.bus_own_name_on_connection(bus, NAME, Gio.BusNameOwnerFlags.NONE, null, null);
    await until(() => listed.length === 2);
    await until(() => present.length === 1);
    assert(present[0], 'The surface is declared once it shows the transfers');
    assert(listed[0].received === 5 && listed[0].name === null, 'Measurement without a name');
    transfers.cancel('1');
    await until(() => listed.length === 1 && listed[0].transfer === '2');
    Gio.bus_unown_name(name); name = 0;
    await until(() => listed.length === 0);
    name = Gio.bus_own_name_on_connection(bus, NAME, Gio.BusNameOwnerFlags.NONE, null, null);
    await until(() => present.length === 2);
    assert(present[1], 'A restarted DriveSync is told again');
    transfers.dispose();
    await until(() => present.length === 3);
    assert(!present[2], 'Turning the surface off returns the notifications');
    service.unexport();

    // Deletions: what is not shared stays unknown, and an answer names one review.
    present = [];
    const answers = [];
    let reviews = [];
    const deletionService = Gio.DBusExportedObject.wrapJSObject(deletionsXml, {
        ApiVersion: 0,
        get Reviews() {
            return [{
                id: new GLib.Variant('s', '7'), target: new GLib.Variant('s', 'remote'),
                provider_name: new GLib.Variant('s', 'Dropbox'), count: new GLib.Variant('u', 1),
                items: new GLib.Variant('a(sb)', [['Drafts', true]]),
            }, {
                id: new GLib.Variant('s', '8'), target: new GLib.Variant('s', 'computer'),
                provider_name: new GLib.Variant('s', 'Dropbox'), count: new GLib.Variant('u', 3),
            }];
        },
        Answer(id, trash) {
            answers.push([id, trash]);
            return id === '7';
        },
        Present(value) { present.push(value); },
    });
    deletionService.export(bus, PATH);
    const deletions = new DeletionsProvider({onChange: list => { reviews = list; }});
    await until(() => reviews.length === 2 && present.length === 1);
    assert(reviews[0].remote && reviews[0].items[0].folder && reviews[0].items[0].name === 'Drafts', 'Shared names');
    assert(!reviews[1].remote && reviews[1].items.length === 0 && reviews[1].account === null, 'Private names');
    const accepted = [];
    deletions.answer('7', true, value => accepted.push(value));
    await until(() => accepted.length === 1);
    deletions.answer('8', false, value => accepted.push(value));
    await until(() => accepted.length === 2);
    assert(accepted[0] && !accepted[1], 'Only an accepted answer counts');
    assert(JSON.stringify(answers) === '[["7",true],["8",false]]', 'Answers as given');
    Gio.bus_unown_name(name); name = 0;
    await until(() => reviews.length === 0);
    deletions.dispose();
    deletionService.unexport();
    print('D-Bus cards, privacy, stale revision, incompatibility, owner loss, restart, transfer and deletion tests passed');
} finally {
    if (name) Gio.bus_unown_name(name);
    object.unexport(); provider.dispose();
}
