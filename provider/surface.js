import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const NAME = 'com.rtosta.DriveSync.Desktop';
const PATH = '/com/rtosta/DriveSync/Desktop';
const PROPS = 'org.freedesktop.DBus.Properties';

// Follows one list published by the running DriveSync service and declares that it is
// shown here, so that DriveSync does not send notifications about the same things. The
// declaration ends with dispose() or when the Shell leaves the bus. A version without
// the interface has nothing to show and keeps its notifications.
export class Surface {
    // onChange receives the list, and onReset tells that its owner changed or left.
    constructor({iface, property, onChange, onReset}) {
        this._iface = iface;
        this._property = property;
        this._onChange = onChange;
        this._onReset = onReset;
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
        this._onReset();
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
            PATH, this._iface, Gio.DBusSignalFlags.NONE,
            (_bus, _sender, _path, _iface, _signal, parameters) => {
                const [, {[this._property]: list}] = parameters.recursiveUnpack();
                if (generation !== this._generation || !list)
                    return;
                if (ready)
                    this._onChange(list);
                else
                    pending = list;
            });
        bus.call(owner, PATH, PROPS, 'GetAll', new GLib.Variant('(s)', [this._iface]),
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
                this._onChange(pending ?? properties[this._property]);
                // Only what was displayed without an error replaces the notifications.
                this._present(true);
            });
    }

    // Versions without this method keep their notifications.
    _present(active) {
        this._bus?.call(this._owner, PATH, this._iface, 'Present',
            new GLib.Variant('(b)', [active]), null, Gio.DBusCallFlags.NO_AUTO_START,
            5000, null, (connection, result) => {
                try {
                    connection.call_finish(result);
                } catch {}
            });
    }

    // onDone receives the unpacked reply, or null when the call failed.
    call(method, parameters, onDone = () => {}) {
        if (!this._bus) {
            onDone(null);
            return;
        }
        this._bus.call(this._owner, PATH, this._iface, method, parameters,
            null, Gio.DBusCallFlags.NO_AUTO_START, 5000, this._cancellable,
            (connection, result) => {
                let reply = null;
                try {
                    reply = connection.call_finish(result).recursiveUnpack();
                } catch (error) {
                    if (error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        return;
                    console.warn(`DriveSync: ${method} failed: ${error.message}`);
                }
                onDone(reply);
            });
    }

    dispose() {
        Gio.bus_unwatch_name(this._watch);
        this._present(false);
        this._onChange = () => {};
        this._onReset = () => {};
        this._reset();
    }
}
