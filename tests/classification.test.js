import test from 'node:test';
import assert from 'node:assert/strict';
import {suggest,months} from '../src/classification.js';
test('Review uses commercial history, ignores cleaning status and bounds overrides',()=>{
 assert.equal(suggest({lead_status:'cleaned'})[0],'long_term');
 assert.equal(suggest({history:'Existing client'})[0],'client');
 assert.equal(suggest({notes:'Do not contact, proposal sent'})[0],'dormant');
 assert.equal(suggest({relationship:'Investor'})[0],'investor');
 assert.equal(suggest({history:'not interested'})[0],'long_term');
 assert.equal(suggest({status:'warm lead'})[0],'warm');
 assert.equal(months('long-term: 8 months, warm 2 months','long'),'8');
 assert.equal(months('long term 8 months, warm 2 months','warm'),'2');
 assert.equal(months('warm 121 months','warm'),'');
});
