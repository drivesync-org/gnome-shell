import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {TransferList} from '../downloads/transferList.js';

const NAME = 'com.rtosta.DriveSync.Desktop';
const PATH = '/com/rtosta/DriveSync/Desktop';
const IFACE = 'com.rtosta.DriveSync.Transfers1';
const PROPS = 'org.freedesktop.DBus.Properties';

// Follows the file transfers of the running DriveSync service. A version without
// this interface has nothing to show. onChange receives a list for the island.
export class TransfersProvider {
    constructor({automatic, onChange}) {
        this._automatic = automatic;
        this._onChange = onChange;
        this._generation = 0;
        this._watch = Gio.bus_watch_name(Gio.BusType.SESSION, NAME,
            Gio.BusNameWatcherFlags.NONE,
            (bus, _name, owner) => this._appeared(bus, owner),
            () => this._reset());
    }

    _reset() {
        ++this._generation;
        this._cancellable?.cancel();
        this._cancellable = null;
        if (this._signal)
            this._bus.signal_unsubscribe(this._signal);
        this._signal = 0;
        this._bus = null;
        this._owner = null;
        this._list = new TransferList(this._automatic);
        this._onChange([]);
    }

    _appeared(bus, owner) {
        this._reset();
        const generation = this._generation;
        this._bus = bus;
        this._owner = owner;
        this._cancellable = new Gio.Cancellable();
        let ready = false;
        let pending = null;
        this._signal = bus.signal_subscribe(owner, PROPS, 'PropertiesChanged',
            PATH, IFACE, Gio.DBusSignalFlags.NONE,
            (_bus, _sender, _path, _iface, _signal, parameters) => {
                const [, {Transfers: transfers}] = parameters.recursiveUnpack();
                if (generation !== this._generation || !transfers)
                    return;
                if (ready)
                    this._onChange(this._list.update(transfers));
                else
                    pending = transfers;
            });
        bus.call(owner, PATH, PROPS, 'GetAll', new GLib.Variant('(s)', [IFACE]),
            new GLib.VariantType('(a{sv})'), Gio.DBusCallFlags.NO_AUTO_START,
            5000, this._cancellable, (connection, result) => {
                let properties;
                try {
                    [properties] = connection.call_finish(result).recursiveUnpack();
                } catch {
                    return;
                }
                if (generation !== this._generation || properties.ApiVersion !== 0)
                    return;
                ready = true;
                // A signal may be newer than the initial reply.
                this._onChange(this._list.update(pending ?? properties.Transfers));
            });
    }

    // The transfer leaves the list when DriveSync has stopped it.
    cancel(id) {
        this._bus?.call(this._owner, PATH, IFACE, 'Cancel', new GLib.Variant('(s)', [id]),
            null, Gio.DBusCallFlags.NO_AUTO_START, 5000, this._cancellable,
            (connection, result) => {
                try {
                    connection.call_finish(result);
                } catch (error) {
                    if (!error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        console.warn(`DriveSync: could not cancel a download: ${error.message}`);
                }
            });
    }

    dispose() {
        Gio.bus_unwatch_name(this._watch);
        this._onChange = () => {};
        this._reset();
    }
}
