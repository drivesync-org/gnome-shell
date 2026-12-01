import assert from 'node:assert/strict';
import {present, disconnected} from '../provider/presentation.js';
const raw = {state:'unavailable', active_accounts:2, attention_accounts:2,
    details_shared:false, featured:{id:'a',kind:'sync.download',file_name:'private',
        current_step:{progress:{kind:'determined',completed:625,total:868,unit:'files'}}},
    accounts:[{label:'private',featured:{id:'a'}}]};
assert.equal(present(raw).state,'error');
assert.equal(present(raw).progress,72);
assert.equal(present(raw).file,null);
assert.equal(present(raw).account,null);
assert.equal(present(raw).activeAccounts,2);
assert.equal(present(raw).progressMode,'determined');
assert.equal(present({...raw,details_shared:true}).file,'private');
assert.equal(present({state:'future'}).state,'paused');
assert.equal(present({state:'synced'}).progress,null);
assert.equal(present({featured:{progress:{kind:'partial',completed:50,unit:'pages-requested'}}}).quantity,'50 pages requested');
assert.equal(disconnected().file,null);
assert.equal(present({featured:{state:'running',progress:{kind:'partial',completed:50,unit:'pages-requested'}}}).progressMode,'indeterminate');
assert.equal(present({featured:{state:'waiting',progress:{kind:'indeterminate'}}}).progressMode,'none');
console.log('Presentation tests passed');
