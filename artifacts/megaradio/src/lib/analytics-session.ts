/** Product telemetry only: no URLs, query strings, profile names or message contents. */
export type AnalyticsParams = Record<string, string | number>;
export type AnalyticsStation = { id:string; name:string; country?:string; genre?:string };
export type AnalyticsSink = (event:string, params:AnalyticsParams)=>void;
const LISTENING_REPORT_SECONDS = 60;
export function analyticsScreenName(segments:readonly string[]):string {
  const path=segments.filter(s=>!s.startsWith('(')).map(s=>s.startsWith('[')?'detail':s.replace(/[^a-zA-Z0-9_-]/g,'')).filter(Boolean).join('/');
  return path==='index'||!path?'home':path.slice(0,100);
}
export class AnalyticsSession {
  private screen=''; private overlays=new Map<string,string>();
  private station:AnalyticsStation|null=null; private state='idle'; private active=true; private listeningSeconds=0;
  constructor(private emit:AnalyticsSink){}
  context():AnalyticsParams {return {screen_name:[...this.overlays.values()].at(-1)||this.screen||'home',playback_state:this.state,...(this.station?{station_id:this.station.id.slice(0,100),station_name:this.station.name.slice(0,100),station_country:(this.station.country||'').slice(0,100),station_genre:(this.station.genre||'').slice(0,100)}:{})};}
  private screenEvent(){if(!this.active)return;this.emit('screen_view',{...this.context(),screen_class:'MegaRadio'});}
  route(name:string){if(name===this.screen)return;this.screen=name;if(!this.overlays.size)this.screenEvent();}
  overlay(key:string,name:string|null){const before=this.context().screen_name;if(name)this.overlays.set(key,name);else this.overlays.delete(key);if(before!==this.context().screen_name)this.screenEvent();}
  playback(station:AnalyticsStation|null,state:string){
    const changed=station?.id!==this.station?.id||state!==this.state;
    if(!changed)return;
    this.flush();this.listeningSeconds=0;this.station=station;this.state=state;
    if(state==='playing'&&station)this.emit('station_play',this.context());
    else this.emit(state==='error'?'playback_error':'station_state_change',this.context());
  }
  listeningProgress(stationId: string, seconds: number) {
    if (stationId !== this.station?.id || this.state !== 'playing' || !Number.isFinite(seconds) || seconds <= 0) return;
    this.listeningSeconds += seconds;
    // Audio events can keep arriving while browser timers are throttled in the background.
    if (this.listeningSeconds >= LISTENING_REPORT_SECONDS) this.flush();
  }
  flush() {
    const seconds = Math.floor(this.listeningSeconds);
    if (seconds < 1) return;
    this.listeningSeconds -= seconds;
    this.emit('listening_time', { ...this.context(), duration_seconds: seconds });
  }
  setActive(active:boolean){if(this.active===active)return;this.flush();this.active=active;this.emit(active?'app_foreground':'app_background',this.context());if(active)this.screenEvent();}
  heartbeat(){this.flush();if(this.active)this.emit('activity_heartbeat',this.context());}
  dispose(){this.flush();this.listeningSeconds=0;}
}
