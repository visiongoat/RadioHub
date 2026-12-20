import { lookupAppleSong, type AppleSong, type RadioSong } from './appleSongCatalog';

export type Cover = { source: 'apple' | 'spotify'; image: string; link: string; fallback?: string };
type BroadcastSong = RadioSong & { spotifyTrackId?: string };

export function appleCover(match: AppleSong): Cover {
  const apple = new URL(match.trackUrl);
  apple.searchParams.set('app','itunes');
  const image = match.artworkUrl.replace(/\/(60|100)x\1bb\./, '/600x600bb.');
  return {source:'apple', image, link:apple.href, fallback:image === match.artworkUrl ? undefined : match.artworkUrl};
}

type Thumbnail = Cover & {title:string};
const spotify = new Map<string, {until:number; result:Promise<Thumbnail|null>}>();
const normalize = (s:string) => s.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
async function thumbnail(link:string):Promise<Thumbnail|null>{
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(),3500);
  try {
    const response = await fetch('https://open.spotify.com/oembed?url='+encodeURIComponent(link),{signal:controller.signal});
    if(!response.ok)return null;
    const data = await response.json();
    if(data?.provider_name !== 'Spotify' || typeof data.title !== 'string' ||
       typeof data.thumbnail_url !== 'string' || !/^https:\/\/i\.scdn\.co\/image\/[a-zA-Z0-9]+$/.test(data.thumbnail_url)) return null;
    return {source:'spotify',image:data.thumbnail_url,link, title:data.title};
  }catch{return null;}finally{clearTimeout(timer);}
}

// Only a station-supplied Spotify track ID can trigger a lookup. Never search
// by free text, render embed HTML or send the station / listener to Spotify.
export async function spotifyCover(song: BroadcastSong):Promise<Cover|null>{
  const id=song.spotifyTrackId;
  if(!id || !/^[a-zA-Z0-9]{22}$/.test(id))return null;
  let entry=spotify.get(id);
  if(!entry || entry.until <= Date.now()){
    if(spotify.size>=32)spotify.delete(spotify.keys().next().value!);
    entry={until:Date.now()+300000,result:thumbnail('https://open.spotify.com/track/'+id)};
    spotify.set(id,entry);
  }
  const cover=await entry.result;
  if(!cover)return null;
  const title=normalize(cover.title);
  return title && (title===normalize(song.title)||title===normalize(song.artist+song.title)) ? cover : null;
}

export async function broadcastCover(song:BroadcastSong,region:string):Promise<Cover|null>{
  const match=await lookupAppleSong(song,region);
  return match?.artworkUrl ? appleCover(match) : spotifyCover(song);
}
