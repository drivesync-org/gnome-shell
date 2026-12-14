import assert from 'node:assert/strict';
import {parse, unavailable, incompatible, AVAILABILITY} from '../provider/snapshot.js';

const card = (title, icon = 'object-select-symbolic', tone = 'success') =>
    ({title, description: `${title} description`, icon, tone});
const account = (id, name, extra = {}) =>
    ({id, name, provider_name: 'Google Drive', ...card('Synchronized'), ...extra});
const raw = {panel_icon: 'drivesync-synced-symbolic', health: 'healthy', state: 'synced', home_card: card('Synchronized'),
    account_cards: [account('a', 'Account 1'), account('b', 'Work')]};

// Cards are rendered exactly as published, in published order.
const snapshot = parse(raw);
assert.equal(snapshot.availability, AVAILABILITY.AVAILABLE);
assert.equal(snapshot.panelIcon, 'drivesync-synced-symbolic');
assert.deepEqual(snapshot.home, card('Synchronized'));
assert.deepEqual(snapshot.accounts.map(a => a.name), ['Account 1', 'Work']);
assert.equal(snapshot.accounts[0].provider, 'Google Drive');
assert.equal(snapshot.accounts[0].description, 'Synchronized description');

// Status keys never influence presentation: only the published card does.
for (const health of ['healthy', 'checking', 'pending', 'needs-attention', 'future', undefined]) {
    const result = parse({...raw, health, state: 'syncing',
        featured: {kind: 'sync.upload', state: 'running'}});
    assert.deepEqual(result.home, snapshot.home);
}
const paused = parse({...raw, home_card: card('Synchronization paused', 'media-playback-pause-symbolic', 'neutral')});
assert.equal(paused.home.icon, 'media-playback-pause-symbolic');
const translated = parse({...raw, home_card: card('Sincronizado'),
    account_cards: [account('a', 'Conta 1', card('Atenção necessária', 'dialog-warning-symbolic', 'warning'))]});
assert.equal(translated.home.title, 'Sincronizado');
assert.equal(translated.accounts[0].title, 'Atenção necessária');
assert.equal(translated.accounts[0].tone, 'warning');

// Optional and unknown values.
assert.equal(parse({...raw, account_cards: [account('a', 'A', {provider_name: undefined})]}).accounts[0].provider, null);
assert.equal(parse({...raw, home_card: {...card('X'), tone: 'future'}}).home.tone, 'neutral');
assert.equal(parse({...raw, account_cards: []}).accounts.length, 0);

// Missing or malformed cards are incompatible, never reinterpreted locally.
for (const invalid of [null, {}, {health: 'healthy', accounts: []},
    {...raw, panel_icon: '../../etc/icon'}, {...raw, panel_icon: undefined},
    {...raw, home_card: undefined}, {...raw, account_cards: undefined},
    {...raw, home_card: {...card('X'), icon: '../../etc/icon'}},
    {...raw, home_card: {...card('X'), title: ' '}},
    {...raw, home_card: {...card('X'), description: 1}},
    {...raw, account_cards: [account('', 'A')]},
    {...raw, account_cards: [account('a', '')]},
    {...raw, account_cards: [account('a', 'A'), 'invalid']}])
    assert.equal(parse(invalid), null);

for (const fallback of [unavailable(), incompatible()]) {
    assert.equal(fallback.accounts.length, 0);
    assert.equal(fallback.home.tone, 'neutral');
}
assert.equal(unavailable().availability, AVAILABILITY.UNAVAILABLE);
assert.equal(unavailable().home.title, 'DriveSync unavailable');
assert.equal(incompatible().availability, AVAILABILITY.INCOMPATIBLE);
console.log('Snapshot validation tests passed');
