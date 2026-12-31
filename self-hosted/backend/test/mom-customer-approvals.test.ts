import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {prepareSitesMom} from '../src/sites-mom.js';

test('MOM supports multiple customer approval blocks while legacy data and optional signature images remain valid',()=>{
  const fields={purpose:'Synthetic meeting',date:'2027-06-01',numberMode:'Manual',number:'QA-NOTULEN',approval:'Tampilkan',
    approvalLabel:'Legacy approval',approver1:'Legacy first',approver2:'Legacy second',address:'Legacy address',signDate:'2027-06-01'};
  const legacy={fields,followups:[],signatures:{approver1:''}};
  assert.deepEqual(prepareSitesMom(legacy,false),fields);
  const entryId=randomUUID();
  const customerApprovals=[{id:'legacy',label:'Legacy approval',approver1:'Legacy first',approver2:'Legacy second'},
    {id:entryId,label:'Second approval',approver1:'Second first',approver2:'Second second'}];
  const signatures={approver1:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=',
    ['customerApproval:'+entryId+':2']:''};
  const modern={...legacy,fields:{...fields,momLayout:'modern'},customerApprovals,signatures};
  const prepared=prepareSitesMom(modern,true);
  assert.equal(prepared.issued,'true');
  assert.equal(prepared.momLayout,'modern');
  assert.equal(prepared.address,fields.address);
  assert.deepEqual(modern.customerApprovals,customerApprovals);
  assert.deepEqual(modern.signatures,signatures);
  assert.throws(()=>prepareSitesMom({...modern,customerApprovals:[customerApprovals[0],customerApprovals[0]]},false));
  assert.throws(()=>prepareSitesMom({...modern,customerApprovals:[{...customerApprovals[1],id:'invalid'}]},false));
  assert.throws(()=>prepareSitesMom({...modern,signatures:{['customerApproval:'+entryId+':1']:'invalid raster'}},false));
  assert.doesNotThrow(()=>prepareSitesMom({...modern,customerApprovals:[]},true));
});
