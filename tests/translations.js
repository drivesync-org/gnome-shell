// Exercise the compiled catalog through the same gettext runtime as GNOME Shell.
// Synchronization texts are translated by DriveSync; only local fallbacks are here.
import Gettext from 'gettext';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import {unavailable, incompatible, parse} from '../provider/snapshot.js';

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
    equal(unavailable(_).home.title, 'DriveSync indisponível');
    equal(unavailable(_).home.description, 'Abra o DriveSync para conectar.');
    equal(incompatible(_).home.title, 'Versão incompatível do DriveSync');
    equal(incompatible(_).home.description,
        'Atualize o DriveSync e esta extensão para versões compatíveis.');
    equal(_('Open DriveSync'), 'Abrir DriveSync');
    equal(_('Icon Position'), 'Posição do ícone');
    equal(_('Show Accounts on Hover'), 'Mostrar contas ao passar o mouse');
    equal(_('Application not found: %s').replace('%s', 'app'), 'Aplicativo não encontrado: app');
} else {
    equal(unavailable(_).home.title, 'DriveSync unavailable');
    equal(incompatible(_).home.title, 'Incompatible DriveSync version');
    equal(_('Open DriveSync'), 'Open DriveSync');
}
// Published texts are never passed through the extension catalog.
const card = {title: 'Synchronized', description: 'Synchronized.', icon: 'object-select-symbolic', tone: 'success'};
equal(parse({panel_icon: 'drivesync-synced-symbolic', home_card: card, account_cards: [{id: 'a', name: 'Account 1', ...card}]}).home.title,
    'Synchronized');
print('Compiled gettext catalog and fallback tests passed');
