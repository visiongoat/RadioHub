import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { setImmediate } from 'node:timers/promises';
import { PassThrough, Readable } from 'node:stream';
import { afterEach, mock, test } from 'node:test';
import express from 'express';

const streams = new Map<string, PassThrough>();
const headers = new Headers({ 'icy-metaint': '16', 'icy-name': 'Broadcast ID' });
mock.module('node-fetch', {
  namedExports: { Request },
  defaultExport: async (request: Request) => {
    const body = new PassThrough({ highWaterMark: 8 });
    streams.set(request.url, body);
    return { ok: true, body, headers };
  },
});
const url = 'https://radio.test/live';
const reads = await import('../src/data/station-read-store');
mock.module('../src/data/station-read-store', { namedExports: {
  ...reads,
  getStationByIdentifier: async (id: string) => id === 'radio'
    ? { name: 'Radio', countryCode: 'TR', urlResolved: url, url_resolved: 'https://radio.test/legacy', url: 'https://radio.test/backup' }
    : { name: 'Offline' },
} });
mock.module('../src/public-station-cache', { namedExports: { publicStationCache: {} } });
mock.module('../src/middleware/public-station-cache', { namedExports: { publicStationResponseCache: () => {} } });

const { registerPublicStationRoutes } = await import('../src/routes/station-public-routes');
const { getStreamMetadataService } = await import('../src/services/stream-metadata');
const service = getStreamMetadataService();
const read = (source = url) => service.getStationMetadata({ url: source, name: 'Radio' }, { includeRecentTracks: true });

async function writeFrame(body: PassThrough, data: Buffer) {
  const units = Math.ceil(data.length / 16);
  const packet = Buffer.alloc(17 + units * 16);
  packet[16] = units;
  data.copy(packet, 17);
  body.write(packet);
  await setImmediate();
}

async function connect(source = url) {
  service.subscribe(source, 'fixture');
  await setImmediate();
  const body = streams.get(source)!;
  return async (title: string, extra = '') => {
    const data = Buffer.from(`StreamTitle='${title}';${extra}`);
    await writeFrame(body, data);
  };
}
afterEach(() => {
  mock.restoreAll();
  service.cleanup();
  streams.clear();
  headers.delete('icy-charset');
  headers.set('icy-metaint', '16');
});

test('ad inserts and station slogans are neither live titles nor part of the five-song window', async () => {
  const send = await connect();
  await send('Axwell_Ingrosso - Dreamer');
  for (const text of [
    'www.sky.at - Ein bisschen Verbraucherinformationen ...',
    'Verbraucherinformationen - lautfm',
    'Reklam Kuşağı - 123',
    'Publicidad - Pausa',
    'Pausa publicitaria - Sponsor',
    'Jingle - Intro',
    'firma.com - Anuncio',
    'Radio - Hayata Müzik Katın ...',
    'Broadcast ID - Radyo sloganı',
  ]) {
    await send(text);
    const current = await read();
    assert.equal(current.title, undefined, text);
    assert.equal(current.isAd, undefined, 'A label alone cannot establish an ICY ad marker');
    assert.equal(current.artist, undefined, text);
    assert.equal(current.recentTracks, undefined, text);
  }
  await send('Duman - Aman Aman', "adId='campaign';");
  assert.equal(service.getMetadata(url).title, undefined);
  await send('Selena Gomez - Kill Em With Kindness');
  assert.deepEqual((await read()).recentTracks?.map(r => r.title), ['Kill Em With Kindness', 'Dreamer']);
});

test('only active, explicitly flagged breaks clear a live song without filling its history slot', async () => {
  let now = 1_700_000_000_000;
  mock.method(Date, 'now', () => now);
  const send = await connect();
  await send('Artist - First', "adw_ad='false';adId='0';insertionType='music';");
  assert.equal((await read()).title, 'First');
  await send('Sponsor - Promotion', "AdCreativeId='spot-123';");
  const ad = await read();
  assert.equal(ad.isAd, true);
  assert.equal(ad.title, undefined);
  assert.equal(ad.recentTracks, undefined);
  now += 45_001;
  assert.equal(service.getMetadata(url).isAd, undefined);
  await send('Artist - Jingle Bells');
  const next = await read();
  assert.equal(next.isAd, undefined);
  assert.deepEqual(next.recentTracks?.map(r => r.title), ['Jingle Bells', 'First']);
});

test('missing or invalid ICY intervals close the unused reader and permit a fresh probe after cooldown', async () => {
  let now = 1_700_000_000_000;
  mock.method(Date, 'now', () => now);
  for (const interval of ['', '0', 'NaN', '100000']) {
    if (interval) headers.set('icy-metaint', interval);
    else headers.delete('icy-metaint');
    const source = url + '/no-meta-' + interval;
    await connect(source);
    const first = streams.get(source)!;
    assert.equal(first.destroyed, true);
    assert.equal((await read(source)).title, undefined);
    assert.equal(streams.get(source), first);
    now += 45_001;
    headers.set('icy-metaint', '16');
    await (await connect(source))('ElMusto - YOLUNDA BABA');
    assert.notEqual(streams.get(source), first);
    assert.equal((await read(source)).recentTracks?.[0].title, 'YOLUNDA BABA');
  }
});

test('ICY handles case, quotes, apostrophes, Turkish legacy bytes and valid UTF-8 in the same stream', async () => {
  headers.set('icy-charset', 'ISO-8859-9');
  await connect();
  const body = streams.get(url)!;
  await writeFrame(body, Buffer.from("streamtitle = \"Sezen Aksu - Gülümse\";StreamUrl='';"));
  assert.equal(service.getMetadata(url).title, 'Gülümse');
  await writeFrame(body, Buffer.from("StreamTitle='\xDEebnem Ferah - Ya\xF0murlar';", 'latin1'));
  assert.equal(service.getMetadata(url).artist, 'Şebnem Ferah');
  assert.equal(service.getMetadata(url).title, 'Yağmurlar');
  await writeFrame(body, Buffer.from("StreamTitle='Gökhan Özen – İstanbul'a Veda';"));
  assert.equal(service.getMetadata(url).artist, 'Gökhan Özen');
  assert.equal(service.getMetadata(url).title, "İstanbul'a Veda");
});

test('Turkish catalog context is a fallback when ICY has no explicit legacy charset', async () => {
  const pending = service.getStationMetadata({ url, countryCode: 'TR' });
  await setImmediate();
  await writeFrame(streams.get(url)!, Buffer.from("StreamTitle='\xDDrem Derici - Yaz Gülü';", 'latin1'));
  assert.equal((await pending).artist, 'İrem Derici');
});

test('ICY waits for a complete interval even when the network write buffer is smaller', async () => {
  await connect();
  const body = streams.get(url)!;
  const packet = Buffer.alloc(17 + 48);
  packet[16] = 3;
  packet.write("StreamTitle='Emir Can İğrek — Ali Cabbar';", 17);
  const chunks = [];
  for (let i = 0; i < packet.length; i += 8) chunks.push(packet.subarray(i, i + 8));
  Readable.from(chunks, { objectMode: false, highWaterMark: 8 }).pipe(body, { end: false });
  await setImmediate();
  assert.equal(service.getMetadata(url).artist, 'Emir Can İğrek');
  assert.equal(service.getMetadata(url).title, 'Ali Cabbar');
});

test('artist credits disambiguate real songs from generic placeholder values', async () => {
  const send = await connect();
  await send('Artist - Live');
  await send('Artist - Untitled');
  await send('Kıraç - Reklamlar Bitti');
  assert.deepEqual((await read()).recentTracks?.map(r => r.title), ['Reklamlar Bitti', 'Untitled', 'Live']);
});

test('ICY observations are newest first, bounded, and deduplicated only for consecutive plays', async () => {
  let now = 1_700_000_000_000;
  mock.method(Date, 'now', () => now);
  const send = await connect();
  for (const track of ['Old', 'Artist - One', 'Two', 'B - Three', 'Four', 'Artist - One']) {
    now += 1000;
    await send(track);
  }
  const latest = now;
  now += 1000;
  await send(' artist  -  ONE ');
  const result = await read();
  assert.deepEqual(result.recentTracks, [
    { title: 'One', artist: 'Artist', playedAt: latest },
    { title: 'Four', playedAt: latest - 1000 },
    { title: 'Three', artist: 'B', playedAt: latest - 2000 },
    { title: 'Two', playedAt: latest - 3000 },
    { title: 'One', artist: 'Artist', playedAt: latest - 4000 },
  ]);
  result.recentTracks![0].title = 'mutated';
  assert.equal((await read()).recentTracks![0].title, 'One');
  assert.equal(service.getMetadata(url).recentTracks, undefined, 'socket snapshots stay compact');
  now += 2 * 60 * 60 * 1000;
  await send('Artist - One');
  assert.deepEqual((await read()).recentTracks, [{ title: 'One', artist: 'Artist', playedAt: latest }]);
});

test('missing titles, ads, identity frames and placeholders never count as songs', async () => {
  const send = await connect();
  await send('An Artist - Song');
  for (const label of ['Broadcast ID', 'Radio', 'Unknown Title', 'https://radio.test/']) {
    await send(label);
    assert.equal((await read()).recentTracks, undefined);
  }
  await send('Promo - Sponsor', "AdTitle='Ad';");
  assert.equal(service.getMetadata(url).title, undefined);
  await send('Another song');
  await send('');
  assert.equal(service.getMetadata(url).title, undefined);
  await send('Next song');
  assert.deepEqual((await read()).recentTracks?.map(track => track.title), ['Next song', 'Another song', 'Song']);
  await send('Radio');
  await send('Next song');
  await send('Another artist - Next song');
  assert.deepEqual((await read()).recentTracks?.map(track => [track.title, track.artist]), [
    ['Next song', 'Another artist'], ['Next song', undefined], ['Another song', undefined],
    ['Song', 'An Artist'], // The station ID no longer displaces a real song from the bounded buffer.
  ]);
});

test('different streams, silence and disconnected readers cannot leak old history', async () => {
  let now = 1_700_000_000_000;
  mock.method(Date, 'now', () => now);
  const sendOld = await connect();
  await sendOld('Previous track');
  const other = 'https://radio.test/other';
  await (await connect(other))('Separate stream');
  assert.deepEqual((await read(other)).recentTracks?.map(track => track.title), ['Separate stream']);
  now += 45_001;
  const sendNew = await connect();
  await sendOld('Late bytes');
  await sendNew('Fresh track');
  assert.deepEqual((await read()).recentTracks?.map(track => track.title), ['Fresh track']);
  streams.get(url)!.emit('end');
  await sendNew('After end');
  assert.equal(service.getMetadata(url).title, undefined);
});

const firstId = '0123456789ABCDEFGHIJKL';
const secondId = 'abcdefghijklmnopqrstuv';

test('only same-frame track links enrich ICY history and link updates preserve the song clock', async () => {
  const send = await connect();
  await send('Artist - One');
  const at = (await read()).titleChangedAt;
  for (const extra of [
    `StreamUrl='https://open.spotify.com/intl-tr/track/${firstId}?si=share';`,
    `StreamUrl='spotify:track:${firstId}';`,
    `SpotifyTrackUri='spotify:track:${firstId}';`,
    `spotifyTrackId='${firstId}';`,
  ]) {
    await send('Artist - One', extra);
    const data = await read();
    assert.equal(data.spotifyTrackId, firstId);
    assert.equal(data.titleChangedAt, at);
    assert.deepEqual(data.recentTracks, [{ title: 'One', artist: 'Artist', playedAt: at, spotifyTrackId: firstId }]);
    await send('Artist - One');
    assert.equal('spotifyTrackId' in (await read()), false);
    assert.equal('spotifyTrackId' in (await read()).recentTracks![0], false);
  }
  await send('Artist - One', `spotifyTrackId='${firstId}';`);
  await writeFrame(streams.get(url)!, Buffer.from(`StreamUrl='spotify:track:${secondId}';`));
  assert.equal((await read()).spotifyTrackId, undefined);
  await send('Artist - One', `spotifyTrackId='${firstId}';`);
  await send('Artist - Two');
  assert.equal((await read()).spotifyTrackId, undefined);
  assert.deepEqual((await read()).recentTracks?.map(r => r.spotifyTrackId), [undefined, firstId]);
  await send('Artist - Two', `spotifyTrackId='${firstId}';`);
  assert.equal((await read()).spotifyTrackId, undefined, 'static URL repeated on another song');
  await send('Artist - Two', `spotifyTrackId='${secondId}';`);
  assert.deepEqual((await read()).recentTracks?.map(r => r.spotifyTrackId), [secondId, undefined]);
  await send('Artist - Ad', `AdId='sponsor';spotifyTrackId='${secondId}';`);
  assert.equal(service.getMetadata(url).spotifyTrackId, undefined);
  await send('Artist - Two');
  assert.equal((await read()).recentTracks![0].spotifyTrackId, undefined);
  await send('Artist - Three', `spotifyTrackId='${firstId}';`);
  assert.equal((await read()).spotifyTrackId, undefined);
});

test('untrusted URLs, other resource types, arbitrary IDs and conflicting hints do not link a recording', async () => {
  const send = await connect();
  for (const extra of [
    `StreamUrl='https://open.spotify.com.example.com/track/${firstId}';`,
    `StreamUrl='https://open.spotify.com@other.test/track/${firstId}';`,
    `StreamUrl='http://open.spotify.com/track/${firstId}';`,
    `StreamUrl='https://open.spotify.com/album/${firstId}';`,
    `StreamUrl='https://open.spotify.com/track/${firstId}/more';`,
    `StreamUrl='spotify:playlist:${firstId}';`,
    `StreamUrl='${firstId}';`,
    `spotifyTrackId='${firstId}a';`,
    `spotifyTrackId='${firstId.slice(1)}';`,
    `spotifyTrackId='-${firstId.slice(1)}';`,
    `spotifyTrackId='${firstId}';StreamUrl='spotify:track:${secondId}';`,
    `spotifyTrackId='${firstId}';SpotifyTrackId='${secondId}';`,
    `spotifyTrackId='${firstId}';StreamTitle='Artist - Another title';`,
  ]) {
    await send('Artist - One', extra);
    const data = await read();
    assert.equal(data.spotifyTrackId, undefined, extra);
    assert.equal(data.recentTracks![0].spotifyTrackId, undefined, extra);
  }
});

test('the public endpoint exposes the current resolved stream history at the root and never caches it', async () => {
  const app = express();
  registerPublicStationRoutes(app, { requireAdmin: () => {} });
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/now-playing`;
    const send = await connect();
    await send('Artist - Song - Live');
    const response = await fetch(`${base}/radio`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const json = await response.json();
    assert.equal(json.metadataSource, 'stream-icy');
    assert.deepEqual(json.recentTracks, [{ title: 'Song - Live', artist: 'Artist', playedAt: json.titleChangedAt }]);
    assert.equal('spotifyTrackId' in json, false);
    await send('Artist - Song - Live', `StreamUrl='https://open.spotify.com/track/${firstId}?si=share';`);
    const linked = await (await fetch(`${base}/radio`)).json();
    assert.equal(linked.spotifyTrackId, firstId);
    assert.deepEqual(linked.recentTracks, [{ ...json.recentTracks[0], spotifyTrackId: firstId }]);
    assert.equal(JSON.stringify(linked).includes('open.spotify.com'), false);
    await send('Not a song', "AdTitle='Paid spot';");
    const ad = await (await fetch(`${base}/radio`)).json();
    assert.equal(ad.isAd, true);
    assert.equal(ad.title, '');
    assert.equal(ad.observedAt, null);
    assert.equal('recentTracks' in ad, false);
    await send('Radio');
    assert.equal('isAd' in await (await fetch(`${base}/radio`)).json(), false);
    assert.equal('recentTracks' in await (await fetch(`${base}/radio`)).json(), false);
    assert.equal('recentTracks' in await (await fetch(`${base}/offline`)).json(), false);
  } finally {
    server.close();
  }
});
