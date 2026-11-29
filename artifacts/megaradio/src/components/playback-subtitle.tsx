import {useEffect,useMemo,useState} from 'react';
import {useTranslation} from '@/hooks/useTranslation';
import {playbackSubtitle,playbackSubtitleDefaults,PLAYBACK_SUBTITLE_TRACK_MS,PLAYBACK_SUBTITLE_STATUS_MS} from '@/lib/playback-subtitle';
import './playback-subtitle.css';

/** Metadata placeholders are station identity, never a song. */
export function playbackTrack(metadata:{title?:string;artist?:string}|null|undefined,stationName:string):string|undefined {
 const clean=(value:string|undefined)=>typeof value==='string'?value.trim().replace(/\s+/g,' '):'';
 const title=clean(metadata?.title),artist=clean(metadata?.artist);
 const key=(value:string)=>value.normalize('NFKC').toLowerCase();
 const generic=(value:string)=>/^(live(?: radio| stream)?|unknown(?: artist| title)?|n\/a|null|undefined)$/i.test(value)||key(value)===key(stationName);
 const invalid=(value:string)=>value.length>300||/<[^>]+>|^https?:\/\/|^\{/.test(value);
 const realArtist=artist&&!generic(artist)&&!invalid(artist)?artist:'';
 if(invalid(title))return undefined;
 if(!title||generic(title)){if(!(/^live$/i.test(title)&&realArtist))return realArtist||undefined;}
 const leadingArtist=title.split(/\s+[-–—]\s+/)[0];
 return realArtist&&key(realArtist)!==key(title)&&key(leadingArtist)!==key(realArtist)?`${realArtist} - ${title}`:title;
}
function RotatingText({entries}:{entries:string[]}){
 const [index,setIndex]=useState(0),[visible,setVisible]=useState(()=>typeof document==='undefined'||!document.hidden);
 const [reduced,setReduced]=useState(()=>typeof window!=='undefined'&&!!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
 useEffect(()=>{
  const onVisibility=()=>setVisible(!document.hidden),media=window.matchMedia?.('(prefers-reduced-motion: reduce)'),onMotion=()=>setReduced(!!media?.matches);
  document.addEventListener('visibilitychange',onVisibility);media?.addEventListener?.('change',onMotion);
  return()=>{document.removeEventListener('visibilitychange',onVisibility);media?.removeEventListener?.('change',onMotion);};
 },[]);
 useEffect(()=>{
  if(!visible||reduced||entries.length<2)return;
  const timer=setTimeout(()=>setIndex(value=>(value+1)%entries.length),index===0?PLAYBACK_SUBTITLE_TRACK_MS:PLAYBACK_SUBTITLE_STATUS_MS);
  return()=>clearTimeout(timer);
 },[entries,index,visible,reduced]);
 const message=entries[reduced?0:index]||entries[0];
 return <span key={message} className="playback-subtitle-message">{message}</span>;
}
export function PlaybackSubtitle({stationId,stationName,metadata,playing,buffering=false,error=false,active=true,fallback='',className=''}:{stationId:string;stationName:string;metadata?:{title?:string;artist?:string}|null;playing:boolean;buffering?:boolean;error?:boolean;active?:boolean;fallback?:string;className?:string}){
 const {language,localeTranslations}=useTranslation();
 const track=active?playbackTrack(metadata,stationName):undefined;
 const defaults=playbackSubtitleDefaults(language);
 const playingLabel=localeTranslations?.now_playing||defaults.playing,errorLabel=localeTranslations?.stream_unavailable||defaults.error;
 const entries=useMemo(()=>active?playbackSubtitle({language,metadata:track,playing,buffering,error,playingLabel,errorLabel}):[fallback],[active,language,track,playing,buffering,error,playingLabel,errorLabel,fallback]);
 return <span className={`playback-subtitle ${className}`} data-testid="playback-subtitle" aria-live="off" title={track||entries[0]}><RotatingText key={JSON.stringify([stationId,entries])} entries={entries}/></span>;
}
