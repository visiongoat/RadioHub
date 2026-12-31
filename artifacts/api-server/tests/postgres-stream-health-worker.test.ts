import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { before,after,beforeEach,describe,it } from 'node:test';
import pg from 'pg';
import { PostgresStreamHealthStore, type HealthCandidate } from '../src/data/postgres-stream-health-store';
const connectionString=process.env.PG_TEST_DATABASE_URL;
if (connectionString && !/^postgres(?:ql)?:\/\/[^@]*@(?:127\.0\.0\.1|localhost):\d+\/[^?]*test[^?]*$/.test(connectionString))
  throw new Error('Stream worker tests require an explicit loopback test database');
describe('durable bounded stream health without station deletion', {skip:!connectionString}, () => {
  const schema='health_worker_'+randomBytes(8).toString('hex');
  const admin=new pg.Pool({connectionString,ssl:false,max:1});
  let pool:pg.Pool,store:PostgresStreamHealthStore;
  const start=new Date('2026-01-03T12:00:00Z');
  const later=(mins:number)=>new Date(+start+mins*60_000);
  const result=(time:Date,outcome:'healthy'|'failed'|'inconclusive')=>({outcome,checkedAt:time.toISOString(),bytesRead:1024,reason:'fixture'});
  before(async()=>{
    await admin.query(`CREATE SCHEMA "${schema}"`);
    pool=new pg.Pool({connectionString,ssl:false,max:3,options:`-c search_path=${schema}`});
    await pool.query(`CREATE TABLE stations(id text PRIMARY KEY,url text,url_resolved text,last_check_ok boolean,
      last_check_time timestamptz,manual_edit_fields jsonb DEFAULT '{}',no_index boolean DEFAULT true,
      source jsonb DEFAULT '{"preserved":"article","lastCheckOkTime":"2025-01-01"}',updated_at timestamptz DEFAULT '2025-01-01');
      CREATE TABLE user_favorites(user_id text,station_id text REFERENCES stations(id));`);
    await pool.query(await readFile(new URL('../../../lib/db/migrations/0028_station_stream_health.sql',import.meta.url),'utf8'));
    // The production migration's country/votes index is irrelevant to this narrow fixture.
    await pool.query(`ALTER TABLE stations ADD COLUMN country text; ALTER TABLE stations ADD COLUMN votes integer DEFAULT 0`);
    await pool.query(await readFile(new URL('../../../lib/db/migrations/0029_station_visibility_evidence.sql',import.meta.url),'utf8'));
    await pool.query(`CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN NEW.updated_at=now(); RETURN NEW; END; $$;
      CREATE TRIGGER set_updated_at BEFORE UPDATE ON stations FOR EACH ROW EXECUTE FUNCTION set_updated_at()`);
    await pool.query(await readFile(new URL('../../../lib/db/migrations/0111_station_health_content_time.sql',import.meta.url),'utf8'));
    store=new PostgresStreamHealthStore(pool);
  });
  beforeEach(async()=>{
    await pool.query('TRUNCATE user_favorites,station_stream_health,stations');
    await pool.query(`UPDATE station_stream_health_control SET next_run_at=$1,summary='{}'`,[start]);
    await pool.query(`INSERT INTO stations(id,url,last_check_ok,last_check_time) VALUES('one','https://example.invalid/stream',true,'2025-01-01');
      INSERT INTO user_favorites VALUES('user','one')`);
  });
  after(async()=>{await pool?.end();try{assert.match(schema,/^health_worker_[a-f0-9]{16}$/);await admin.query(`DROP SCHEMA "${schema}" CASCADE`);}finally{await admin.end();}});
  const row=async()=> (await pool.query("SELECT * FROM stations WHERE id='one'")).rows[0];
  const due=async(now:Date)=>{await pool.query('UPDATE station_stream_health SET next_check_at=$1',[now]);return (await store.claim(now))[0];};
  it('checks one station immediately, respects the worker lease and throttles duplicates', async () => {
    assert.equal(await store.claimOne('absent',start),'missing');
    const candidate = await store.claimOne('one',start);
    assert.ok(typeof candidate !== 'string');
    assert.deepEqual(candidate.urls, ['https://example.invalid/stream']);
    assert.equal(await store.claimOne('one',start),'busy');
    assert.deepEqual(await store.claim(start),[]);
    await store.complete(candidate,result(start,'healthy'),start);
    assert.equal((await row()).availability_outcome,'healthy');
    assert.equal(await store.claimOne('one',start),'busy');
    const second = await store.claimOne('one',later(1));
    assert.ok(typeof second !== 'string');
    await pool.query("UPDATE stations SET url='https://example.invalid/new', availability_checked_at=NULL, availability_outcome='inconclusive'");
    await store.complete(second,result(later(1),'healthy'),later(1));
    assert.notEqual((await row()).availability_outcome,'healthy');
  });
  it('will not override manual exclusions on click', async () => {
    await pool.query(`UPDATE stations SET manual_edit_fields='{"isListVisible":true}',is_list_visible=false`);
    assert.equal(await store.claimOne('one',start),'blocked');
    assert.equal((await row()).is_list_visible,false);
  });
  it('hides only after separated repeated failure; heals; retains articles/favorites/noIndex/lastmod',async()=>{
    const original=await row(); let candidate=(await store.claim(start))[0];
    assert.equal(await store.complete(candidate,result(start,'failed'),start),false);
    assert.equal((await row()).last_check_ok,true);
    candidate=await due(later(15));
    assert.equal(await store.complete(candidate,result(later(15),'failed'),later(15)),true);
    const hidden=await row();assert.equal(hidden.is_list_visible,false);assert.equal(hidden.last_check_ok,true);assert.equal(hidden.no_index,true);
    assert.equal(hidden.source.preserved,'article');assert.deepEqual(hidden.updated_at,original.updated_at);
    assert.equal((await pool.query('SELECT count(*)::int n FROM user_favorites')).rows[0].n,1);
    candidate=await due(later(30));
    assert.equal(await store.complete(candidate,result(later(30),'healthy'),later(30)),true);
    assert.equal((await row()).is_list_visible,true);assert.equal((await row()).last_check_ok,true);assert.equal((await row()).no_index,true);
  });
  it('shares batch quota between replicas and restarts, excludes active leases, caps at 18',async()=>{
    await pool.query(`INSERT INTO stations(id,url,last_check_ok) SELECT 'station-'||n,'https://example.invalid/'||n,true FROM generate_series(1,40) n`);
    const [a,b]=await Promise.all([store.claim(start),new PostgresStreamHealthStore(pool).claim(start)]);
    assert.equal(a.length+b.length,18);assert.equal((await store.claim(later(0.1))).length,0);
    const next=await store.claim(later(1/6));assert.equal(next.length,18);
    assert.equal(next.some(n=>[...a,...b].some(p=>p.id===n.id)),false);
  });
  it('unknown results preserve availability and reset consecutive negatives',async()=>{
    let candidate=(await store.claim(start))[0];await store.complete(candidate,result(start,'failed'),start);
    candidate=await due(later(15));await store.complete(candidate,result(later(15),'inconclusive'),later(15));
    candidate=await due(later(30));await store.complete(candidate,result(later(30),'failed'),later(30));
    assert.equal((await row()).last_check_ok,true);
  });
  it('historical provider false is visible and local recovery does not fabricate provider success',async()=>{
    await pool.query("UPDATE stations SET last_check_ok=false");
    assert.equal((await row()).is_list_visible,true);
    const candidate=(await store.claim(start))[0];
    await store.complete(candidate,result(start,'healthy'),start);
    const saved=await row();assert.equal(saved.last_check_ok,false);assert.equal(saved.is_list_visible,true);
    assert.equal(saved.availability_outcome,'healthy');
  });
  it('checks raw and resolved together and fences a changed fallback URL',async()=>{
    await pool.query("UPDATE stations SET url_resolved='https://example.invalid/resolved'");
    const candidate=(await store.claim(start))[0];
    assert.deepEqual(candidate.urls,['https://example.invalid/stream','https://example.invalid/resolved']);
    await pool.query("UPDATE stations SET url_resolved='https://example.invalid/new-resolved'");
    await store.complete(candidate,result(start,'failed'),start);
    assert.equal((await pool.query('SELECT failure_count FROM station_stream_health')).rows[0].failure_count,0);
  });
  it('uncertainty releases a confirmed exclusion without changing provider flags',async()=>{
    let candidate=(await store.claim(start))[0];await store.complete(candidate,result(start,'failed'),start);
    candidate=await due(later(15));await store.complete(candidate,result(later(15),'failed'),later(15));
    assert.equal((await row()).is_list_visible,false);
    candidate=await due(later(30));await store.complete(candidate,result(later(30),'inconclusive'),later(30));
    assert.equal((await row()).is_list_visible,true);assert.equal((await row()).last_check_ok,true);
  });
  it('a failure older than24h cannot combine with a new failure to hide',async()=>{
    let candidate=(await store.claim(start))[0];await store.complete(candidate,result(start,'failed'),start);
    candidate=await due(later(1441));await store.complete(candidate,result(later(1441),'failed'),later(1441));
    assert.equal((await row()).is_list_visible,true);
  });
  it('concurrent local healthy evidence cannot be overwritten by an older failed completion with unchanged provider flags',async()=>{
    let candidate=(await store.claim(start))[0];await store.complete(candidate,result(start,'failed'),start);
    candidate=await due(later(15));
    await pool.query("UPDATE stations SET availability_outcome='healthy',availability_checked_at=$1,is_list_visible=true",[later(15)]);
    await store.complete(candidate,result(later(15),'failed'),later(15));
    const current=await row();assert.equal(current.is_list_visible,true);assert.equal(current.availability_outcome,'healthy');
    candidate=await due(later(30));await store.complete(candidate,result(later(30),'failed'),later(30));
    assert.equal((await row()).is_list_visible,true,'the new failure starts a fresh chain');
  });
  it('a local recovery between completed observations resets their failure chain',async()=>{
    let candidate=(await store.claim(start))[0];await store.complete(candidate,result(start,'failed'),start);
    await pool.query("UPDATE stations SET availability_outcome='healthy',availability_checked_at=$1,is_list_visible=true",[later(5)]);
    candidate=await due(later(15));await store.complete(candidate,result(later(15),'failed'),later(15));
    assert.equal((await row()).is_list_visible,true);
  });
  it('expired exclusions fail open in SQL without running any worker; manual blocks remain',async()=>{
    const {stationListVisibleSql}=await import('../src/utils/station-visibility');
    await pool.query("UPDATE stations SET is_list_visible=false,visibility_expires_at=now()-interval '1 second'");
    assert.equal((await pool.query(`SELECT count(*)::int n FROM stations s WHERE ${stationListVisibleSql()}`)).rows[0].n,1);
    await pool.query("UPDATE stations SET visibility_expires_at=NULL,manual_edit_fields='{\"isListVisible\":true}'");
    assert.equal((await pool.query(`SELECT count(*)::int n FROM stations s WHERE ${stationListVisibleSql()}`)).rows[0].n,0);
    assert.deepEqual(await store.claim(start),[]);
    assert.equal((await row()).is_list_visible,false);
  });
  for(const change of ['url','health','manual','token']) it(`fences concurrent ${change} edits`,async()=>{
    const candidate=(await store.claim(start))[0];
    await pool.query("UPDATE stations SET last_check_ok=false WHERE id='one'");
    if(change==='url') await pool.query("UPDATE stations SET url='https://example.invalid/new'");
    if(change==='health') await pool.query('UPDATE stations SET last_check_time=$1',[later(1)]);
    if(change==='manual') await pool.query("UPDATE stations SET manual_edit_fields='{\"lastCheckOk\":true}'");
    if(change==='token') await pool.query("UPDATE station_stream_health SET lease_token='replaced'");
    assert.equal(await store.complete(candidate,result(later(1),'healthy'),later(1)),false);
    assert.equal((await row()).last_check_ok,false);
  });
  it('expired leases recover after restart and circuit pause is durable',async()=>{
    const candidate=(await store.claim(start))[0];
    assert.equal(await store.complete(candidate,result(later(11),'healthy'),later(11)),false);
    assert.equal((await store.claim(later(11)))[0].id,candidate.id);
    await store.finishBatch({paused:true},true,later(11));
    assert.equal((await store.claim(later(24))).length,0);
  });
  it('rejects invalid/future/oversized evidence before any mutation',async()=>{
    const candidate=(await store.claim(start))[0];
    await assert.rejects(store.complete(candidate,{...result(start,'healthy'),bytesRead:65_537},start));
    await assert.rejects(store.complete(candidate,result(later(10),'healthy'),start));
  });

  const nextAt=async()=>+(await pool.query("SELECT next_check_at FROM station_stream_health WHERE station_id='one'")).rows[0].next_check_at;
  it('renews before the 24h deadline and schedules uncertain, first failure and repeated failure separately',async()=>{
    for (const [minute,outcome,delay] of [[0,'healthy',1430],[1440,'inconclusive',360],[1800,'failed',360],[2160,'failed',720],[2880,'failed',720],[3600,'healthy',1430]] as const) {
      const now=later(minute);
      const [candidate]=await store.claim(now);
      assert.ok(candidate);
      await store.complete(candidate,result(now,outcome),now);
      assert.equal(await nextAt(),+later(minute+delay));
      assert.equal((await row()).is_list_visible,minute<2160||minute===3600);
    }
  });
  it('reschedules outstanding weekly checks once without editing stations',async()=>{
    const now=new Date();
    const [c]=await store.claim(now);
    await store.complete(c,result(now,'healthy'),now);
    await pool.query("UPDATE station_stream_health SET next_check_at=checked_at+interval '7 days'");
    const original=await row();
    const migration=await readFile(new URL('../../../lib/db/migrations/0110_daily_stream_health.sql',import.meta.url),'utf8');
    await pool.query(migration);
    const first=await nextAt();
    assert.ok(first>=+now && first<+now+86400000);
    await pool.query(migration);
    assert.equal(await nextAt(),first);
    assert.deepEqual(await row(),original);
  });
  it('listener verification uses a single lease, permits no downgrade and skips fresh green',async()=>{
    const before=(await row()).updated_at;
    const c=await store.claimOne('one',start,'listener');assert.ok(typeof c!=='string');
    const due=await nextAt();
    assert.equal(await store.claimOne('one',start),'busy');
    await store.release(c);
    assert.equal(await nextAt(),due);
    const next=await store.claimOne('one',start,'listener');assert.ok(typeof next!=='string');
    await store.complete(next,result(start,'healthy'),start);
    assert.equal(typeof await store.claimOne('one',later(12),'listener'),'string');
    const saved=await row();
    assert.equal(saved.availability_outcome,'healthy');
    assert.deepEqual(saved.updated_at,before);
    await pool.query("UPDATE stations SET url='https://example.invalid/edited',availability_checked_at=NULL");
    assert.ok((await row()).updated_at > saved.updated_at);
  });
});
