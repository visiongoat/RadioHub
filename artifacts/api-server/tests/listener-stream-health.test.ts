import { test, mock, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const candidate = { id: 'one', urls: ['https://example.invalid/original'] };
let result: string, claimed: any, waiting: number;
const calls: any[] = [];
mock.module('../src/postgres-runtime',{namedExports:{getPostgresPool:()=>({waitingCount:waiting})}});
mock.module('../src/utils/logger',{namedExports:{logger:{warn(){}}}});
mock.module('../src/data/postgres-stream-health-store',{namedExports:{PostgresStreamHealthStore:class{
  async claimOne(id:string,now:Date,mode:string){calls.push([id,mode]);return claimed;}
  async complete(c:any,o:any){calls.push(['complete',c.id,o.reason]);}
  async release(c:any){calls.push(['release',c.id]);}
}}});
mock.module('../src/utils/station-stream-probe',{namedExports:{probeStreamAvailability:async(urls:string[])=>{
  calls.push(['probe',urls]);
  if(result==='throws') throw new Error('test');
  return {outcome:result,reason:'audio-sample'};
}}});
let health:typeof import('../src/services/listener-stream-health');
before(async()=>{health=await import('../src/services/listener-stream-health');});
beforeEach(()=>{calls.length=0;result='healthy';claimed=candidate;waiting=0;});
test('listener signals use persisted candidates and only accepted audio can turn the dot green',async()=>{
  await health.verifyListenerStream('one');
  assert.deepEqual(calls,[['one','listener'],['probe',candidate.urls],['complete','one','listener-audio-sample']]);
});
test('failed or ambiguous listener checks never count toward a station exclusion',async()=>{
  for (result of ['failed','inconclusive','throws']) {
    calls.length=0;await health.verifyListenerStream('one');
    assert.deepEqual(calls,[['one','listener'],['probe',candidate.urls],['release','one']]);
  }
});
test('no work for blocked, busy or missing candidates or when foreground requests are waiting',async()=>{
  for (claimed of ['blocked','busy','missing']) {
    calls.length=0;await health.verifyListenerStream('one');assert.deepEqual(calls,[['one','listener']]);
  }
  waiting=1;calls.length=0;await health.verifyListenerStream('one');assert.equal(calls.length,0);
});
test('playing the same station in several tabs or sending a URL does not multiply probes',async()=>{
  health.onListenerPlayback('https://example.invalid/');
  for (let i=0;i<20;i++) health.onListenerPlayback('one');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.filter(x=>x[0]==='probe').length,1);
});
