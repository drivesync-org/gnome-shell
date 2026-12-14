import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {parse, unavailable, incompatible} from './snapshot.js';

const NAME = 'com.rtosta.DriveSync.Desktop';
const PATH = '/com/rtosta/DriveSync/Desktop';
const IFACE = 'com.rtosta.DriveSync.Indicator1';
const PROPS = 'org.freedesktop.DBus.Properties';

// Watch the well-known name, but address requests and signals to its unique owner.
export class DbusProvider {
    constructor(gettext = text => text) {
        this._gettext = gettext;
        this._listeners = new Set();
        this._snapshot = unavailable(this._gettext);
        this._generation = 0;
        this._watch = Gio.bus_watch_name(Gio.BusType.SESSION, NAME,
            Gio.BusNameWatcherFlags.NONE,
            (bus, _name, owner) => this._appeared(bus, owner),
            () => this._reset());
    }

    subscribe(callback) {
        this._listeners.add(callback);
        callback(this._snapshot);
        return () => this._listeners.delete(callback);
    }

    _publish(snapshot) {
        this._snapshot = snapshot;
        for (const callback of this._listeners)
            callback(snapshot);
    }

    _reset(snapshot = unavailable(this._gettext)) {
        ++this._generation;
        this._cancel?.cancel();
        if (this._signal)
            this._bus.signal_unsubscribe(this._signal);
        this._signal = 0;
        this._bus = null;
        this._cancel = null;
        this._revision = null;
        this._publish(snapshot);
    }

    _appeared(bus, owner) {
        this._reset();
        const generation = this._generation;
        this._bus = bus;
        this._cancel = new Gio.Cancellable();
        let ready = false;
        let pending = null;
        const accept = raw => {
            if (generation !== this._generation || !raw)
                return;
            const revision = raw.revision;
            if (!Number.isSafeInteger(revision) || revision < 0 ||
                (this._revision !== null && revision <= this._revision))
                return;
            this._revision = revision;
            this._publish(parse(raw) ?? incompatible(this._gettext));
        };
        this._signal = bus.signal_subscribe(owner, PROPS, 'PropertiesChanged',
            PATH, IFACE, Gio.DBusSignalFlags.NONE,
            (_bus, _sender, _path, _iface, _signal, parameters) => {
                if (generation !== this._generation)
                    return;
                const [, changed, invalidated] = parameters.recursiveUnpack();
                if (invalidated.includes('Presentation')) {
                    this._reset();
                    return;
                }
                const raw = changed.Presentation;
                if (!raw)
                    return;
                if (ready)
                    accept(raw);
                else if (!pending || raw.revision > pending.revision)
                    pending = raw;
            });
        bus.call(owner, PATH, PROPS, 'GetAll', new GLib.Variant('(s)', [IFACE]),
            new GLib.VariantType('(a{sv})'), Gio.DBusCallFlags.NO_AUTO_START,
            5000, this._cancel, (connection, result) => {
                try {
                    const [properties] = connection.call_finish(result).recursiveUnpack();
                    if (generation !== this._generation)
                        return;
                    if (properties.ApiVersion !== 0) {
                        // Stays incompatible until the bus owner changes.
                        this._reset(incompatible(this._gettext));
                        return;
                    }
                    ready = true;
                    // A signal may be newer than the initial reply.
                    accept(pending && pending.revision >= properties.Presentation?.revision
                        ? pending : properties.Presentation);
                    accept(pending);
                    pending = null;
                } catch {
                    if (generation === this._generation)
                        this._reset();
                }
            });
    }

    dispose() {
        if (this._watch)
            Gio.bus_unwatch_name(this._watch);
        this._watch = 0;
        this._listeners.clear();
        this._reset();
    }
}
