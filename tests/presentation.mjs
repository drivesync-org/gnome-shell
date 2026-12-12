import assert from 'node:assert/strict';
import {present, disconnected} from '../provider/presentation.js';
const account = {id:'a', health:'healthy', label:'Private', state:'checking', convergence:'checking'};
const raw = {health:'healthy', accounts:[account], details_shared:false};
assert.equal(present(raw).health,'synced');
assert.equal(present(raw).accounts[0].health,'synced');
assert.equal(present(raw).accounts[0].label,'Account 1');
assert.equal(present({...raw,details_shared:true}).accounts[0].label,'Private');
for (const kind of ['sync.check-local','sync.check-remote','sync.analyze','sync.verify','sync.recover'])
    assert.equal(present({...raw,featured:{kind,state:'running'}}).syncing,false);
for (const kind of ['sync.download','sync.upload','sync.move','sync.rename','sync.trash','sync.create-folder','sync.project-shortcut'])
    assert.equal(present({...raw,featured:{kind,state:'running'}}).state,'syncing');
assert.equal(present({...raw,featured:{kind:'sync.download',state:'completed'}}).syncing,false);
for (const [wire, ui] of [['healthy','synced'],['checking','checking'],['pending','pending'],['needs-attention','error'],['future','unknown'],[undefined,'unknown']]) {
    const result = present({health:wire,accounts:[{...account,health:wire}]});
    assert.equal(result.health,ui);
    assert.equal(result.accounts[0].health,ui);
}
assert.equal(present({...raw,health:'pending',featured:{kind:'sync.upload',state:'running'}}).state,'pending');
assert.equal(present({...raw,health:'needs-attention',featured:{kind:'sync.upload',state:'running'}}).state,'error');
assert.equal(present({state:'synced',accounts:[{state:'synced'}]}).health,'unknown');
assert.equal(present({health:'healthy',accounts:[{health:'needs-attention'}]}).health,'synced');
assert.equal(disconnected().accounts.length,0);
assert.equal('file' in present(raw),false);
console.log('Presentation tests passed');

// Follow the user-visible operation sequence through startup and recovery.
const sequence = [
    [{health:'checking'}, 'checking', 'Verifying synchronization'],
    [{health:'checking', featured:{kind:'sync.download', state:'running'}}, 'syncing', 'Synchronizing'],
    [{health:'healthy', featured:{kind:'sync.upload', state:'running'}}, 'syncing', 'Synchronizing'],
    [{health:'pending', featured:{kind:'sync.upload', state:'running'}}, 'pending', 'Synchronization pending'],
    [{health:'needs-attention'}, 'error', 'Attention required'],
    [{health:'checking'}, 'checking', 'Verifying synchronization'],
    [{health:'healthy'}, 'synced', 'Synchronized'],
];
for (const [snapshot, state, message] of sequence) {
    const result = present({...raw, ...snapshot});
    assert.equal(result.state, state);
    assert.equal(result.message, message);
}
const checking = present({health:'checking', accounts:[{health:'checking'}]});
assert.equal(checking.accounts[0].health, 'checking');
assert.equal(present({...raw, accounts:[{...account, actions:[{kind:'sync.download', state:'running'}]}]}).message, 'Synchronizing');
assert.equal(present({...raw, featured:{kind:'sync.download', state:'completed'}}).message, 'Synchronized');
console.log('Operation transition tests passed');
