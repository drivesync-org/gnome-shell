// Exercise the compiled catalog through the same gettext runtime as GNOME Shell.
import Gettext from 'gettext';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import {present, disconnected, stateLabel} from '../provider/presentation.js';

Gettext.setlocale(Gettext.LocaleCategory.ALL, '');
const domain = 'drivesync-gnome-shell';
const root = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent();
Gettext.bindtextdomain(domain, root.get_child('locale').get_path());
const _ = text => Gettext.dgettext(domain, text);
function equal(actual, expected) {
    if (actual !== expected)
        throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
if (GLib.getenv('LANGUAGE') === 'pt_BR') {
    const expected = new Map([
        ['healthy', 'Sincronizado'], ['checking', 'Verificando sincronização'],
        ['pending', 'Sincronização pendente'], ['needs-attention', 'Atenção necessária'],
        ['unknown', 'Estado da sincronização indisponível'],
    ]);
    for (const [health, message] of expected) {
        const snapshot = present({health, accounts: [{health}]}, _);
        equal(snapshot.message, message);
        equal(stateLabel(snapshot.accounts[0].health, _), message);
        equal(snapshot.accounts[0].label, 'Conta 1');
    }
    equal(disconnected(_).message, 'DriveSync indisponível');
    equal(present({health: 'healthy', featured: {kind: 'sync.upload', state: 'running'}}, _).message,
        'Sincronizando');
    equal(_('Open DriveSync'), 'Abrir DriveSync');
    equal(_('Application not found: %s').replace('%s', 'app'), 'Aplicativo não encontrado: app');
} else {
    equal(disconnected(_).message, 'DriveSync unavailable');
    equal(present({health: 'healthy', accounts: [{}]}, _).accounts[0].label, 'Account 1');
    equal(_('Open DriveSync'), 'Open DriveSync');
}
equal(present({health: 'healthy', details_shared: true, accounts: [{label: 'Personal name'}]}, _)
    .accounts[0].label, 'Personal name');
print('Compiled gettext catalog and presentation tests passed');
