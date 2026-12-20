import { playerFluidStage } from './PlayerFluidStage';
import { playerFluidMotion } from './PlayerFluidMotion';
import { playerFluidRenderer } from './PlayerFluidRenderer';
import { playerFluidStreamMeter } from './PlayerFluidStreamMeter';
import { playerPavelFluid } from './PlayerPavelFluid';
import { playerPavelAudio } from './PlayerPavelAudio';

const STREAM_PROXY_URL = new URL(import.meta.env.VITE_STREAM_PROXY_URL || 'https://stream.themegaradio.com', location.origin).origin;
export const playerArtworkCornerRadius = 10;
export const playerFluidRelayPrefix = `${STREAM_PROXY_URL}/api/stream/`;

// The same small GPU surface runs in the browser preview and in the native WebView.
export const playerFluidDocument = `<!doctype html>
<html><head><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src ${STREAM_PROXY_URL}/api/stream/; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<style>
html,body,canvas,#vessel{width:100%;height:100%;margin:0;display:block;overflow:hidden;touch-action:none;overscroll-behavior:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
#vessel{position:absolute}
body[data-fallback] #vessel:before{content:'';position:absolute;inset:0;border-radius:${playerArtworkCornerRadius}px;
background:radial-gradient(ellipse at 44% 0%,#fff 0%,#e0f2f7 22%,#c9dfe4 54%,#a2c2cb 100%)}
canvas{position:absolute;inset:0}
canvas[data-hidden]{visibility:hidden}
#ink[data-hidden]{opacity:0}
@media(prefers-reduced-motion:no-preference){
  body:not([data-reduced]) canvas[data-hidden]{transition:visibility 0s 500ms}
  body:not([data-reduced]) #ink{transition:opacity 500ms,visibility 500ms}
}
canvas[data-unavailable]{visibility:hidden;transition:none!important}
body[data-fallback] #vessel:after{content:'';position:absolute;inset:76% 21% 5%;
border-radius:49% 53% 45% 51%;background:radial-gradient(ellipse at 38% 24%,#384d5a,#0d1822 36%,#04080f 70%)}
/* Porcelain plate with recessed, pivoting rocker. It is part of the
   scene and never intercepts touches on the player. */
#lamp{position:absolute;left:50%;bottom:max(15%,64px);width:64px;height:80px;
  pointer-events:none;opacity:0;visibility:hidden;transform:translate(-50%,-12px) scale(.91);
  transition:opacity .42s,transform .52s cubic-bezier(.2,.8,.2,1),visibility 0s .52s;
  border-radius:15px;perspective:220px;background:linear-gradient(154deg,#fffff9 4%,#e0e0d6 64%,#cbc9c0);
  box-shadow:inset 1px 2px 2px #fff,inset -1px -2px 2px #a8a897,0 2px 0 #84847a,0 5px 8px #1122293d,0 14px 28px #10253333}
#lamp[data-show]{opacity:1;visibility:visible;transform:translate(-50%,0) scale(1);
  transition:opacity .35s,transform .47s cubic-bezier(.19,.88,.25,1.14)}
#lamp:before,#lamp:after{content:'';position:absolute;left:29px;width:6px;height:6px;
  background:linear-gradient(135deg,#efebdc,#858472 41%,#454439 43% 56%,#d1c9a8 58%,#817761);
  border-radius:50%;box-shadow:0 1px 1px #fff,inset 0 1px 1px #665c44}
#lamp:before{top:6px}#lamp:after{bottom:6px}
#lamp i{position:absolute;inset:15px 13px;border-radius:9px;
  background:#393833;box-shadow:0 1px 1px #fff,0 -1px 1px #7f7c74,inset 0 0 4px #181815}
#lamp b{position:absolute;inset:18px 16px;border-radius:6px;
  background:linear-gradient(175deg,#c1c1b6,#f3f1e7 56%,#fdfcf3);
  box-shadow:inset 1px 1px 1px #ffffffed,inset -1px -1px 2px #c5c0b3,0 4px 0 #8e8879,0 6px 6px #0006;
  transform:rotateX(-17deg);transition:transform .13s cubic-bezier(.2,.8,.18,1.42),box-shadow .10s}
#lamp b:before{content:'';position:absolute;top:7px;left:14px;width:4px;height:4px;border-radius:50%;
  background:#867d6e;box-shadow:inset 0 1px 1px #463e37,0 1px 1px #fffc}
#lamp[data-on] b{transform:rotateX(17deg);
  background:linear-gradient(175deg,#fffef2,#f3e7d0 62%,#d7c6ad);
  box-shadow:inset 1px 1px 2px white,inset -1px -1px 2px #bdad94,0 -3px 0 #fff8df,0 2px 4px #3922094d}
#lamp[data-on] b:before{background:#ffcf74;box-shadow:0 0 6px #ffac3a,0 0 2px #ac7327}
#lamp[hidden]{display:none}
</style></head><body><div id="vessel"><canvas aria-hidden="true"></canvas><canvas id="ink" aria-hidden="true" data-hidden></canvas></div><div id="lamp" aria-hidden="true" hidden><i></i><b></b></div>
<script>
const canvas=document.querySelector('canvas');
const gl=canvas.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:false,preserveDrawingBuffer:false});
${playerFluidRenderer}
const inkCanvas=document.getElementById('ink');
${playerFluidMotion}
${playerFluidStreamMeter}
${playerPavelFluid}
${playerPavelAudio}
${playerFluidStage}

try{
  const motion=createFluidMotion(36,undefined,state=>notify('mega-ink:'+state));
  let renderFluid, colorSource='idle';
  let mode='ferrofluid', pavel, pavelAudio, inkElapsed=0, inkNeedsDraw=true, inkMoving=false;
  function notify(type){
    if(window.parent!==window)window.parent.postMessage({type},'*');
    window.ReactNativeWebView?.postMessage(type);
  }
  function setColorActive(active){
    const source=active?(canvas.dataset.audio==='microphone'?'microphone':'stream'):'idle';
    if(colorSource===source)return;
    colorSource=source;
    notify(!active?'mega-fluid-color-idle':source==='microphone'?'mega-fluid-microphone-active':'mega-fluid-color-active');
  }
  // Keep the existing field interactive until the colour shaders finish.
  // Compile only on demand. A mode change cancels the swap, not the player.
  let preparing, waiting=false, freshColour=false;
  function changeMode(requested){
    waiting=false;
    if(requested==='ink'&&!pavel){
      try{
        preparing ||= createPavelFluid(inkCanvas);
        if(!preparing.ready()){
          waiting=true;
          requested='ferrofluid';
        }else{
          pavel=preparing.finish();
          freshColour=true;
          preparing=null;
          pavelAudio=createPavelAudio(pavel);
        }
      }catch(error){
        preparing?.dispose();
        preparing=null;
        showFerrofluidFallback();
        return;
      }
    }
    if(mode!==requested){brush.reset();pavelAudio?.resetBeat();}
    mode=requested;
    if(mode!=='ink'||reduced)setColorActive(false);
    canvas.dataset.mode=mode;
    canvas.toggleAttribute('data-hidden',mode==='ink');
    inkCanvas.toggleAttribute('data-hidden',mode!=='ink');
    inkNeedsDraw=true;
    inkElapsed=0;
    syncSurface();
  }
  function showFerrofluidFallback(){
    inkCanvas.dataset.unavailable='';
    changeMode('ferrofluid');
    notify('mega-fluid-ink-unavailable');
  }
  let fastBrush=0;
  function drawInk(dt,width,height,beat,coasting){
    const resized=inkCanvas.width!==width||inkCanvas.height!==height;
    const redraw=inkNeedsDraw||resized||stage?.moving;
    if(reduced&&!redraw)return false;
    if(resized){inkCanvas.width=width;inkCanvas.height=height;}
    if(!pavel){changeMode('ink');if(!pavel)return waiting;}
    if(resized||freshColour){pavel.resize?.(stage);freshColour=false;}
    if(stage?.pour){pavelAudio.release(current[2],stage.origin);stage.pour=false;}
    inkElapsed=Math.min(.07,inkElapsed+dt);
    // Draw the first touch immediately. Allow up to 60 Hz while painting,
    // then return to the lower power budget used for unattended playback.
    const firstTouch=brush.pending&&fastBrush<=0;
    fastBrush=brush.pending ? .62 : Math.max(0,fastBrush-dt);
    if(redraw||firstTouch||inkElapsed>=(fastBrush>0 ? .0155 : 1/42)){
      brush.flush(pavelAudio.touch);
      inkMoving=pavelAudio.update(inkElapsed,current,beat,reduced,coasting);
      if(redraw||inkMoving)pavel.render(stage);
      setColorActive(!reduced&&inkMoving&&current[5]>pavelAudioThreshold);
      inkElapsed=0;
      inkNeedsDraw=false;
    }
    return inkMoving||stage?.moving||brush.pending||coasting;
  }
  const clamp=(n,min,max)=>limit(Number.isFinite(n)?n:0,min,max);
  const current=[0,-1,0,0,0,0];
  const target=[0,-1,0,0,0,0];
  let paused=false,hasTilt=false,pushX=0,pushY=0,drift=0;
  function canSteer(){
    return paused&&mode==='ferrofluid'&&!reduced&&canDraw()&&
      !(canvas.dataset.audio==='microphone'&&target[5]>.003);
  }
  let lastLevel=0,last=0,next=0,reduced=false,pageHidden=false,suspended=false;
  let width=0,height=0,frameDue=0,stage,stageView,stageWidth=0,stageHeight=0;
  const brush=createFluidBrush(()=>stageView?.expanded&&!stageView.closing&&canDraw()&&!reduced,schedule);
  function paintInk(x,y,dx,dy,tap,point){
    if(stage.moving&&stage.reveal<.95)stage.touch(x,y,dx,dy,tap);
    if(stage.reveal>=.65)motion.touch(x,y,dx,dy,tap,stageWidth/Math.max(1,stageHeight),point);
  }
  function setStage(view){
    if(!view.expanded||view.closing||reduced){brush.reset();motion.clearTouches();}
    stageView=view;
    if(!stage)stage=createFluidStage((w,h)=>{
      if(w===stageWidth&&h===stageHeight)return;
      stageWidth=w;stageHeight=h;width=height=0;
      inkNeedsDraw=true;
      schedule();
    },()=>notify('mega-fluid-collapsed'),()=>notify('mega-fluid-lamp'));
    stage.update(view,mode==='ink',reduced||suspended,reduced);
  }
  let relay=null,stopMeter,bufferedUntil=0;
  function canDraw(){
    return !suspended&&!pageHidden&&!document.hidden&&(waiting||mode==='ink'||!!renderFluid);
  }
  function syncSurface(){
    document.body.toggleAttribute('data-fallback',mode==='ferrofluid'&&!renderFluid);
    const active=canDraw();
    if(!active){
      brush.reset();
      fastBrush=0;
      motion.clearTouches();
      drift=0;
      stage?.finish();
      if(next)cancelAnimationFrame(next);
      next=last=0;
      hasTilt=false;
      motion.resetHand();
      pushX=pushY=0;
      current.fill(0,2);
      target.fill(0,2);
      pavelAudio?.resetBeat();
      setColorActive(false);
    }
    if(!active||!relay||(mode==='ink'&&reduced)){
      stopMeter?.();
      stopMeter=undefined;
    }else if(!stopMeter){
      bufferedUntil=0;
      stopMeter=subscribeStreamMeter(relay,bands=>window.megaFluid({type:'levels',bands,source:'stream'}),
        ()=>bufferedUntil-Date.now());
    }
    schedule();
  }
  function restoreFluid(){
    try{renderFluid=gl&&createFluidRenderer(gl,motion.capacity);}
    catch{renderFluid=null;}
    canvas.toggleAttribute('data-unavailable',!renderFluid);
    syncSurface();
  }
  function draw(now){
    next=0;
    if(!canDraw())return;
    if(waiting){
      if(preparing.ready()){
        changeMode('ink');
        if(stageView)setStage(stageView);
      }else schedule();
    }
    // Keep the ink at 60 fps on high refresh displays, with elapsed-time physics.
    if(mode==='ferrofluid'&&last&&now+1<frameDue){schedule();return;}
    frameDue=(last&&Math.abs(now-frameDue)<12?frameDue:now)+1000/60;
    // Cap physics for stability without losing listening time on slower
    // displays. A suspended page cannot contribute stale elapsed time.
    const listened=last?Math.min((now-last)/1000,.22):.016;
    const dt=Math.min(listened,.05);
    last=now;
    // Relay samples can be a packet apart. Do not repeatedly zero the
    // envelope between packets, but release promptly on a real pause.
    if(now-lastLevel>(paused?220:480))target.fill(0,2);
    // A missing meter packet is different from real PCM silence. Only
    // coast in fullscreen, without inventing notes or touching the player.
    const coasting=!paused&&!reduced&&stageView?.expanded&&now-lastLevel>650;
    drift+=((coasting?1:0)-drift)*(1-Math.exp(-dt*3));
    const steer=canSteer();
    let moving=false;
    for(let i=0;i<current.length;i++){
      const speed=i<2?(steer?22:9):target[i]>current[i]?23:8;
      current[i]+=(target[i]-current[i])*(1.-Math.exp(-speed*dt));
      moving=moving||Math.abs(current[i]-target[i])>.0015;
    }
    if(mode==='ferrofluid')brush.flush(paintInk);
    const frame=motion.step(dt,current,reduced,mode==='ink',listened,steer,pushX,pushY,stageHeight>stageWidth?(1-stageWidth/stageHeight)*stage.reveal:0,drift);
    stage?.step(listened,frame,current);
    pushX=pushY=0;
    if(steer&&frame.tap)notify('mega-fluid-impact');
    if(!width||!height){
      const w=stageWidth||canvas.clientWidth,h=stageHeight||canvas.clientHeight;
      if(!w||!h){last=0;setColorActive(false);return;}
      // Match the artwork's pixel density on a phone. Bound both the long
      // edge and the area for larger tablets and high-density displays.
      const ratio=stage?.wide
        ?Math.min(window.devicePixelRatio||1,2400/Math.max(w,h),Math.sqrt(2350000/(w*h)))
        :Math.min(window.devicePixelRatio||1,2,360/Math.max(w,h));
      width=Math.max(1,Math.round(w*ratio));
      height=Math.max(1,Math.round(h*ratio));
    }
    if(mode==='ink'){
      try{
        if(drawInk(dt,width,height,frame,coasting)||(!reduced&&target[5]>pavelAudioThreshold))schedule();
        else last=0;
        return;
      }catch(error){
        pavel?.dispose();
        pavel=pavelAudio=null;
        showFerrofluidFallback();
        return;
      }
    }
    if(renderFluid){
      if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
      renderFluid(frame,width,height,current[0],current[1],stage);
      moving=moving||frame.moving||stage?.moving||stage?.lighting||coasting;
    }
    if(moving||current[2]+current[3]+current[4]+current[5]>.015)schedule();
    else last=0;
  }
  function schedule(){if(!next&&canDraw())next=requestAnimationFrame(draw);}
  // Raise quiet microphone passages without flattening forte or amplifying
  // a station's digital feed. Keep the same curve in the preview and on iOS.
  function micResponse(x){
    return x+(1-x)*.18*x/(.042+x);
  }
  window.megaFluid=value=>{
    if(value.type==='levels'){
      if(!canDraw())return;
      lastLevel=performance.now();
      const sensitive=value.source==='microphone'&&stageView?.expanded&&!stageView.closing&&!reduced;
      for(let i=0;i<3;i++){
        const x=clamp(value.bands[i],0,reduced ? .22 : 1);
        target[i+2]=sensitive?micResponse(x):x;
      }
      const measured=Number.isFinite(value.bands[3]);
      const combined=bandLevel(target[2],target[3],target[4]);
      target[5]=measured?clamp(value.bands[3],0,reduced ? .22 : 1):combined;
      if(sensitive)target[5]=Math.max(target[5],combined,target[3]*.63,target[2]*.74);
      if(!reduced)motion.excite(target[2],target[3],target[4],lastLevel,target[5],mode==='ferrofluid',value.bands[4],value.source);
      canvas.dataset.audio=value.source||'quiet';
      if(mode==='ink'&&(reduced||(!inkMoving&&target[5]<=pavelAudioThreshold)))return;
      if(!next&&target[2]+target[3]+target[4]+target[5]<.003)return;
    }else if(value.type==='tilt'){
      if(reduced||!canDraw())return;
      const x=clamp(value.x,-1,1),y=clamp(value.y,-1,1);
      if(hasTilt&&Math.abs(target[0]-x)+Math.abs(target[1]-y)<(canSteer() ? .009 : .018))return;
      if(!hasTilt&&canSteer()){
        motion.resetHand();
        current[0]=x;
        current[1]=y;
      }
      target[0]=x;
      target[1]=y;
      hasTilt=true;
      if(mode==='ink'&&!inkMoving)return;
    }else if(value.type==='nudge'){
      if(!canSteer())return;
      pushX=clamp(value.x,-1.5,1.5);
      pushY=clamp(value.y,-1.5,1.5);
    }else if(value.type==='appearance'){
      motion.restore(value.inkMemory);
      reduced=!!value.reduced;
      suspended=!!value.suspended;
      paused=!!value.paused;
      pushX=pushY=0;
      document.body.toggleAttribute('data-reduced',reduced);
      if(reduced){hasTilt=false;target[0]=0;target[1]=-1;}
      const requestedMode=value.mode==='ink'?'ink':'ferrofluid';
      if(requestedMode!==mode){brush.reset();motion.clearTouches();}
      if(requestedMode==='ink'&&inkCanvas.hasAttribute('data-unavailable'))showFerrofluidFallback();
      else changeMode(requestedMode);
      if(value.stage)setStage(value.stage);
    }else if(value.type==='streamClock'){
      if(value.url===relay&&Number.isFinite(value.until))bufferedUntil=value.until;
      return;
    }else if(value.type==='stream'){
      const url=typeof value.url==='string'&&value.url.startsWith(${JSON.stringify(playerFluidRelayPrefix)})?value.url:null;
      if(url===relay)return;
      stopMeter?.();
      stopMeter=undefined;
      relay=url;
      syncSurface();
    }
    schedule();
  };
  window.addEventListener('message',event=>{if(event.source===window.parent&&event.data?.megaFluid)window.megaFluid(event.data.megaFluid);});
  // The sandboxed iframe owns keyboard focus after a mouse drag.
  window.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&stageView?.expanded)notify('mega-fluid-exit');
  });
  document.addEventListener('visibilitychange',syncSurface);
  window.addEventListener('resize',()=>{width=height=0;if(stageView)setStage(stageView);schedule();});
  window.addEventListener('pagehide',()=>{
    pageHidden=true;
    syncSurface();
    preparing?.dispose();
    preparing=null;
    waiting=false;
    pavel?.dispose();
    pavel=pavelAudio=null;
    inkNeedsDraw=true;
  });
  window.addEventListener('pageshow',()=>{if(pageHidden){pageHidden=false;syncSurface();}});
  inkCanvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();
    preparing=pavel=pavelAudio=null;
    if(mode==='ink'||waiting)showFerrofluidFallback();
    else inkCanvas.dataset.unavailable='';
  });
  inkCanvas.addEventListener('webglcontextrestored',()=>{delete inkCanvas.dataset.unavailable;});
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();
    renderFluid=null;
    canvas.dataset.unavailable='';
    syncSurface();
  });
  canvas.addEventListener('webglcontextrestored',restoreFluid);
  canvas.dataset.ready='true';
  canvas.dataset.mode=mode;
  restoreFluid();
  notify(renderFluid?'mega-fluid-ready':'mega-fluid-failed');
}catch(error){
  window.parent.postMessage({type:'mega-fluid-failed'},'*');
  canvas.dataset.unavailable='';
  document.body.dataset.fallback='';
}
</script></body></html>`;

// Hide the staged surface until its measured artwork position arrives.
export const playerStageDocument = playerFluidDocument.replace('<body>', '<body style="visibility:hidden">');
