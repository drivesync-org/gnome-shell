import assert from 'node:assert/strict';
import {present, disconnected} from '../provider/presentation.js';
const download = {id:'a',kind:'sync.download',state:'running',file_name:'private',
    current_step:{kind:'step.transfer',state:'running',progress:{kind:'determined',completed:625,total:868,unit:'bytes-received'}}};
const raw = {state:'unavailable',active_accounts:2,attention_accounts:2,details_shared:false,
    featured:download,accounts:[{state:'unavailable',label:'private',featured:download}]};
assert.equal(present(raw).state,'downloading');
assert.equal(present(raw).progress,72);
assert.equal(present(raw).file,null);
assert.equal(present({...raw,details_shared:true}).file,'private');
assert.equal(present({...raw,accounts:[{attention:{failures:1}}]}).message,'Attention required');
assert.equal(present({...raw,accounts:[{attention:{failures:1}}]}).progressMode,'none');
assert.equal(present({state:'unavailable',accounts:[{state:'unavailable',convergence:'cannot-confirm'}]}).message,'Synchronization not confirmed');
assert.equal(present({state:'unavailable',accounts:[{state:'unavailable',actions:[{kind:'sync.check-remote',state:'running'}]}]}).progressMode,'indeterminate');
assert.equal(present({state:'unavailable',accounts:[{convergence:'pending'}]}).message,'Waiting');
assert.equal(present({state:'unverified',featured:{...download,state:'completed'}}).progressMode,'none');
assert.equal(present({state:'synced'}).progress,100);
assert.equal(present({state:'initializing',featured:download}).message,'Initializing');
assert.equal(present({state:'future'}).state,'paused');
assert.equal(disconnected().file,null);
console.log('Presentation tests passed');
