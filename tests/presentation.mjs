import assert from 'node:assert/strict';
import {present, disconnected} from '../provider/presentation.js';
const healthy = {id:'a', configured:true, state:'synced', convergence:'confirmed', label:'Private'};
const raw = {accounts:[healthy], details_shared:false};
assert.equal(present(raw).health,'synced');
assert.equal(present(raw).accounts[0].label,'Account 1');
assert.equal(present({...raw,details_shared:true}).accounts[0].label,'Private');
for (const kind of ['sync.check-local','sync.check-remote','sync.analyze','sync.verify','sync.recover'])
    assert.equal(present({...raw,featured:{kind,state:'running'}}).syncing,false);
for (const kind of ['sync.download','sync.upload','sync.move','sync.rename','sync.trash','sync.create-folder'])
    assert.equal(present({...raw,featured:{kind,state:'running'}}).state,'syncing');
assert.equal(present({...raw,featured:{kind:'sync.download',state:'completed'}}).syncing,false);
assert.equal(present({accounts:[{...healthy,attention:{conflicts:1}}]}).health,'pending');
assert.equal(present({accounts:[healthy,{...healthy,attention:{failures:1}}]}).health,'error');
assert.equal(present({accounts:[{...healthy,state:'checking',convergence:'checking'}]}).health,'error');
assert.equal(present({accounts:[]}).health,'error');
assert.equal(disconnected().accounts.length,0);
assert.equal('file' in present(raw),false);
console.log('Presentation tests passed');
