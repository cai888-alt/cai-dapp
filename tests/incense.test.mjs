import test from 'node:test';
import assert from 'node:assert/strict';
import { incenseRemaining, incenseTimeLabel, INCENSE_SECONDS } from '../frontend/incense-clock.js';
import { findParticipationBlock } from '../dapp/incense.js';

test('incense crosses Beijing midnight, expires at exactly 24h and restarts only from a new participation timestamp',()=>{
  const lit=Date.parse('2026-12-03T23:50:00+08:00')/1000;
  assert.equal(incenseRemaining(lit,lit),86400);
  assert.equal(incenseRemaining(lit,Date.parse('2026-12-04T00:00:00+08:00')/1000),85800);
  assert.equal(incenseRemaining(lit,lit+86400-1),1);
  assert.equal(incenseRemaining(lit,lit+86400),0);
  const again=lit+3600;
  assert.equal(incenseRemaining(again,again),INCENSE_SECONDS);
  assert.equal(incenseRemaining(again,lit+86400),3600);
  assert.equal(incenseRemaining(0,lit),0);
  assert.equal(incenseRemaining(undefined,lit),0);
  assert.equal(incenseTimeLabel(85800),'23:50:00');
});
test('cold recovery finds the first qualifying block, not a later duplicate payment or refresh',async()=>{
  const first=123456;let reads=0;
  const options={latestBlock:150000,participatedAt:async block=>{reads++;return block>=first;},blockAt:async number=>({number,timestamp:1000000+number})};
  assert.equal((await findParticipationBlock(options)).number,first);
  assert(reads<25,'bounded logarithmic reads');
  assert.equal((await findParticipationBlock({...options,hint:first+10})).number,first,'forged or duplicate-payment hints do not move ignition later');
  assert.equal((await findParticipationBlock({...options,hint:first-10})).number,first,'a hint before participation is not accepted');
  reads=0;assert.equal((await findParticipationBlock({...options,hint:first})).number,first);assert.equal(reads,2);
  await assert.rejects(findParticipationBlock({...options,participatedAt:async()=>false}),/Participation not present/);
});
