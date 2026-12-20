// Both final passes use the original artwork rectangle in bottom-up UV space.
// Outside it, only the real fluid is visible until the light reaches the edge.
export const fluidAperture = /* glsl */ `
uniform vec4 origin;
uniform float reveal;
float chamberOpacity(vec2 uv) {
    if(reveal>=1.) return 1.;
    vec2 p=(uv-origin.xy)/origin.zw;
    vec2 q=abs(p)-.452;
    float distanceToGlass=length(max(q,0.))+min(0.,max(q.x,q.y))-.048;
    if(reveal<=0.) return 1.-smoothstep(-.002,.002,distanceToGlass);
    // Filaments bend the light front, with no rectangular scaling or mask seams.
    float ripple=sin(6.7*p.x+3.1*p.y+5.*reveal)*sin(4.6*p.y-2.1*p.x-4.*reveal);
    float reach=length(max(origin.xy,1.-origin.xy)/origin.zw);
    float feather=.002+.28*smoothstep(0.,.26,reveal);
    float edge=reveal*(reach+.5)+ripple*.17*sin(3.14159*reveal);
    return 1.-smoothstep(edge-feather,edge+feather,distanceToGlass);
}
`;

// One frame clock, one WebGL field per effect. All droplets, including those
// outside the glass, are shaded and merged by the same metaball renderer.
export const playerFluidStage = String.raw`
// Keep input inside the WebView, coalescing high-frequency samples per finger
// until the next physics step. A tap can begin and end between two frames.
function createFluidBrush(enabled,wake) {
  const points=new Map();
  function sample(event) {
    if(!enabled())return;
    const id=event.pointerId, down=event.type==='pointerdown';
    let point=points.get(id);
    const x=limit(event.clientX/Math.max(1,window.innerWidth),0,1);
    const y=limit(1-event.clientY/Math.max(1,window.innerHeight),0,1);
    if(down) {
      if(points.size>=3||event.button>0)return;
      point={x,y,fromX:x,fromY:y,tap:true};
      points.set(id,point);
      try{event.target.setPointerCapture(id);}catch{}
    }
    if(!point||point.ended)return;
    if(event.cancelable)event.preventDefault();
    point.dirty=point.dirty||down||x!==point.x||y!==point.y;
    point.x=x; point.y=y;
    if(event.type==='pointerup'){
      if(!point.dirty){point.ended=true;points.delete(id);return;}
      point.ended=true;
    }
    if(point.dirty)wake();
  }
  function flush(draw) {
    for(const [id,p] of points){
      if(!p.dirty)continue;
      const dx=p.x-p.fromX,dy=(p.y-p.fromY)*window.innerHeight/Math.max(1,window.innerWidth);
      const scale=Math.min(1,.17/(Math.hypot(dx,dy)||1));
      draw(p.x,p.y,dx*scale,dy*scale,p.tap,p);
      p.tap=p.dirty=false;
      p.fromX=p.x;p.fromY=p.y;
      if(p.ended)points.delete(id);
    }
  }
  function cancel(id){
    const p=points.get(id);
    if(p){p.cancelled=true;points.delete(id);}
  }
  const reset=()=>{for(const id of points.keys())cancel(id);};
  for(const name of ['pointerdown','pointermove','pointerup'])window.addEventListener(name,sample,{passive:false});
  window.addEventListener('pointercancel',event=>cancel(event.pointerId));
  window.addEventListener('blur',reset);
  return {flush,reset,get pending(){for(const point of points.values())if(point.dirty)return true;return false;}};
}
function createFluidStage(resize, completed, click) {
  const rocker=document.getElementById('lamp');
  const vessel=document.getElementById('vessel');
  const unit=n=>Math.min(1,Math.max(0,n));
  const smooth=n=>n*n*(3-2*n);
  const state={warm:0,lighting:false,origin:[.5,.5,1,1],reveal:1,wide:false,moving:false,jets:[],pour:false};
  let view,age=0,paint=0,first=true,lastBurst=0,lastNote,colour=false;
  let whiteTime=0, clickedAt=-1, reduced=false;
  function resetLamp(){
    whiteTime=0;clickedAt=-1;
    state.lighting=false;state.warm=0;
    rocker.hidden=true;
    rocker.removeAttribute('data-on');
    rocker.removeAttribute('data-show');
  }
  function light(dt,attack){
    whiteTime+=dt;
    if(whiteTime>=2.92&&!rocker.hasAttribute('data-show')&&clickedAt<0){
      rocker.setAttribute('data-show','');
    }
    if(clickedAt<0&&((attack&&whiteTime>=3.55)||whiteTime>=4.03)){
      clickedAt=whiteTime;
      rocker.setAttribute('data-on','');
      click();
    }
    if(clickedAt<0)return;
    const since=whiteTime-clickedAt;
    // A filament warms quickly, then the reflected light settles more slowly.
    state.warm=.56*smooth(unit(since/.23))+.44*smooth(unit(since/1.26));
    if(since>.71)rocker.removeAttribute('data-show');
    if(since>=1.32){rocker.hidden=true;state.lighting=false;}
  }
  function layout(wide){
    const w=window.innerWidth,h=window.innerHeight,s=view.size;
    const style=vessel.style;
    // Match the native artwork on fractional layouts without exposing the
    // bottom or right edge between the canvas and its backing layer.
    const dpr=window.devicePixelRatio||1;
    const floor=n=>Math.floor(n*dpr)/dpr,ceil=n=>Math.ceil(n*dpr)/dpr;
    const x=view.left??(w-s)/2,y=view.top;
    style.left=(wide?0:floor(x))+'px'; style.top=(wide?0:floor(y))+'px';
    style.width=(wide?w:ceil(x+s)-floor(x))+'px'; style.height=(wide?h:ceil(y+s)-floor(y))+'px';
    style.borderRadius=wide?'0px':'10px';
    state.wide=wide;
    state.origin=wide?[(x+s*.5)/w,1-(view.top+s*.5)/h,s/w,s/h]:[.5,.5,1,1];
    resize(wide?w:s,wide?h:s);
    document.body.style.visibility='visible';
  }
  function finish(){
    if(!view)return;
    const notify=state.moving&&view.closing;
    state.jets.length=0;state.moving=state.pour=false;
    paint=view.expanded?1:0;state.reveal=1;
    layout(view.expanded);
    if(!view.expanded||colour)resetLamp();
    else if(reduced){resetLamp();state.warm=1;}
    else if(state.warm<1){state.lighting=true;rocker.hidden=false;}
    if(notify)completed();
  }
  function update(next,isColour,still,reduceMotion=false){
    reduced=reduceMotion;
    const enter=next.expanded&&!view?.expanded;
    const exit=next.closing&&!view?.closing;
    view=next;
    state.closing=next.closing;
    if(enter){
      resetLamp();
      first=true;age=paint=lastBurst=0;lastNote=undefined;
      state.reveal=0;state.moving=true;colour=isColour;
      state.pour=isColour&&!still;
    }
    if(exit){state.moving=true;state.lighting=false;rocker.hidden=true;}
    if(still||!state.moving||(exit&&paint===0)||colour!==isColour){
      colour=isColour;
      finish();
    }else layout(true);
  }
  // Fire from actual moving drops. Speeds are in short-edge units/s, which
  // keeps beads round and compensates for the longer trip to the bottom.
  function scatter(positions,energy){
    const o=state.origin,ratio=o[2]/o[3];
    for(let i=0;i<(first?54:19)&&state.jets.length<94;i++){
      const index=(i%7)*4, x=o[0]-.5+positions[index]*o[2], y=o[1]-.5+positions[index+1]*o[3];
      const side=i%4, u=Math.random()-.5;
      const dx=(side<2?side-.5:u)-x,dy=((side<2?u:side-2.5)-y)*ratio;
      const speed=(.96+energy*.48+Math.random()*.52)/(.36+Math.hypot(dx,dy)*.26);
      state.jets.push({x,y,vx:dx*speed,vy:dy*speed+.29,
        radius:.006+.029*Math.random()**2,depth:Math.random()-.5,life:1.04+Math.random()*1.25});
    }
    first=false;lastBurst=age;
  }
  function touch(x,y,dx,dy,tap) {
    // During release, draw in screen space even outside the original glass.
    const count=tap?7:2;
    for(let i=0;i<count&&state.jets.length<96;i++){
      const angle=Math.PI*2*i/count+Math.random()*.4;
      const speed=tap?.32+Math.random()*.74:.14;
      state.jets.push({x:x-.5,y:y-.5,vx:dx*6+Math.cos(angle)*speed,vy:dy*6+Math.sin(angle)*speed,
        radius:i?.018:.052,depth:.11,life:.84});
    }
  }
  function step(dt,frame,bands){
    if(!state.moving&&!state.lighting)return;
    const energy=unit(bands[2]*.45+bands[5]*.55);
    const note=frame.pulse?.id??frame.note;
    const attack=lastNote!==undefined&&note!==lastNote;
    lastNote=note;
    if(state.lighting){light(dt,attack);return;}
    age+=dt;
    if(view.closing){
      paint=unit(paint-dt/.56);
      if(!paint){finish();return;}
    }else{
      // Wait for a phrase change. Quiet, unmetered streams have a fallback
      // so they cannot strand the player between the two layouts.
      if(!colour&&!paint&&(first||(age-lastBurst>.55&&(attack||age-lastBurst>1.18)))){
        scatter(frame.positions,energy);
      }
      if(paint||colour||age>4.42||(age>3.18&&(attack||energy>.62))){
        paint=unit(paint+dt*(1+.44*energy+(attack ? .72 : 0))/(colour?1.68:2.05));
      }
      if(paint>=1){finish();return;}
    }
    state.reveal=smooth(paint);
    const ratio=state.origin[3]/state.origin[2];
    for(let i=state.jets.length-1;i>=0;i--){
      const j=state.jets[i];
      j.life-=dt;
      if(j.life<=0){state.jets.splice(i,1);continue;}
      const decay=Math.exp(-1.28*dt);
      j.vx*=decay;j.vy=(j.vy-.86*dt)*decay;
      j.x+=j.vx*dt;j.y+=j.vy*dt*ratio;
      const wall=.5-j.radius*.7, floor=.5-j.radius*ratio*.7;
      if(Math.abs(j.x)>wall){j.x=Math.sign(j.x)*wall;j.vx*=-.63;}
      if(Math.abs(j.y)>floor){j.y=Math.sign(j.y)*floor;j.vy*=-.68;}
    }
  }
  return Object.assign(state,{update,finish,step,touch});
}
`;
