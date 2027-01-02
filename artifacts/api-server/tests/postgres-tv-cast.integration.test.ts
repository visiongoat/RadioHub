import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import pg from 'pg';

const connectionString=process.env.PG_TEST_DATABASE_URL;
describe('PostgreSQL TV and cast state',{skip:!connectionString},async()=>{
  if(!connectionString)return;
  const schema=`tv_cast_test_${process.pid}_${randomBytes(6).toString('hex')}`;
  const admin=new pg.Pool({connectionString,ssl:false,max:1});
  const url=new URL(connectionString);url.searchParams.set('options',`-c search_path=${schema},public`);
  process.env.DATABASE_URL=url.toString();process.env.POSTGRES_SSL='disable';process.env.USER_STORE='postgres';process.env.AUTH_STORE='postgres';
  const {getPostgresPool,closePostgres}=await import('../src/postgres-runtime');
  const tv=await import('../src/data/postgres-tv-store');
  const cast=await import('../src/data/postgres-cast-store');
  const pool=getPostgresPool();
  let created=false;
  before(async()=>{
    await admin.query(`CREATE SCHEMA "${schema}"`);created=true;
    const directory=path.resolve(import.meta.dirname,'../../../lib/db/migrations');
    for(const file of (await readdir(directory)).filter(file=>/^\d+.*\.sql$/.test(file)).sort())await pool.query(await readFile(path.join(directory,file),'utf8'));
  });
  after(async()=>{
    await closePostgres();
    try{if(created){assert.match(schema,/^tv_cast_test_\d+_[a-f0-9]{12}$/);await admin.query(`DROP SCHEMA "${schema}" CASCADE`);}}finally{await admin.end();}
  });
  async function user(){const id=`tv-user-${randomUUID()}`;await pool.query("INSERT INTO users(id,username,email,full_name) VALUES($1,$1,$2,'TV integration')",[id,`${id}@example.invalid`]);return id;}
  async function pairedDevice(userId:string){const deviceId=randomUUID();const code=await tv.createTvCode('login',deviceId,'tizen');await tv.activateTvLogin(code.code,userId);return deviceId;}

  it('approves a Chromebook from a signed-in phone and allows only one claim for the initiating device', async () => {
    const owner = await user();
    const other = await user();
    const device = `chromebook:${randomUUID()}`;
    const { code } = await tv.createTvCode('login', device, 'chromebook');
    assert.equal(await tv.claimChromebookLogin(code, device), undefined);
    assert.equal(await tv.activateTvLogin(code, owner), null);
    assert.equal((await tv.activateTvLogin(code, owner, true)).status, 'activated');
    assert.equal(await tv.activateTvLogin(code, other, true), null);
    assert.equal(await tv.claimChromebookLogin(code, 'another-chromebook'), undefined);
    const claims = await Promise.all([tv.claimChromebookLogin(code, device), tv.claimChromebookLogin(code, device)]);
    assert.deepEqual(claims.filter(Boolean), [owner]);
    assert.deepEqual(await tv.listTvDevices(owner), []);
    assert.equal((await pool.query('SELECT count(*)::int AS count FROM auth_tokens WHERE user_id=$1', [owner])).rows[0].count, 0);
  });

  it('recovers receiver identity only for already-paired accounts without changing TV tokens or profile',async()=>{
    const a=await user(),b=await user(),stranger=await user(),deviceId=await pairedDevice(a);
    const code=await tv.createTvCode('login',deviceId,'tizen');await tv.activateTvLogin(code.code,b);
    const tokens=(await pool.query('SELECT token,user_id FROM auth_tokens ORDER BY token')).rows;
    const receiver={receiver:'uuid:32dd4d8c-9926-4c28-8ae2-279621fb0642',application:'lJoKY533ah.MegaRadioTVAPP'};
    await tv.touchTvDevice(b,deviceId,'tizen',receiver);
    const rows=await tv.listTvDevices(a);assert.equal(rows.find(d=>d.deviceId===deviceId)?.receiverUuid,receiver.receiver);
    assert.equal(rows.find(d=>d.deviceId===deviceId)?.receiverApplication,receiver.application);
    await tv.touchTvDevice(stranger,deviceId,'tizen',receiver);assert.equal((await tv.listTvDevices(stranger)).length,0);
    await tv.touchTvDevice(b,deviceId,'tizen',{...receiver,application:'untrusted.app'});
    assert.equal((await tv.listTvDevices(a)).find(d=>d.deviceId===deviceId)?.receiverApplication,receiver.application);
    assert.deepEqual((await pool.query('SELECT token,user_id FROM auth_tokens ORDER BY token')).rows,tokens);
  });
  it('accepts the Samsung store receiver on the paired device only', async () => {
    const owner=await user(), device=await pairedDevice(owner);
    const identity={receiver:'uuid:32dd4d8c-9926-4c28-8ae2-279621fb0642', application:'MRtvTxhOUS.MegaRadioTVAPP'};
    await tv.touchTvDevice(owner,device,'tizen',identity);
    assert.equal((await tv.findTvDevice(owner,device)).receiverApplication,identity.application);
    assert.equal(tv.tvReceiverIdentity({...identity,receiver:'invalid'}),null);
    assert.equal(tv.tvReceiverIdentity({...identity,application:'OtherApp'}),null);
  });
  it('binds a Premium QR to one account and selected plan atomically',async()=>{
    const owner=await user(),other=await user();
    const code=await tv.createTvCode('subscription',randomUUID(),'tizen',{userId:owner,plan:'premium_yearly'});
    assert.equal(code.purchaseOwnerId,owner);
    assert.equal(await tv.bindTvSubscriptionCheckout(code.id,other,'premium_yearly'),false);
    assert.equal(await tv.bindTvSubscriptionCheckout(code.id,owner,'premium_monthly'),false);
    await tv.completeTvSubscription(code.code,other,'premium_yearly','wrong-account',code.id);
    await tv.completeTvSubscription(code.code,owner,'premium_monthly','wrong-plan',code.id);
    assert.equal((await tv.getTvCode('subscription',code.code)).status,'pending');
    assert.equal(await tv.bindTvSubscriptionCheckout(code.id,owner,'premium_yearly'),true);
    await tv.completeTvSubscription(code.code,owner,'premium_yearly','verified-payment',code.id);
    assert.equal((await tv.getTvCode('subscription',code.code)).status,'completed');
  });
  it('only one account can claim an older guest checkout code',async()=>{
    const first=await user(),second=await user();
    const code=await tv.createTvCode('subscription',randomUUID(),'tizen');
    const results=await Promise.all([tv.bindTvSubscriptionCheckout(code.id,first,'premium_yearly'),tv.bindTvSubscriptionCheckout(code.id,second,'premium_yearly')]);
    assert.equal(results.filter(Boolean).length,1);
  });
  it('carries a selected request through the paired device and actual playback report',async()=>{
    const owner=await user(),other=await user(),device=await pairedDevice(owner),requestId='fixture-request-123456';
    assert.equal(await tv.enqueueCastCommand(owner,device,'cast:play',{_id:'alias',name:'Cached name'},{requestId}),true);
    const command=await tv.pollCastCommand(owner,device);assert.equal(command.payload.requestId,requestId);
    await tv.saveCastNowPlaying(owner,{deviceId:device,stationId:'canonical',requestId,stationName:'Canonical name',isPlaying:true});
    const status=await tv.getCastNowPlaying(owner,device);assert.equal(status.stationId,'canonical');assert.equal(status.requestId,requestId);assert.equal(status.isPlaying,true);
    assert.equal(await tv.getCastNowPlaying(other,device),null);assert.equal(status.userId,undefined);
    await tv.saveCastNowPlaying(owner,{deviceId:device,stationId:'manually-selected',stationName:'Manual',isPlaying:true});
    assert.equal((await tv.getCastNowPlaying(owner,device)).requestId,null);
  });
  it('queues relative volume only for the account owning the TV, with one-time delivery',async()=>{
    const owner=await user(),other=await user(),device=await pairedDevice(owner);
    assert.equal(await tv.enqueueCastCommand(other,device,'cast:volume',null,{volumeDelta:.125}),false);
    assert.equal(await tv.enqueueCastCommand(owner,device,'cast:volume',null,{volumeDelta:.125}),true);
    assert.equal(await tv.pollCastCommand(other,device),null);
    const command=await tv.pollCastCommand(owner,device);
    assert.equal(command.type,'cast:volume');assert.equal(command.payload.volumeDelta,.125);
    assert.equal(command.station,null);assert.equal(await tv.pollCastCommand(owner,device),null);
  });
  async function pairExistingDevice(userId:string,deviceId:string){
    const code=await tv.createTvCode('login',deviceId,'tizen');
    return tv.activateTvLogin(code.code,userId);
  }
  it('skips empty cast queues and redundant presence writes without claiming a command',async()=>{
    const owner=await user(),stranger=await user(),device=await pairedDevice(owner);
    const lastSeen=async()=> (await pool.query(
      'SELECT last_seen_at::text AS seen FROM user_devices WHERE user_id=$1 AND device_id=$2',[owner,device]
    )).rows[0].seen;
    await pool.query("UPDATE user_devices SET last_seen_at=now()-interval '10 seconds' WHERE user_id=$1",[owner]);
    const old=await lastSeen();
    assert.equal(await tv.touchTvDevice(owner,device),false);
    const updated=await lastSeen();
    assert.notEqual(updated,old);
    for(let i=0;i<5;i++)assert.equal(await tv.touchTvDevice(owner,device),false);
    assert.equal(await lastSeen(),updated);
    await tv.enqueueCastCommand(owner,device,'cast:pause',null);
    assert.equal(await tv.touchTvDevice(stranger,device),false);
    assert.equal(await tv.touchTvDevice(owner,device),true);
    assert.equal((await tv.pollCastCommand(owner,device)).type,'cast:pause');
    assert.equal(await tv.touchTvDevice(owner,device),false);
  });
  it('delivers a paired phone to another signed-in profile without replacing either account',async()=>{
    const phone=await user(),receiver=await user(),stranger=await user(),device=await pairedDevice(phone);
    const login=await pairExistingDevice(receiver,device);
    const tokensBefore=(await pool.query('SELECT token,user_id FROM auth_tokens WHERE user_id=ANY($1) ORDER BY token',[[phone,receiver]])).rows;
    assert.equal(await tv.enqueueCastCommand(phone,device,'cast:play',{name:'Shared radio'}),true);
    assert.equal(await tv.pollCastCommand(stranger,device),null);
    assert.equal((await tv.pollCastCommand(receiver,device)).station.name,'Shared radio');
    assert.equal(await tv.pollCastCommand(phone,device),null);
    assert.equal((await tv.getTvCode('login',login.code,device)).userId,receiver);
    assert.deepEqual((await pool.query('SELECT token,user_id FROM auth_tokens WHERE user_id=ANY($1) ORDER BY token',[[phone,receiver]])).rows,tokensBefore);
    await tv.saveCastNowPlaying(receiver,{deviceId:device,stationName:'Shared radio',isPlaying:true});
    const status=await tv.getCastNowPlaying(phone,device);
    assert.equal(status.stationName,'Shared radio');assert.equal(status.isPlaying,true);
    assert.equal(status.userId,undefined);assert.equal(await tv.getCastNowPlaying(stranger,device),null);
    await tv.saveCastNowPlaying(stranger,{deviceId:device,stationName:'Spoofed',isPlaying:true});
    assert.equal((await tv.getCastNowPlaying(phone,device)).stationName,'Shared radio');
  });
  it('shares physical receiver presence and latest playback only among paired accounts',async()=>{
    const first=await user(),second=await user(),device=await pairedDevice(first);
    await pairExistingDevice(second,device);
    await pool.query("UPDATE user_devices SET last_seen_at=now()-interval '1 day' WHERE user_id=$1",[first]);
    await tv.touchTvDevice(second,device);
    assert.ok(Date.now()-new Date((await tv.listTvDevices(first))[0].lastSeenAt).getTime()<5000);
    await tv.saveCastNowPlaying(first,{deviceId:device,stationName:'Previous'});
    await pool.query("UPDATE cast_now_playing SET updated_at=now()-interval '1 day' WHERE user_id=$1",[first]);
    await tv.saveCastNowPlaying(second,{deviceId:device,stationName:'Current',isPlaying:true});
    assert.equal((await tv.getCastNowPlaying(first,device)).stationName,'Current');
    await tv.unpairTvDevice(first,device);
    assert.equal(await tv.getCastNowPlaying(first,device),null);
    assert.equal((await tv.listTvDevices(first)).length,0);
    assert.equal((await tv.getCastNowPlaying(second,device)).stationName,'Current');
  });
  it('keeps one device-wide latest selection and delivers controls once across paired pollers',async()=>{
    const first=await user(),second=await user(),device=await pairedDevice(first);
    await pairExistingDevice(second,device);
    await tv.enqueueCastCommand(first,device,'cast:play',{name:'Old'});
    await tv.enqueueCastCommand(first,device,'cast:pause',null);
    await tv.enqueueCastCommand(second,device,'cast:play',{name:'Newest'});
    await tv.enqueueCastCommand(first,device,'cast:resume',null);
    const commands=(await Promise.all(Array.from({length:10},(_,i)=>tv.pollCastCommand(i%2?first:second,device)))).filter(Boolean);
    assert.equal(commands.length,2);assert.equal(new Set(commands.map(c=>c.id)).size,2);
    assert.equal(commands.find(c=>c.type==='cast:play').station.name,'Newest');
    assert.ok(commands.some(c=>c.type==='cast:resume'));
  });
  it('revokes a sender without blocking the remaining paired receiver',async()=>{
    const first=await user(),second=await user(),device=await pairedDevice(first);
    await pairExistingDevice(second,device);
    await tv.enqueueCastCommand(first,device,'cast:play',{name:'Revoked'});
    await tv.unpairTvDevice(first,device);
    assert.equal(await tv.pollCastCommand(second,device),null);
    assert.equal(await tv.enqueueCastCommand(first,device,'cast:play',{name:'Denied'}),false);
    await tv.enqueueCastCommand(second,device,'cast:play',{name:'Allowed'});
    assert.equal(await tv.pollCastCommand(first,device),null);
    assert.equal((await tv.pollCastCommand(second,device)).station.name,'Allowed');
  });
  it('replaces pending station history with the latest selection and keeps subsequent controls',async()=>{
    const owner=await user(),device=await pairedDevice(owner),otherDevice=await pairedDevice(owner);
    await tv.enqueueCastCommand(owner,otherDevice,'cast:play',{name:'Other TV'});
    for(const name of ['Old A','Old B','Kıyı Caz']) {
      await tv.enqueueCastCommand(owner,device,'cast:play',{name});
      if(name==='Old A')await tv.enqueueCastCommand(owner,device,'cast:pause',null);
    }
    await tv.enqueueCastCommand(owner,device,'cast:pause',null);
    assert.equal((await tv.pollCastCommand(owner,device)).station.name,'Kıyı Caz');
    assert.equal((await tv.pollCastCommand(owner,device)).type,'cast:pause');
    assert.equal(await tv.pollCastCommand(owner,device),null);
    assert.equal((await tv.pollCastCommand(owner,otherDevice)).station.name,'Other TV');
  });
  it('compacts legacy queues before delivering a station and expires abandoned requests',async()=>{
    const owner=await user(),device=await pairedDevice(owner);
    for(let index=0;index<3;index++)await pool.query(`INSERT INTO cast_commands(id,user_id,device_id,type,station,timestamp)
      VALUES($1,$2,$3,'cast:play',$4,$5)`,[randomUUID(),owner,device,JSON.stringify({name:`Station ${index}`}),Date.now()+index]);
    assert.equal((await tv.pollCastCommand(owner,device)).station.name,'Station 2');
    assert.equal(await tv.pollCastCommand(owner,device),null);
    await tv.enqueueCastCommand(owner,device,'cast:play',{name:'Expired'});
    await pool.query("UPDATE cast_commands SET created_at=now()-interval '3 minutes' WHERE user_id=$1",[owner]);
    assert.equal(await tv.pollCastCommand(owner,device),null);
  });
  it('serializes code generation per device, enforcing five subscription requests/hour',async()=>{
    const device=randomUUID();const codes=await Promise.all(Array.from({length:10},()=>tv.createTvCode('login',device,'tizen')));
    assert.equal(new Set(codes.map(code=>code.code)).size,10);
    assert.equal((await pool.query("SELECT count(*)::int count FROM tv_device_codes WHERE device_id=$1 AND status='pending'",[device])).rows[0].count,1);
    const limited=await Promise.allSettled(Array.from({length:9},()=>tv.createTvCode('subscription',device,'tizen')));
    assert.equal(limited.filter(result=>result.status==='fulfilled').length,5);
    assert.equal(limited.filter(result=>result.status==='rejected'&&(result.reason as any).statusCode===429).length,4);
  });
  it('activates once under competing owners and mints only one token',async()=>{
    const owners=await Promise.all([user(),user()]);const device=randomUUID();const code=await tv.createTvCode('login',device,'webos');
    const results=await Promise.all(Array.from({length:12},(_,index)=>tv.activateTvLogin(code.code,owners[index%2])));
    const successes=results.filter(Boolean);assert.ok(successes.length);assert.equal(new Set(successes.map(row=>row.userId)).size,1);
    assert.equal(new Set(successes.map(row=>row.token)).size,1);
    assert.equal((await pool.query('SELECT count(*)::int count FROM auth_tokens WHERE user_id=ANY($1)',[owners])).rows[0].count,1);
    assert.equal((await tv.listTvDevices(successes[0].userId)).length,1);
    assert.equal(await tv.getTvCode('login',code.code,'different-device'),null);
  });
  it('enforces expiry before cleanup for login, subscription activation and token polling',async()=>{
    const owner=await user(),device=randomUUID();const login=await tv.createTvCode('login',device,'other');const subscription=await tv.createTvCode('subscription',device,'other');
    await pool.query("UPDATE tv_device_codes SET expires_at=now()-interval '1 second' WHERE id=ANY($1)",[[login.id,subscription.id]]);
    assert.equal(await tv.activateTvLogin(login.code,owner),null);assert.equal((await tv.getTvCode('login',login.code,device)).status,'expired');
    await tv.completeTvSubscription(subscription.code,owner,'premium_yearly','expired-checkout');
    assert.equal(await tv.tvSubscriptionToken(subscription.id,device),undefined);
  });
  it('preserves first subscription completion and reuses a single TV token on concurrent polls',async()=>{
    const [first,second]=await Promise.all([user(),user()]);const device=randomUUID();const code=await tv.createTvCode('subscription',device,'tizen');
    await tv.completeTvSubscription(code.code,first,'premium_lifetime','checkout-1');await tv.completeTvSubscription(code.code,second,'premium_monthly','checkout-2');
    const tokens=await Promise.all(Array.from({length:15},()=>tv.tvSubscriptionToken(code.id,device)));
    assert.equal(new Set(tokens).size,1);assert.ok(tokens[0]?.startsWith('mrt_tv_'));assert.equal((await tv.getTvCode('subscription',code.code)).userId,first);
    assert.equal((await pool.query('SELECT count(*)::int count FROM auth_tokens WHERE user_id=$1',[first])).rows[0].count,1);
    assert.equal(await tv.tvSubscriptionToken(code.id,'wrong-device'),undefined);
  });
  it('has exactly one pairing winner and enforces session ownership and expiry',async()=>{
    const owner=await user(),other=await user();const session=await cast.createCastSession(owner,'mobile');
    const pairs=await Promise.all(Array.from({length:15},(_,index)=>cast.pairCastSession(session.pairingCode,`device-${index}`)));
    assert.equal(pairs.filter(Boolean).length,1);assert.equal(await cast.getCastSession(session.sessionId,other),null);
    assert.equal(await cast.applyCastCommand(session.sessionId,other,'pause',{}),null);
    assert.ok(await cast.applyCastCommand(session.sessionId,owner,'resume',{}));
    await pool.query("UPDATE cast_sessions SET expires_at=now()-interval '1 second' WHERE session_id=$1",[session.sessionId]);
    assert.equal(await cast.applyCastCommand(session.sessionId,owner,'resume',{}),null);
  });
  it('does not activate a reissued PIN from a replayed old checkout',async()=>{
    const owner=await user(),device=randomUUID(),code=await tv.createTvCode('subscription',device,'tizen');
    await tv.completeTvSubscription(code.code,owner,'premium_yearly','old-checkout','different-issuance');
    assert.equal((await tv.getTvCode('subscription',code.code)).status,'pending');
    await tv.completeTvSubscription(code.code,owner,'premium_yearly','old-checkout',undefined,new Date(Date.now()-60000));
    assert.equal((await tv.getTvCode('subscription',code.code)).status,'pending');
    await tv.completeTvSubscription(code.code,owner,'premium_yearly','current-checkout',code.id);
    assert.equal((await tv.getTvCode('subscription',code.code)).status,'completed');
  });
  it('consumes each command once under concurrent polls, rejects cross-owner and stale commands',async()=>{
    const owner=await user(),other=await user(),device=await pairedDevice(owner);
    for(let index=0;index<5;index++)assert.equal(await tv.enqueueCastCommand(owner,device,'cast:pause',null),true);
    assert.equal(await tv.enqueueCastCommand(other,device,'cast:pause',null),false);
    assert.equal(await tv.pollCastCommand(other,device),null);
    const polled=(await Promise.all(Array.from({length:15},()=>tv.pollCastCommand(owner,device)))).filter(Boolean);
    assert.equal(polled.length,5);assert.equal(new Set(polled.map(row=>row.id)).size,5);
    await tv.enqueueCastCommand(owner,device,'cast:stop',null);
    await pool.query("UPDATE cast_commands SET created_at=now()-interval '2 days' WHERE user_id=$1",[owner]);
    assert.equal(await tv.pollCastCommand(owner,device),null);
  });
  it('unpairing invalidates devices, sessions, pending commands and now-playing atomically',async()=>{
    const owner=await user(),device=await pairedDevice(owner);const session=await cast.createCastSession(owner,'mobile',device);
    await tv.enqueueCastCommand(owner,device,'cast:pause',null);await tv.saveCastNowPlaying(owner,{deviceId:device,isPlaying:true,title:'Test'});
    await tv.unpairTvDevice(owner,device);
    assert.equal(await tv.findTvDevice(owner,device),null);assert.equal(await cast.getCastSession(session.sessionId,owner),null);
    assert.equal(await tv.pollCastCommand(owner,device),null);assert.equal(await tv.getCastNowPlaying(owner,device),null);
    assert.equal(await cast.createCastSession(owner,'mobile',device),null);
  });
  it('updates daily counts and distinct devices without losing concurrent telemetry',async()=>{
    const version=String(Date.now());await Promise.all(Array.from({length:20},(_,index)=>tv.recordTvTelemetry({v:version,src:'remote',plat:'tizen',did:`device-${index%3}`,app:'1.0',country:'DE'})));
    const row=(await tv.listTvTelemetry('2000-01-01')).find(row=>row.v===version);
    assert.equal(row.count,20);assert.equal(row.uniqueDids.length,3);
    assert.equal((await pool.query('SELECT count(*)::int count FROM tv_telemetry WHERE v=$1',[version])).rows[0].count,20);
  });
  it('preserves concurrent plan edits and protects admin configuration from seed retries',async()=>{
    await tv.saveSubscriptionPlan('premium_monthly',{label:'Initial'});
    await Promise.all([tv.saveSubscriptionPlan('premium_monthly',{label:'Monthly Test'}),tv.saveSubscriptionPlan('premium_monthly',{stripePriceId:'price_test'})]);
    await tv.saveSubscriptionPlan('premium_monthly',{label:'Seed default',stripePriceId:''},true);
    const row=await tv.getSubscriptionPlan('premium_monthly');assert.equal(row.label,'Monthly Test');assert.equal(row.stripePriceId,'price_test');
  });
  it('delivers transactional commands between separate WebSocket workers and reports shared presence',async()=>{
    const {CastService}=await import('../src/services/cast-service');
    const first=new CastService(),second=new CastService();
    const owner=await user(),device=await pairedDevice(owner);const session=await cast.createCastSession(owner,'mobile',device);
    const received:any[]=[];const ack:any[]=[];
    const socket=(messages:any[])=>({readyState:1,bufferedAmount:0,send:(message:string)=>messages.push(JSON.parse(message)),close:()=>{}}) as any;
    try{
      await first.registerClient(randomUUID(),socket(ack),session.sessionId,'mobile',owner);
      await second.registerClient(randomUUID(),socket(received),session.sessionId,'tv',owner,device);
      assert.equal((await first.getSessionStatus(session.sessionId,owner)).tvConnected,true);
      assert.equal(await first.sendCommand(session.sessionId,'pause',{},'mobile',owner),true);
      const deadline=Date.now()+5000;
      while((!received.some(row=>row.type==='cast:pause')||!ack.some(row=>row.type==='cast:command_ack'))&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,20));
      assert.equal(received.filter(row=>row.type==='cast:pause').length,1);assert.equal(ack.filter(row=>row.type==='cast:command_ack').length,1);
    }finally{await first.close();await second.close();}
  });
  it('streams only the requested push audience and cleans only old inactive tokens',async()=>{
    const {pgPushDevices,pgPushStatus,pgCleanupPushTokens}=await import('../src/data/postgres-push-store');
    const owner=await user(),other=await user();
    await tv.savePushToken({token:`push-${randomUUID()}`,userId:owner,platform:'ios',tokenType:'apns',country:'DE'});
    const inactive=`push-${randomUUID()}`;
    await tv.savePushToken({token:inactive,userId:owner,platform:'android',tokenType:'fcm',country:'DE'});
    await tv.savePushToken({token:`push-${randomUUID()}`,userId:other,platform:'android',tokenType:'expo',country:'TR'});
    await tv.deactivatePushToken(inactive,owner);
    const own=[];for await(const row of pgPushDevices({userId:owner,country:'DE'}))own.push(row);
    assert.equal(own.length,1);assert.equal(own[0].tokenType,'apns');
    await pool.query("INSERT INTO push_receipts(ticket_id,push_token_id,state,error_code) VALUES($1,$2,'error','InvalidCredentials')",[randomUUID(),own[0].id]);
    const status=await pgPushStatus();assert.deepEqual(status.deliveryLast24Hours,[{platform:'ios',state:'error',error:'InvalidCredentials',count:1}]);assert.equal(status.tokens.total,3);assert.equal(status.tokens.active,2);assert.equal(status.tokens.byType.fcm,0);
    assert.equal(await pgCleanupPushTokens(),0);
    await pool.query("UPDATE push_tokens SET updated_at=now()-interval '31 days' WHERE token=$1",[inactive]);
    assert.equal(await pgCleanupPushTokens(),1);assert.equal((await pgPushStatus()).tokens.total,2);
  });

  it('keeps push registrations associated with their authenticated account', async () => {
    const owner = await user();
    const nextOwner = await user();
    const registration = { token: `push-${randomUUID()}`, platform: 'ios', tokenType: 'expo' };
    assert.equal(await tv.savePushToken({ ...registration, userId: null }), true);
    assert.equal(await tv.savePushToken({ ...registration, userId: owner, language: 'tr' }), true);
    assert.equal(await tv.savePushToken({ ...registration, userId: null }), false);
    assert.equal(await tv.deactivatePushToken(registration.token, null), false);
    assert.deepEqual((await pool.query('SELECT user_id, is_active, language FROM push_tokens WHERE token=$1',
      [registration.token])).rows, [{ user_id: owner, is_active: true, language: 'tr' }]);
    assert.equal(await tv.savePushToken({ ...registration, userId: nextOwner, language: 'en' }), true);
    assert.equal(await tv.deactivatePushToken(registration.token, owner), false);
    assert.equal(await tv.deactivatePushToken(registration.token, nextOwner), true);
  });
});
