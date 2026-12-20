// The same particle field runs in the isolated browser and native renderers.
export const playerFluidMotion = String.raw`
const limit = (value,min,max) => Math.min(max,Math.max(min,value));
const lerp = (a,b,amount) => a+(b-a)*amount;
const bandLevel = (bass,mid,treble) => bass*.49+mid*.36+treble*.15;
const ease = (from,to,value) => {
  const x=limit((value-from)/(to-from),0,1);
  return x*x*(3-2*x);
};
// At pianissimo the logarithmic meter still carries a phrase long after
// the linear bands dip below the usual lift threshold. Only lend it buoyancy
// when both meters agree. Keep the actual attack and its dynamics intact.
function inkActivity(energy,mid,level,toneWeight){
  const body=Math.max(energy,mid*.60);
  return body+toneWeight*.022*ease(.006,.012,body)*ease(.026,.11,level)*(1-ease(.026,.065,body));
}
// A small roll should move a noticeable amount of ink. The curved response
// flattens near the rim, so a phone held at 45 degrees can still be steered.
function poolAxis(g){
  const u=Math.sign(g)*Math.max(0,Math.abs(g)-.012);
  return 3.25*u/Math.sqrt(1+9.5*u*u);
}
// Indexed by brush id. Timbre runs from bass to treble, gesture from
// sustained curves to punchy attacks. Zero is reserved for free ink.
const affinity=[0,
  .58,-.85,.30,.8,-.52,.05,.97,-.66,-.16,.37,-.92,.88,.62,.18,-.38,-.72,
  .28,-.18,-.94,.46,.77,-.35,.42,-.66,.07,-.40,.85,-.90,-.24,.01,.93,-.62,
  -.46,.56,-.88,-.73,.14,-.27,.91,.77,-.57,.26,.82,.96,-.66,-.19,.08,.42,
  .28,.69,-.38,-.54,.22,-.77,.88,.79,-.08,-.91,.54,.11,.73,.32,-.96,-.21,
  0,0, // signature and listening ear are reserved
  .31,.82,-.26,-.97,.03,  -.34,-.67,-.16,.41,.69,  .28,.95,.37,.52,-.42,
  .63,-.43]; // dancer, heart
const gesture=[0,
  .43,.6,-.4,.8,-.45,-.75,.95,-.5,-.88,.5,-.6,.7,-.31,.27,-.67,.88,
  -.26,-.32,-.65,-.48,.78,.2,.39,.85,-.82,-.4,.9,.52,.33,-.94,.72,.24,
  -.81,-.29,-.45,.64,-.4,.3,-.88,.97,-.48,-.9,.85,.25,.69,-.07,-.64,.53,
  -.55,.2,-.81,-.63,-.31,.85,-.95,.66,-.18,.92,.35,-.35,.47,-.27,1,-.58,
  0,0,
  -.76,.36,-.45,.97,.72,  .45,.82,-.66,.25,.94,  -.4,-.79,.02,.66,-.91,
  -.42,.61];
// Stable IDs keep old listening history valid when the library grows.
const signature=65, listeningEar=66;
const brushIds=affinity.map((_,i)=>i).filter(i=>i>0&&i!==signature&&i!==listeningEar);
const library=brushIds.length, recentLimit=library-12;
// Keep the broadcast series bounded. Later drawings (dance, love) share
// the non-radio objects/art pool, regardless of their higher IDs.
const themes=affinity.map((_,id)=>id>=67&&id<=81?3:id>=49?2:id>=33||[2,3,6,9].includes(id)?1:0);
const birds=[4,7,14,18,20,25];
const themeSizes=[0,0,0,0];
for(const id of brushIds)themeSizes[themes[id]]++;
function pickInkBrush(random,recent,colour,character,bias){
  let chosen=0,total=0;
  for(const i of brushIds){
    if(recent.includes(i))continue;
    const weight=Math.exp(1.34*colour*affinity[i]+1.17*character*gesture[i])*(bias?bias[i]:1);
    total+=weight;
    if(random()*total<weight)chosen=i;
  }
  return chosen;
}
function pickMixedInk(random,history,dealt,colour,character,afterSignal=false){
  const windowSize=Math.max(history.length<library?52:recentLimit,dealt);
  const recent=[],available=themeSizes.slice();
  const left=themeSizes.slice(),gap=themeSizes.map(()=>history.length||1);
  for(let i=0;i<Math.min(history.length,windowSize);i++){
    const id=history[history.length-i-1],theme=themes[id];
    if(i<dealt)left[theme]--;
    gap[theme]=Math.min(gap[theme],i);
    // A lopsided carry-over can block a whole subject for dozens of draws
    // and force a run of it at the end. Let its oldest carried ID return
    // in that case, never one already used in the current draw.
    if(i>=dealt&&available[theme]<=1)continue;
    recent.push(id);
    available[theme]--;
  }
  // Reserve alternating slots near the end so we don't finish with a
  // single subject. Otherwise favour underrepresented and absent themes.
  const slots=library-dealt;
  const byTheme=left.map((n,t)=>{
    if(!gap[t]||!n)return 0;
    if(left.some((m,k)=>k!==t&&2*m>slots))return 0;
    const due=n-themeSizes[t]*slots/library;
    const wait=Math.min(gap[t],8);
    if(t===3&&afterSignal&&slots>2*n)return 0;
    const separation=t===3&&wait<3&&slots>3*n?.012:1;
    return separation*Math.exp(limit(1.8*due+.8*wait+(wait>=6?3:0),-8,11));
  });
  // Give the smaller families a chance early in a run. Their strokes
  // still compete on the sound of the phrase, with no fixed opening order.
  const wings=history.slice(-8).some(id=>birds.includes(id))?.38:2.6;
  const art=history.slice(-10).some(id=>id===82||id===83)?.25:2.4;
  const bias=themes.map((t,id)=>byTheme[t]*(birds.includes(id)?wings:id===82||id===83?art:1));
  return pickInkBrush(random,recent,colour,character,bias)||pickInkBrush(random,recent,colour,character);
}
function createFluidMotion(count, seed=crypto.getRandomValues(new Uint32Array(1))[0], remember) {
  // Secondary droplets share the same density field. Overlapping drops rejoin
  // the liquid visually, even when they came from different collisions.
  const sprayCapacity=80;
  const positions=new Float32Array((count+sprayCapacity)*4);
  const stretch=new Float32Array(positions.length);
  const coreCount=Math.min(13,count);
  let randomState=seed||1;
  function random() {
    randomState=(Math.imul(randomState,1664525)+1013904223)>>>0;
    return randomState/4294967296;
  }

  const particles=Array.from({length:count},(_,i)=>{
    const main=i<coreCount;
    const angle=i*2.39996323+random()*.3;
    const span=.04+Math.sqrt((i+.5)/(main?coreCount:count))*.115;
    const size=main?.055+random()*.044:.011+random()*.018;
    const sector=main?span*1.14:.16+(i%5)*.045;
    return {main,angle,size,seed:random(),z:random()*1.7-.85,
      sectorX:Math.cos(angle)*sector,sectorY:Math.sin(angle)*sector,
      anchorX:0,anchorY:0,distance:Infinity,shed:false,
      x:Math.cos(angle)*span,y:-.367+Math.sin(angle)*span*.34,r:main?size:0,
      vx:0,vy:0,dx:Math.cos(angle)*span,dy:Math.sin(angle)*span,lift:0,flight:0,hang:0,
      contact:0,wallX:0,wallY:0,trail:0};
  });
  const mist=Array.from({length:sprayCapacity},()=>({life:0}));
  let nextMist=0;
  function scatter(x,y,vx,vy,radius,life){
    const speck=mist[nextMist];
    nextMist=(nextMist+1)%sprayCapacity;
    speck.x=x;
    speck.y=y;
    speck.vx=vx;
    speck.vy=vy;
    speck.radius=radius;
    speck.life=life;
  }
  // The wall normal points back into the glass. Only fast impacts split,
  // and a flattened drop must pull away before it can splash again.
  let wallStrike=0, lastStrike=-1;
  function hitWall(drop,nx,ny,canSplash,hand){
    const speed=-(nx*drop.vx+ny*drop.vy);
    if(speed<=0)return;
    const impact=ease(.12,1.75,speed);
    if(hand&&drop.main&&drop.contact<.12)wallStrike=Math.max(wallStrike,speed);
    const tangent=ny*drop.vx-nx*drop.vy;
    if(canSplash&&impact>.23&&drop.contact<.12&&drop.r>.011&&random()<.22+impact*.71){
      const fragments=2+Math.floor(impact*7);
      for(let j=0;j<fragments;j++){
        const sideways=tangent*.54+(random()-.5)*(1.3+impact*1.45);
        const inward=(.15+random()*.83)*(.52+impact*.89);
        scatter(drop.x-nx*drop.r*.64,drop.y-ny*drop.r*.64,nx*inward+ny*sideways,ny*inward-nx*sideways,
          drop.r*(.10+random()*.31),.34+random()*.56);
      }
      drop.lift*=.78;
      drop.r*=.84;
    }
    if(impact>drop.contact){
      drop.wallX=nx;
      drop.wallY=ny;
      drop.contact=impact;
    }
    const rebound=speed*(1.09+(hand?.41:.25)*impact);
    drop.vx+=rebound*nx;
    drop.vy+=rebound*ny;
  }
  const slow=[0,0,0],previous=[0,0,0];
  let lastSample=0, signalAge=0, average=0, contrast=0, previousLevel=0;
  let detailAge=0, phrase=0, presence=0, breath=0, timbre=0;
  let brightnessFast=0, brightnessSlow=0, movement=0, contour=0, articulation=0;
  let lastMelody=0, melodicCharge=0;
  let reedStart=-10, reedEnd=-10, nextReeds=30+particles[0].seed*28, afterReeds=false;
  let lowWave=0,midWave=0,highWave=0,unfurl=0;
  let flex=0, twist=0, impulse=0, split=0, time=0, energyTime=0, extension=0, bend=0;
  let lastBreak=-5, nextShape=5.8+random()*3, shape=0, shapeStart=-20, shapeWeight=0;
  let shapeEnd=0, gathering=0, seenNote=0, lastSound=-2;
  let releaseTime=0, releaseSpan=0;
  let radioSignal=false, heardIntro=false, toneWeight=0;
  let pullAt=-10, nextPull=0, pullPending=false;
  let note=0, noteStrength=0, lastNote=-1;
  let inkAge=1, inkPower=0, inkDirection=1, inkBass=0, inkTreble=0;
  let centerX=0,centerY=-.372,velocityX=0,velocityY=0;
  let inHand=false, lastPoolX=0, lastPoolY=0, toss=0;
  let sweepX=0,sweepY=0,lastCast=-1;

  // Keep the music's clock, brush selection and 36 primary drops independent
  // of touch. Each finger steers a small rotating pool in screen-width units.
  const pools=[];
  function clearTouches(){pools.length=0;}
  function touch(u,v,dx,dy,tap,aspect,point){
    const x=u-.5,y=v-.5;
    let pool=pools.find(p=>p.point===point);
    if(!pool||tap){
      if(pools.length>=3){
        const released=pools.findIndex(p=>p.point.ended||p.point.cancelled);
        pools.splice(Math.max(0,released),1);
      }
      pool={point:point||{ended:true},x,y,tx:x,ty:y,vx:0,vy:0,spin:0,
        angle:time*2.7+u*5,age:0,fade:0,aspect,accent:.8,beat:note,trail:0};
      pools.push(pool);
    }
    const turn=pool.vx*dy-pool.vy*dx;
    pool.spin=limit(pool.spin+turn*22+dx*3,-1,1);
    pool.tx=x;pool.ty=y;
    pool.vx=limit(pool.vx*.48+dx*15,-2.5,2.5);
    pool.vy=limit(pool.vy*.48+dy*15,-2.5,2.5);
    for(const p of particles){
      const rx=x-p.x,ry=(y-p.y)/aspect;
      const distance=Math.hypot(rx,ry);
      if(distance>.36)continue;
      const weight=(1-distance/.36)**2;
      const pull=tap?-.92/(distance+.02):3.1;
      const curl=pool.spin*3.2;
      p.vx=limit(p.vx+weight*(rx*pull-ry*curl+dx*6),-3,3);
      p.vy=limit(p.vy+weight*aspect*(ry*pull+rx*curl+dy*6),-3,3);
    }
  }
  function advancePools(dt,energy,accent){
    for(let i=pools.length-1;i>=0;i--){
      const p=pools[i],aspect=p.aspect;
      if(p.point.ended)p.fade+=dt;
      if(p.point.cancelled||p.fade>.67){pools.splice(i,1);continue;}
      p.age+=dt;
      p.accent*=Math.exp(-dt*5);
      const strike=p.beat!==note;
      if(strike){p.beat=note;p.accent=Math.max(.35,noteStrength);}
      const speed=Math.hypot(p.vx,p.vy);
      const kick=limit(p.accent+accent*.5+energy*.48,0,1.35);
      // A soft lag lets the pool catch up on turns. On lift the whole
      // whirl keeps its momentum and separates into falling satellites.
      if(p.fade>0){
        p.x+=p.vx*dt;
        p.y+=p.vy*dt*aspect;
        p.vy-=dt*1.95;
      }else{
        const follow=1-Math.exp(-dt*22);
        p.x=lerp(p.x,p.tx,follow);p.y=lerp(p.y,p.ty,follow);
      }
      p.x=limit(p.x,-.47,.47);p.y=limit(p.y,-.5+.03*aspect,.5-.03*aspect);
      p.vx*=Math.exp(-dt*4);p.vy*=Math.exp(-dt*4);
      p.spin*=Math.exp(-dt*2);
      p.angle+=dt*(2.5+5*kick+speed*2+9*p.spin);
      p.trail-=dt;
      if(p.fade===0&&(strike||p.age===dt||(speed>.2&&p.trail<=0))){
        p.trail=.066;
        const count=strike||p.age===dt?7:2;
        for(let j=0;j<count;j++){
          const a=p.angle+6.283*j/count+Math.sin(j*4+p.age)*.43;
          const force=(.24+kick*.56+speed*.23)*(.76+.23*Math.cos(j*2.4+p.age));
          scatter(p.x,p.y,p.vx*.45+Math.cos(a)*force,
            (p.vy*.45+Math.sin(a)*force)*aspect,.008+.01*(.5+.5*Math.sin(a*7)),.38+kick*.22);
        }
      }
      p.kick=kick;
    }
  }
  function drawPools(active){
    for(const p of pools){
      const scale=1-ease(.06,.67,p.fade);
      for(let j=0;j<7;j++){
        const a=p.angle+j*2.4+Math.sin(p.age*4+j)*.5;
        const orbit=j===0?0:(.038+.013*(j%3)+.033*p.kick+.13*p.fade)*(.86+.26*Math.cos(a*2+p.age));
        const radius=(j===0?.049+.014*p.kick:.015+.014*(.5+.5*Math.sin(a+p.age*3)))*scale;
        const k=active++*4;
        positions[k]=limit(p.x+Math.cos(a)*orbit,-.5+radius,.5-radius);
        positions[k+1]=limit(p.y+Math.sin(a)*orbit*p.aspect,-.5+radius*p.aspect,.5-radius*p.aspect);
        positions[k+2]=radius; positions[k+3]=0;
        stretch[k]=p.vx-Math.sin(a)*orbit*7;stretch[k+1]=(p.vy+Math.cos(a)*orbit*7)*p.aspect;
        stretch[k+2]=1+Math.min(.55,Math.hypot(p.vx,p.vy)*.21+p.kick*.13);stretch[k+3]=.16;
      }
    }
    return active;
  }
  function resetHand(){
    inHand=false;
    sweepX=sweepY=toss=0;
  }
  // Peel a few beads off the moving edge, carrying the direction of the
  // wrist. They use the music droplets' flight, collision and return paths.
  function castBeads(gx,gy,strength){
    lastCast=time;
    const angle=Math.atan2(sweepY,sweepX);
    const amount=Math.min(count-coreCount,3+Math.floor(strength*4));
    for(let i=0;i<amount;i++){
      const drop=particles[coreCount+i];
      if(drop.flight>0)continue;
      const origin=particles[i%coreCount];
      const axis=angle+(i/Math.max(1,amount-1)-.5)*.84;
      const speed=(.8+1.5*drop.seed)*strength;
      drop.x=origin.x;
      drop.y=origin.y;
      drop.vx=origin.vx*.48+Math.cos(axis)*speed-gx*.75;
      drop.vy=origin.vy*.48+Math.sin(axis)*speed-gy*.75;
      drop.lift=.46+.52*strength;
      drop.flight=.19+.18*drop.seed;
      drop.hang=.41+.28*drop.seed;
      drop.trail=.04+.05*drop.seed;
    }
  }
  let direction=1;
  let jetAngle=0, jetCount=3, plume=0, shear=0;
  let crownStart=-5, crownAngle=0, crownPower=0;
  const form={amount:0,kind:0,x:0,y:0,angle:0,phase:0,beat:0,echo:0,bright:0,flow:0,guides:particles,
    facing:1,variation:0,strike:0,reach:0,tear:0,tips:new Float32Array(2*24),tipCount:0};

  let history=[], dealt=0, markIn=75+random()*375, checkpoint=5, restored=false;
  let counted=false;
  let period=0, regularity=0, previousAttack=-2, singing=0, rhythm=0, colourMean=0;
  // Only short-lived numerical state crosses the bridge. No audio, user
  // or station data. A remounted artwork resumes the same listening run.
  function restore(value){
    if(restored||shape||!value||typeof value!=='string'||value.length>360)return;
    try{
      const [recent,index,savedDelay,intro,size,reedDelay,wasReeds]=JSON.parse(value);
      const delay=savedDelay??markIn;
      if(!Array.isArray(recent)||recent.length>library||
        !recent.every(id=>brushIds.includes(id))||
        !Number.isInteger(index)||index<0||index>=library||index>recent.length||
        !Number.isFinite(delay)||(delay<0&&delay!==-1)||delay>450)return;
      restored=true;
      // Old builds may already have appended radio IDs to an almost
      // exhausted smaller deck. Only the recorded library size can tell
      // us that the position still describes a full mixed draw.
      const legacy=size!==library&&recent.length>12;
      history=legacy?recent.slice(-52):recent;
      dealt=legacy?0:index;
      markIn=delay===-1?-1:Math.max(0,delay-energyTime);
      heardIntro=intro===true;
      if(Number.isFinite(reedDelay)&&reedDelay>=0&&reedDelay<=120)nextReeds=reedDelay;
      afterReeds=wasReeds===true;
    }catch{ /* Ignore an interrupted snapshot. */ }
  }
  function save(){
    checkpoint=energyTime+5;
    remember?.(JSON.stringify([history,dealt,markIn,heardIntro,library,Math.max(0,nextReeds-energyTime),afterReeds]));
  }

  // Learn the spacing of actual attacks. Allow a skipped beat or a single
  // subdivision, but drop the estimate on a change of phrase or a long gap.
  function hearAttack(now,melody,attack){
    const gap=now-previousAttack;
    if(gap<.19)return;
    previousAttack=now;
    singing=lerp(singing,melody/(melody+attack*4+.035),.33);
    if(gap>1.45){period=regularity=0;return;}
    if(!period){period=gap;return;}
    const relative=gap/period;
    const candidate=relative>1.8&&relative<2.2?gap*.5:relative>.44&&relative<.56?gap*2:gap;
    const close=Math.abs(candidate-period)<period*.18;
    regularity=lerp(regularity,close?1:0,close?.28:.49);
    period=close?lerp(period,candidate,.26):gap;
  }

  // Leave a dozen choices at the seam between decks, then exclude every
  // brush already dealt in this deck.
  function chooseForm(){
    if(markIn===0){
      form.facing=1;
      form.variation=0;
      return signature;
    }
    const fresh=1-ease(.16,.88,inkAge);
    const colour=limit(.65*colourMean+.42*timbre+fresh*(inkTreble*.44-inkBass*.58),-1,1);
    const character=limit(2*rhythm-1+fresh*inkBass*.34-singing*.7,-1,1);
    const chosen=pickMixedInk(random,history,dealt,colour,character,afterReeds||shape===listeningEar||!history.length);
    form.facing=random()>.5?1:-1;
    form.variation=2*random()-1;
    return chosen;
  }

  function updateForm(dt,reduced,listened,paused){
    const onset=note!==seenNote;
    seenNote=note;
    const audible=!paused&&presence>.26&&(signalAge>.5||detailAge>.4);
    const pull=pullPending&&audible;
    pullPending=false;
    if(reduced){
      shapeWeight=gathering=shapeEnd=form.tear=0;
      releaseSpan=0;
      pullAt=-10;
      return;
    }
    if(audible){
      energyTime+=listened;
      colourMean=lerp(colourMean,timbre,1-Math.exp(-dt*.93));
      if(time-previousAttack>1.45)singing*=Math.exp(-dt*1.6);
      const groove=time-previousAttack<1.45?regularity*(1-ease(.42,1.2,period)*.52):0;
      rhythm=lerp(rhythm,groove,1-Math.exp(-dt*2));
      if(markIn>0)markIn=Math.max(0,markIn-listened);
      if(markIn>=0&&energyTime>=checkpoint)save();
      lastSound=time;
    }
    // Let the first radio phrase trace a listening ear once per app run.
    // This short prelude doesn't spend a drawing or move the signature clock.
    if(audible&&radioSignal&&!heardIntro&&!shape&&energyTime>.85&&
       (onset||energyTime>1.75)&&markIn!==0){
      shape=listeningEar;
      form.facing=1;
      form.variation=0;
      counted=false;
      shapeStart=time;
      shapeEnd=time+3.1;
      gathering=.06;
      form.tear=0;
    }
    // Start on a musical accent. A sustained note still gets a slower,
    // continuous opening when there are no distinct attacks to wait for.
    if(audible&&((pull&&!shapeEnd)||(energyTime>=nextShape&&(onset||energyTime-nextShape>1.55)))){
      shape=chooseForm();
      counted=false;
      shapeStart=time;
      // A regular pulse shortens the breath between drawings. A sustained
      // phrase gives the strokes longer to unfurl. Always wait for real input.
      shapeEnd=time+4.4+random()*2.1+singing*.85;
      nextShape=energyTime+14+random()*9+singing*2-rhythm*3;
      gathering=.05;
      form.tear=0;
    }
    if(pull){
      pullAt=time;
      nextPull=energyTime+34+random()*21;
      impulse=0;
      crownPower=0;
      // Brake the flying beads on the downbeat without aiming every drop
      // at one pixel. Their tangential motion feeds the forming branches.
      for(const drop of particles){
        drop.flight*=.23;
        drop.hang*=.28;
        const dx=centerX-drop.x,dy=centerY-drop.y;
        const pull=drop.main?2.1:2.9+drop.seed;
        drop.vx=drop.vx*.24+dx*pull-dy*inkDirection*1.1;
        drop.vy=drop.vy*.24+dy*pull+dx*inkDirection*1.1;
      }
    }
    if(!shape||!shapeEnd)return;
    const age=time-shapeStart;
    const strike=onset?inkPower:0;
    if(age<dt*.5){
      releaseSpan=0;
      reedEnd=Math.min(reedEnd,time+.47);
      for(let i=0;i<count;i++){
        const d=particles[i];
        d.distance=Infinity;
        d.shed=false;
        if(d.main||d.r>.002)continue;
        // Draw fresh beads out of the existing wet edge. Visible drops
        // always keep their actual place, including the ones at the glass.
        const origin=particles[i%coreCount];
        d.x=origin.x;
        d.y=origin.y;
        d.vx=origin.vx*.38+d.sectorX*3.1;
        d.vy=origin.vy*.38+d.sectorY*3.1;
      }
    }
    const finish=age>3.1&&time-lastBreak<.08&&strike>.68;
    const silence=time-lastSound>.21;
    if(!releaseSpan&&(finish||time>=shapeEnd||silence)){
      releaseTime=time-dt;
      releaseSpan=silence?.49:finish?.84:1.26;
    }
    if(releaseSpan){
      // The hit launches beads immediately, while different sections of
      // the wet outline pinch off over the following beat. Never rewind.
      form.tear=Math.min(1,(time-releaseTime)/releaseSpan);
      shapeWeight=form.reach*(1-ease(.04,1,form.tear));
      if(form.tear===1)shapeEnd=0;
      return;
    }
    // Each attack opens another part of the drawing. Retain the progress
    // between notes instead of restarting a scale animation on every kick.
    const intro=shape===listeningEar;
    gathering=Math.min(1,gathering+dt*(intro?.68:.33)+(onset?.10+.13*strike:0));
    const impact=time-pullAt;
    // Keep the contraction precisely on the downbeat. Let pigment travel
    // from that contraction into the details before the whole figure reads.
    if(impact<1)gathering=Math.max(gathering,ease(.02,.84,impact));
    const opening=Math.min(gathering,.09+age*(impact<1?1.32:.92));
    shapeWeight=lerp(shapeWeight,opening,1-Math.exp(-dt*9));
  }

  function launchDrops(release,bassHit,midHit,highHit,rested,melodic=false){
    // Low kicks pull opposing lobes apart. Brighter attacks fan out in
    // narrower jets. Retain the trajectory of any still-airborne droplets.
    jetAngle+=2.399963+random()*.66+midHit;
    shear=limit((bassHit-midHit)*2.5+.34,0,1);
    plume=limit((highHit+midHit*.6-bassHit*.48)*2.1+random()*.44,0,1);
    jetCount=shear>.68?2:3+Math.floor(random()*4);
    const spread=ease(.36,.92,release);
    const fraction=(.32+.68*spread)*(rested?1:.27+random()*.46);
    const sweep=melodic?0:rested?1:random();
    const fan=sweep<.34;
    if(fan)jetCount=1;
    // Let a rising or falling phrase peel a spray from the corresponding tip.
    if(melodic){
      jetAngle=(inkDirection>0?0:Math.PI)+inkDirection*(contour*.8+(random()-.5)*.54);
      plume=.23;
    }
    // When the next strike catches the liquid on its return, pull the
    // core into uneven radial tips. Leave time to recombine between crowns.
    if(!rested&&time-crownStart>2.45&&release>.57&&
       (shear<.72||plume>.36||(sweep>.40&&sweep<.64))){
      crownStart=time;
      crownAngle=jetAngle;
      crownPower=release;
      jetCount=6;
    }
    for(let i=coreCount;i<count;i++){
      const drop=particles[i];
      const index=i-coreCount;
      const leading=release>.8&&sweep>.73&&index<4;
      if(!leading&&(drop.flight>.08||random()>fraction))continue;
      const jet=(index%jetCount)/jetCount;
      const angle=jetAngle+jet*Math.PI*2+(random()-.5)*(.52+plume*.59+(fan?.62:0));
      const speed=(.48+release*2.7)*(.52+random()*.70);
      let vx=Math.cos(angle)*speed;
      let vy=(Math.sin(angle)*(1-plume*.6)+plume*.71)*speed;
      if(leading){
        const axis=index*Math.PI*.5+(random()-.5)*.92;
        const push=(2.84+random()*.72)*release;
        vx=Math.cos(axis)*push;
        vy=Math.sin(axis)*push;
      }
      if(drop.lift<.18){
        const origin=particles[i%coreCount];
        drop.x=lerp(origin.x,centerX,.23);
        drop.y=lerp(origin.y,centerY,.23);
        // Use the exposed edge of the last visible stroke facing this jet.
        // Keep some of the ink coming from the centre of the splash.
        if(form.amount>.55&&index%3!==0){
          let reach=0;
          for(let j=0;j<form.tipCount;j+=2){
            const x=form.tips[j],y=form.tips[j+1];
            const distance=(x-form.x)*vx+(y-form.y)*vy;
            if(distance<=reach)continue;
            reach=distance;
            drop.x=x;
            drop.y=y;
          }
        }
      }
      drop.lift=Math.max(drop.lift,release*(.79+random()*.31));
      drop.flight=.13+release*.31+random()*.10;
      drop.hang=Math.max(drop.hang,.34+release*.54+drop.seed*.59);
      drop.trail=.035+random()*.06;
      drop.vx=vx+velocityX*.30;
      drop.vy=vy+velocityY*.30+release*.20;
    }
  }

  // Compare a short timbre envelope to the phrase behind it. This reacts to
  // changes within the mid band even if the broadcaster holds the level flat.
  function hearMelody(brightness,mid,treble,interval,audible){
    if(!audible){
      brightnessFast=brightnessSlow=movement=contour=articulation=lastMelody=melodicCharge=0;
      return 0;
    }
    if(!articulation)brightnessSlow=brightnessFast=brightness;
    articulation=Math.min(1,articulation+interval);
    brightnessFast=lerp(brightnessFast,brightness,1-Math.exp(-interval*25));
    brightnessSlow=lerp(brightnessSlow,brightness,1-Math.exp(-interval*4.8));
    const change=brightnessFast-brightnessSlow;
    contour=limit(change*16,-1,1);
    const tilt=Math.abs(change);
    // A gain-only pulse in speech is already handled by the syllable detector.
    const rise=Math.max(0,(mid-previous[1])/(.09+slow[1]),(treble-previous[2])/(.09+slow[2])*.63);
    const motion=tilt+Math.min(.045,rise*.10)*ease(.005,.022,tilt);
    const score=ease(Math.max(.003,movement*1.25),Math.max(.014,movement*2.4),motion);
    movement=lerp(movement,Math.min(motion,.12),1-Math.exp(-interval*1.9));
    // Only the leading edge of each change can count as a note.
    const accent=score>lastMelody+.08&&articulation>.23?score:0;
    lastMelody=score;
    melodicCharge*=Math.exp(-interval*.45);
    return accent;
  }

  // The colour renderer samples more slowly than the meter. Latch each
  // attack until the next paint without advancing the black ink simulation.
  const pulse={id:0,power:0,low:0,high:0,bend:0};
  let lastPulse=-Infinity,meanEdge=0,lastEdge=0;
  function excite(bass,mid,treble,now,level=bandLevel(bass,mid,treble),ferrofluid=true,brightness,source){
    radioSignal=ferrofluid&&source==='stream';
    const continuous=lastSample>0&&now-lastSample<=360;
    const interval=lastSample?limit((now-lastSample)/1000,.008,.15):.032;
    if(lastSample&&now-lastSample>360){
      signalAge=average=contrast=previousLevel=detailAge=phrase=articulation=melodicCharge=movement=lastMelody=0;
      period=regularity=rhythm=singing=0;
      previousAttack=-2;
      slow.fill(0);
      previous.fill(0);
    }
    lastSample=now;
    const energy=bandLevel(bass,mid,treble);
    signalAge=energy>.028?Math.min(3,signalAge+interval):Math.max(0,signalAge-interval*4.4);
    const bassHit=Math.max(0,bass-slow[0],(bass-previous[0])*1.14);
    const midHit=Math.max(0,(mid-previous[1])*1.18,mid-slow[1]);
    const highHit=Math.max(0,treble-slow[2],treble-previous[2]);
    const levelHit=Math.max(level-average,level-previousLevel,0);
    const attack=Math.max(bassHit*.72+midHit*.22+highHit*.10,bassHit*.81,levelHit*.75);
    // Measure quiet passages against their own recent level. Midrange changes
    // follow syllables even with only the three native frequency bands.
    const floor=bandLevel(slow[0],slow[1],slow[2]);
    // Don't promote broadband hiss or an unmeasured input to a melody.
    const measured=Number.isFinite(brightness);
    toneWeight=ferrofluid&&measured?1-ease(.65,.94,brightness):0;
    const audible=ease(.009,.032,inkActivity(energy,mid,level,toneWeight));
    // On a legacy three-band feed the ratio is only useful for a sustained
    // midrange lead. Don't mistake isolated high percussion for a melody.
    const colour=measured?limit(brightness,0,1):treble/(.004+mid+treble);
    const hasTone=measured||(mid>bass&&mid+treble>.07);
    const inflection=hearMelody(colour,mid,treble,interval,hasTone&&audible>.3&&level>.035);
    const melody=ferrofluid?inflection:0;
    detailAge=limit(detailAge+interval*(audible>.08?1:-1.6),0,1.3);
    phrase=lerp(phrase,energy,1-Math.exp(-interval*1.6));
    const soft=ferrofluid?1-ease(.10,.255,phrase):0;
    // A soft onset after silence can bend the ink immediately. A station
    // opening at full volume still needs to warm up before it can scatter.
    const firstNote=continuous&&floor<.009&&energy<.225?1:0;
    const detail=soft*audible*Math.max(firstNote,ease(.08,.38,detailAge));
    const flux=(bassHit*.44+midHit*.52+highHit*.24)/(.042+floor);
    const ripple=detail*ease(.04,.57,flux);
    breath=Math.max(breath,ripple);
    flex=Math.max(flex,limit(attack*1.95,0,.78));
    twist=lerp(twist,limit((midHit-bassHit)*2.1+(treble-mid)*.47,-1,1),.26);
    const pressure=ease(.44,.86,level);
    const threshold=Math.max(.105,contrast*2.3+.038);
    const accent=attack>threshold || (pressure>.72&&attack>Math.max(.094,contrast*1.9+.031));
    // A crisp high note can ripple the surface without triggering a burst.
    // The slow envelope may stay raised through a note's decay. Require
    // a fresh increase before that envelope can trigger a second fold.
    const rise=Math.max(0,bass-previous[0])*.44+Math.max(0,mid-previous[1])*.52+Math.max(0,treble-previous[2])*.24;
    if(!ferrofluid&&continuous){
      // Follow the rising edge, not the sustained volume. A talk station
      // and a heavily compressed song have very different noise floors.
      const lowRise=Math.max(0,bass-previous[0]),highRise=Math.max(0,treble-previous[2]);
      const edge=Math.hypot(lowRise,Math.max(0,mid-previous[1]),highRise,Math.max(0,level-previousLevel));
      meanEdge=lerp(meanEdge,Math.min(edge,.65),1-Math.exp(-interval*3));
      // On a quiet legato phrase the pitch can move at constant gain.
      // Trust an estimated colour only during a steady midrange lead.
      const tonal=measured||(mid>treble&&mid>bass&&meanEdge<.01);
      const change=tonal&&edge<.035&&level>=previousLevel-.012&&
        inflection>lerp(.24,.46,ease(.04,.12,floor));
      // Do not let a softer leading syllable mask the beat that follows.
      const recovered=now-lastPulse>=92||(now-lastPulse>=60&&edge>Math.max(.11,lastEdge*1.6));
      if(level>.025&&recovered&&(edge>Math.max(.017,meanEdge*2.1)||change)){
        lastEdge=edge;
        lastPulse=now;
        pulse.id++;
        const relative=rise/(.052+floor);
        // A simultaneous low and bright attack carries the body of a
        // snare. A lone high note still makes a much finer stroke.
        const snap=8*Math.sqrt(lowRise*highRise)*ease(.45,.75,colour);
        pulse.power=limit(.095+Math.max(edge*1.3,lowRise*2,snap,change ? .50*inflection : 0,.59*relative),0,1);
        pulse.low=ease(.03,.38,bassHit+levelHit*.23);
        pulse.high=Math.max(ease(.021,.34,highHit+.21*midHit),inflection);
        pulse.bend=contour;
      }
    }else{
      meanEdge=0;
      lastPulse=-Infinity;
    }
    const onset=ripple*ease(.015,.09,rise/(.042+floor));
    const notePulse=ferrofluid?Math.max(attack,highHit*.18,onset*.20,melody*.23):attack;
    const clearNote=signalAge>.26&&notePulse>Math.max(.048,contrast*1.53+.022);
    const newNote=time-lastNote>.115&&(clearNote||onset>.32||melody>.46);
    if(newNote){
      note++;
      lastNote=time;
      noteStrength=limit(notePulse*2.65+.14,0,1);
    }
    // Impulses must not accumulate on the suspended particle field.
    if(ferrofluid&&newNote){
      if(rise>.003||melody>.46)hearAttack(time,melody,attack);
      inkAge=0;
      inkPower=noteStrength;
      inkDirection=melody>.46&&Math.abs(contour)>.10?Math.sign(contour):note%2===0?-1:1;
      inkBass=ease(.04,.40,bassHit+levelHit*.30);
      inkTreble=Math.max(ease(.02,.30,highHit+midHit*.30),ripple*.78,melody);
      if(melody>.35)melodicCharge=Math.min(3,melodicCharge+melody);
      // Occasionally let the moving lobes stand up into a bank of reeds.
      // A fresh phrase or accent is necessary. A held pitch can't start it.
      if(!shapeEnd&&!afterReeds&&energyTime>nextReeds&&detailAge>.5&&dealt<library-2&&
        themes[history[history.length-1]]!==3&&markIn!==0&&
        (melody>.46||inkPower>.37||regularity>.45)&&energyTime<nextShape-.95){
        reedStart=time;
        reedEnd=time+limit(period||.52,.32,.76)*(3+regularity)+.68;
        nextReeds=energyTime+75+45*random();
        afterReeds=true;
        save();
      }
      for(let i=0;i<coreCount;i++){
        const drop=particles[i];
        const along=coreCount===1?0:i/(coreCount-1)*2-1;
        drop.vx+=along*inkPower*(.49+inkBass*.59);
        drop.vy+=(1-Math.abs(along)*.68)*inkPower*(.48+inkTreble*.44)*inkDirection;
      }
    }
    const percussive=signalAge>.70&&accent&&Math.max(energy,level)>.18&&time-lastBreak>lerp(1.19,.79,pressure);
    const melodic=newNote&&melody>.46&&melodicCharge>1.25&&detailAge>.70&&time-lastBreak>1.55;
    // A rare fortissimo near an opening draws the scattered ink in, rather
    // than triggering the usual outward jets. Never react to a held level.
    const nearDrawing=shapeEnd ? shape!==listeningEar&&time-shapeStart<1.12&&shapeWeight<.65
      : energyTime>=nextShape-1.6;
    if(ferrofluid&&percussive&&continuous&&nearDrawing&&energyTime>=nextPull&&
       pressure>.76&&attack>.22&&(rise>.085||level-previousLevel>.25)){
      pullPending=true;
      lastBreak=time;
      melodicCharge=0;
    }else if(ferrofluid&&(percussive||melodic)){
      const release=percussive?limit(.24+ease(.075,.37,attack)*.54+pressure*.22+levelHit*.33,0,1)
        :.31+melody*.22+Math.abs(contour)*.13+pressure*.07;
      impulse=Math.max(impulse,release);
      direction=random()>.5?1:-1;
      launchDrops(release,bassHit,midHit,highHit,time-lastBreak>1.65,!percussive);
      melodicCharge=0;
      lastBreak=time;
    }
    const bands=[bass,mid,treble];
    for(let i=0;i<3;i++){
      slow[i]=lerp(slow[i],bands[i],1-Math.exp(-interval*5.2));
      previous[i]=bands[i];
    }
    average=lerp(average,level,1-Math.exp(-interval*1.85));
    previousLevel=level;
    contrast=lerp(contrast,Math.min(attack,.26),1-Math.exp(-interval*2.3));
  }

  let lastFountain=-10;
  function release(power,count=46){
    lastFountain=time;
    for(let i=0;i<count;i++){
      const a=(i+random()*.65)*2*Math.PI/count;
      const speed=(1.1+random()*1.22)*(1+power*.4);
      scatter(centerX,centerY,Math.cos(a)*speed,Math.sin(a)*speed+.28,
        .004+.016*random(),.74+random()*.86);
    }
  }
  function step(dt,inputs,reduced,beatOnly=false,listened=dt,paused=false,pushX=0,pushY=0,portrait=0,meterDrift=0){
    form.portrait=portrait;
    time+=dt;
    inkAge+=dt;
    noteStrength*=Math.exp(-dt*5.7);
    if(!paused||reduced||beatOnly)resetHand();
    if(beatOnly){
      pullPending=false;
      seenNote=note;
      return {note,noteStrength,pulse};
    }
    const [gravityX,gravityY,bass,mid,treble,level=bandLevel(bass,mid,treble)]=inputs;
    const inkAccent=reduced?0:inkPower*Math.exp(-inkAge*5.4);
    const energy=bandLevel(bass,mid,treble);
    // Hold the fluid up across word gaps, then let gravity reclaim it.
    const activity=inkActivity(energy,mid,level,toneWeight);
    const lift=ease(.008,.045,activity)*(.58+.42*ease(.025,.16,activity));
    presence=reduced?0:lerp(presence,lift,1-Math.exp(-dt*(lift>presence?21:6.5)));
    breath=reduced?0:breath*Math.exp(-dt*5.6);
    const quiet=1-ease(.11,.26,phrase);
    const support=presence*quiet;
    const buoyancy=reduced?0:Math.min(.90,Math.max(ease(.017,.30,energy)*.90,presence*.83+breath*.24));
    const tone=energy>.018?limit((mid-bass*.64+treble*.30)/(energy+.15),-.8,1):0;
    timbre=lerp(timbre,(mid-bass+treble*.36)/(.055+bass+mid+treble),1-Math.exp(-dt*9));
    flex*=Math.exp(-dt*3.0);
    twist*=Math.exp(-dt*1.85);
    impulse*=Math.exp(-dt*2.8);
    updateForm(dt,reduced,listened,paused);
    const burst=reduced?0:impulse;
    split=lerp(split,burst,1-Math.exp(-dt*9));
    const currentStrength=reduced?0:Math.max(ease(.035,.23,energy),Math.min(1,presence*1.23+breath*.3));
    const stretchTarget=currentStrength*limit(.47+.25*Math.sin(time*.83+tone*1.6)+
      .19*Math.cos(time*.37+1.8)+flex*.60+burst*.21,.19,1);
    extension=lerp(extension,stretchTarget,1-Math.exp(-dt*(stretchTarget>extension?5.8:2.9)));
    const bendTarget=currentStrength*(Math.sin(time*.51+tone*1.2)*.92+Math.cos(time*1.34)*.33+twist*.90+contour*.83
      +support*(timbre*.63+breath*inkDirection*.84));
    bend=lerp(bend,bendTarget,1-Math.exp(-dt*4.1));

    // Gravity pulls the resting pool to the first wall in its direction.
    const hand=paused&&!reduced;
    const gx=reduced?0:limit(gravityX+meterDrift*.29*Math.sin(time*1.72),-1,1);
    const gy=reduced?-1:!hand&&Math.abs(gx)+Math.abs(gravityY)<.15?-.38:gravityY;
    const gravityScale=Math.max(Math.abs(gx),Math.abs(gy),.38);
    const poolX=.365*(hand?poolAxis(gx):gx/gravityScale);
    const poolY=.393*(hand?poolAxis(gy):gy/gravityScale);
    // Pausing, restoring a surface or enabling the sensor isn't a throw.
    // Steer the pool from gravity, but transfer fast changes and actual
    // translation to the individual lobes so the leading edge can break.
    const kickX=hand&&inHand?limit(4.8*(poolX-lastPoolX)+pushX,-1.7,1.7):0;
    const kickY=hand&&inHand?limit(4.8*(poolY-lastPoolY)+pushY,-1.7,1.7):0;
    lastPoolX=poolX;
    lastPoolY=poolY;
    inHand=hand;
    wallStrike=0;
    toss=hand?Math.max(toss*Math.exp(-dt*4),ease(1.7,10,Math.hypot(kickX,kickY)/dt)):0;
    if(hand){
      const decay=Math.exp(-dt*12);
      sweepX=sweepX*decay+kickX;
      sweepY=sweepY*decay+kickY;
      const speed=Math.hypot(sweepX,sweepY);
      if(speed>.86&&time-lastCast>.32)castBeads(gx,gy,Math.min(1,.4+speed*.32));
    }
    if(hand||reduced||presence<.08)reedEnd=-10;
    const reeds=ease(0,.39,time-reedStart)*(1-ease(reedEnd-.57,reedEnd,time))*presence;
    form.reeds=reeds;
    const free=hand||reduced?0:presence*(1-ease(.02,.66,shapeWeight))*(1-reeds);
    // Measure the change within each band. A quiet melody can move a
    // stream sideways even when the station has compressed the volume.
    const decay=Math.exp(-dt*5.8);
    lowWave=Math.max(lowWave*decay,inkAccent*inkBass);
    midWave=Math.max(midWave*decay,breath,inkAccent*(1-inkBass*.68));
    highWave=Math.max(highWave*decay,inkAccent*inkTreble,Math.abs(contour)*presence);
    const articulationNow=Math.min(1,highWave*.93+midWave*.58+lowWave*.52);
    unfurl=lerp(unfurl,articulationNow*free,1-Math.exp(-dt*6.4));
    const sweep=Math.sin(form.phase*.39+timbre*1.6)+.54*Math.sin(form.phase*.83+direction*.3);
    const drift=free*(sweep*(.046+.041*unfurl)+.088*contour+.046*inkAccent*inkDirection);
    const flowX=(Math.sin(time*.49)+Math.sin(time*.181+tone)*.58)*.050*buoyancy+drift;
    const flowY=Math.sin(time*.611+1.4)*.060*buoyancy;
    const pressure=reduced?0:ease(.55,.89,level);
    const afloat=Math.max(buoyancy,shapeWeight*ease(.09,.39,presence)*.96);
    const targetX=lerp(poolX,flowX*(1+pressure*.72)+gx*.10+direction*burst*.073+support*timbre*.067,afloat);
    const climb=portrait*free*(flowY*1.6+contour*.14+burst*.1);
    const targetY=lerp(poolY,.012+flowY*(1+pressure*.47)+gy*.042+burst*.14+breath*.085+climb,afloat);
    if(portrait>.15&&free>.64&&inkAccent>.58&&time-lastFountain>3.6)release(inkAccent,14);
    const gain=hand?135:55+support*96, viscosity=Math.exp(-dt*(hand?15:11+support*6));
    velocityX=(velocityX+(targetX-centerX)*dt*gain)*viscosity;
    velocityY=(velocityY+(targetY-centerY)*dt*gain)*viscosity;
    centerX+=velocityX*dt;
    centerY+=velocityY*dt;
    const sideGravity=ease(-.22,.22,Math.abs(gx)-Math.abs(gy));
    const flow=presence*(1-ease(.16,.315,phrase))*(1-ease(.02,.28,burst))*ease(.04,.40,detailAge);
    const sway=reduced?0:(Math.sin(time*.71)+.47*Math.sin(time*1.47+tone))*buoyancy;
    const spin=sway*(.36+extension*.27)+twist*.52+flow*(.46*Math.sin(time*1.07)+timbre*.48);
    const cos=Math.cos(spin),sin=Math.sin(spin);
    const breakSpread=ease(.33,.86,burst);
    const jetRotation=jetAngle+direction*(1-burst)*1.3;
    const crownAge=time-crownStart;
    const crown=reduced?0:crownPower*currentStrength*(1-ease(.27,.79,crownAge))*(1-shapeWeight*.85);
    // Pressure thins the contour but never rewinds the drawing on a beat.
    const held=shapeWeight*(1-ease(.15,.83,burst)*.17)*(1-crown*.25);
    form.tipCount=0;
    form.kind=shape;
    form.amount=held;
    // Count what actually formed on screen. A pause, dropout or mode
    // change during the opening must not consume a drawing or the mark.
    if(!paused&&!counted&&held>.82){
      counted=true;
      if(shape===listeningEar)heardIntro=true;
      else if(shape===signature)markIn=-1;
      else{
        afterReeds=false;
        history.push(shape);
        if(history.length>library)history.shift();
        dealt=(dealt+1)%library;
      }
      save();
    }
    if(!form.tear)form.reach=shapeWeight;
    form.flow=flow*(1-held)*(1-reeds);
    // A phrase can climb or fall without getting louder. Let the leading
    // edge tip into that change even while the silhouette is fully open.
    form.angle=spin*.48+gx*.25+contour*singing*.19;
    form.strike=inkAccent;
    form.beat=lerp(form.beat,Math.max(inkAccent,breath*.77),1-Math.exp(-dt*23));
    form.echo=lerp(form.echo,form.beat,1-Math.exp(-dt*4));
    form.bright=lerp(form.bright,limit(.28+timbre*.7+treble*.51,0,1),1-Math.exp(-dt*7));
    // Let the return stroke follow half a cycle per pulse when the meter
    // is reliable. Never synthesize a strike between incoming audio samples.
    const freePace=1.55+mid*.9+form.beat*4+form.bright;
    form.phase+=dt*lerp(freePace,Math.PI/Math.max(.38,period),rhythm*.62);
    form.x=form.y=0;
    let moving=Math.abs(targetX-centerX)+Math.abs(targetY-centerY)>.002||burst>.01||inkAccent>.004||shapeWeight>.002||extension>.002||presence>.002;

    const inward=1-ease(.03,.24,time-pullAt);
    const forming=!paused&&!reduced&&shapeWeight>.035;
    const coil=.5+.5*Math.sin(form.phase*.51+1.6*timbre);
    const fracture=free*ease(.18,.79,unfurl)*(.54+.46*Math.cos(form.phase*.93));
    const reedAngle=spin*.23+contour*.12;
    for(let i=0;i<count;i++){
      const drop=particles[i];
      drop.flight=Math.max(0,drop.flight-dt);
      drop.hang=Math.max(0,drop.hang-dt);
      // Separate at the ink's actual position, once per bead. Outlying
      // fragments arc into the glass while later ones curl into the wake.
      if(forming&&!drop.main&&!drop.shed&&drop.distance<Infinity&&
        form.tear>.12+.54*drop.seed&&form.tear<.84&&presence>.36){
        drop.shed=true;
        if(drop.flight===0&&drop.lift<.32){
          const x=drop.x-centerX,y=drop.y-centerY;
          const angle=Math.atan2(y,x)+inkDirection*(.17+.54*drop.seed);
          const speed=.45+.66*(1-drop.seed)+.46*inkAccent;
          drop.vx=drop.vx*.48+Math.cos(angle)*speed;
          drop.vy=drop.vy*.48+Math.sin(angle)*speed;
          drop.lift=.58+.24*drop.seed;
          drop.flight=.19+.12*(1-drop.seed);
          drop.hang=.41+.28*drop.seed;
        }
      }
      const freeFlight=reduced||drop.main?0:ease(0,.15,drop.flight);
      const suspension=reduced||drop.main?0:ease(0,.31,drop.hang);
      let aimX,aimY,r,tip=0,axis=0,reedHeight=0;
      if(drop.main){
        const edge=Math.sin(drop.angle*2+time*.91)+.46*Math.cos(drop.angle*3-time*1.49);
        const wave=buoyancy*(.011+.028*flex+.006*treble);
        const along=coreCount===1?0:(i/(coreCount-1))*2-1;
        const tail=Math.sin(time*.57+tone)*along;
        const waveTime=(inkAge-.045-(along*inkDirection+1)*.056)/.105;
        const fold=reduced?0:inkPower*Math.exp(-waveTime*waveTime);
        const curl=flow*(.5+.5*Math.sin(time*1.85+1.25*timbre));
        const ribbonX=along*(.115+extension*.169+inkAccent*(.091+inkBass*.115)+flow*.044)
          +tail*.027*extension-curl*along*along*along*.121;
        const ribbonY=(along*along-.42)*bend*(.080+extension*.108)
          +along*twist*.090+Math.sin(along*4.2-time*1.55)*(.020+.038*flex)
          +fold*inkDirection*(.074+inkTreble*.084)*(1-Math.pow(Math.abs(along),3)*.65)
          +flow*(.046+.061*breath)*Math.sin(along*4.1-time*1.67+timbre*1.36)
          +curl*(along*along-.42)*(.20+.076*breath);
        const ribbon=ease(.09,.82,extension+inkAccent*.79+flow*.47);
        let dx=lerp(drop.dx*(1.22+flex*.45)+wave*edge,ribbonX,ribbon);
        let dy=lerp(drop.dy*(.79+mid*.40+tone*.48)+wave*Math.cos(drop.angle+time*1.58),ribbonY,ribbon);
        // A curling current travels down the length of the ribbon. Let a
        // change of tone open two moving necks instead of stretching a rod.
        if(free>.001){
          const arc=along*4.9+form.phase*.91;
          const loop=along*3.1+form.phase*.52;
          const spread=free*(.073+.102*unfurl);
          dx+=along*spread+free*(.043+.078*coil)*Math.sin(loop);
          dy+=free*(.068*Math.sin(arc)+(.032+coil*.085)*Math.cos(loop)+
            .115*unfurl*Math.sin(arc*.57+along*1.8));
          dx+=fracture*.091*Math.tanh(7*Math.sin(arc*.79));
          dy+=fracture*.082*Math.cos(arc*1.52);
        }
        const lobe=jetRotation+Math.floor(i*jetCount/coreCount)*2*Math.PI/jetCount;
        const reach=burst*(.082+breakSpread*.17)*(.41+.76*drop.seed);
        dx+=reach*Math.cos(lobe)*(1+shear*.4);
        dy+=reach*(Math.sin(lobe)+plume*(along*1.6-.32));
        // Draw the free lobes in towards a tapered spine while their ink
        // feeds the finer strands. The springs still carry each note through it.
        dx=lerp(dx,drop.dx*.085+fold*along*.017,held);
        dy=lerp(dy,shape===1?along*.088:drop.dy*.14,held);
        if(crown>.001){
          const outer=i>0&&i%2===0;
          const branch=Math.floor((i-1)/2);
          const pulse=inkAccent*(.61+inkTreble*.39);
          axis=crownAngle+branch*Math.PI/3+crownAge*direction*.69+(drop.seed-.5)*.32;
          const length=i===0?0:outer?.162+.061*drop.seed+pulse*.11:.083+pulse*.04;
          dx=lerp(dx,Math.cos(axis)*length,crown);
          dy=lerp(dy,Math.sin(axis)*length,crown);
          tip=outer?crown*ease(.08,.26,crownAge):0;
          axis+=spin;
        }
        const stretchedX=lerp(dx*lerp(1.75,.46,sideGravity),dx,buoyancy);
        const stretchedY=lerp(dy*lerp(.45,1.75,sideGravity),dy,buoyancy);
        aimX=centerX+stretchedX*cos-stretchedY*sin;
        aimY=centerY+stretchedX*sin+stretchedY*cos;
        if(hand){
          const crest=toss*(.025+.15*drop.seed*drop.seed);
          aimX=lerp(aimX,poolX+stretchedX,.48)-gx*crest;
          aimY=lerp(aimY,poolY+stretchedY,.48)-gy*crest;
          const inertia=.57+1.04*drop.seed;
          drop.vx+=kickX*inertia;
          drop.vy+=kickY*inertia;
        }
        // A stretched neck loses thickness as the fluid gathers at the tips.
        const neck=.66+Math.abs(along)*.25+tail*.073;
        const drawnTip=ease(.34,.95,Math.abs(along));
        const thickness=lerp(1,neck,ribbon*(1-shapeWeight))*(1-fold*(.13+drawnTip*(.20+inkTreble*.10)));
        const bodyRadius=drop.size*(.94-burst*.14-breakSpread*(.07+.20*drop.seed))*thickness;
        const spine=shape===1?.018-.009*Math.abs(along):(shape===5||shape===6||shape===8||shape>=10?0:.018);
        const nib=1-flow*ribbon*(.16+.70*ease(.46,1,Math.abs(along))+.11*Math.sin(time*1.63+along*6));
        r=lerp(bodyRadius*nib,spine,held);
        r=lerp(r,drop.size*(1.06-tip*.28),crown);
        if(reeds>.001){
          const crest=1-.71*Math.abs(along);
          const low=Math.max(0,-along),high=Math.max(0,along);
          const attack=low*lowWave+(1-low-high)*midWave+high*highWave;
          const band=(low*bass+(1-low-high)*mid+high*treble)/(.085+energy);
          const ripple=.5+.5*Math.sin(2.1*form.phase-i*1.14);
          const offset=.055*Math.sin(form.phase*.81+along*3.2);
          const x=along*(.34+inkAccent*.051);
          aimX=lerp(aimX,centerX+x,reeds);
          aimY=lerp(aimY,centerY+offset+x*reedAngle,reeds);
          reedHeight=1.36+crest*(.44*band+1.72*ripple+2.35*attack);
          r=lerp(r,.026+.015*crest,reeds);
        }
      }else{
        drop.lift*=Math.exp(-dt*lerp(1.69+drop.seed*.37,.26,suspension));
        // Follow a curved path back to a moving lobe.
        const lobe=particles[i%coreCount];
        const curl=drop.lift*(.08+drop.seed*.10)*direction;
        aimX=lobe.x-(drop.y-centerY)*curl;
        aimY=lobe.y+(drop.x-centerX)*curl;
        const drips=buoyancy*ease(.24,.62,treble)*.12;
        r=drop.size*(Math.pow(drop.lift,.82)*1.78+drips);
        if(reduced)r=0;
      }
      if(forming&&drop.distance<Infinity){
        // The last rendered path supplies the anchor, not a generic centre.
        // Preserve the momentum of departing drops until their flight ends.
        const opening=ease(.05,.46,shapeWeight);
        const release=ease(.09+.26*drop.seed,.79,form.tear);
        const caught=opening*(1-release)*(1-freeFlight);
        aimX=lerp(aimX,drop.anchorX,caught);
        aimY=lerp(aimY,drop.anchorY,caught);
        const pigment=drop.size*(drop.main?.66:1.25)*ease(.05,.25,shapeWeight)*
          (1-ease(.34+.22*drop.seed,.92,shapeWeight));
        r=Math.max(r,pigment*(1-freeFlight));
      }
      drop.contact*=Math.exp(-dt*10);
      drop.r=lerp(drop.r,r,1-Math.exp(-dt*12.5));
      const wall=.499-drop.r;
      aimX=limit(aimX,-wall,wall);
      aimY=limit(aimY,-wall,wall);
      const spring=drop.main?(hand?88+drop.seed*76:72+drop.seed*34):lerp(27+drop.seed*29,3.8,suspension)*(1-freeFlight);
      const bind=forming&&drop.distance<Infinity?ease(.07,.55,shapeWeight)*(1-freeFlight):0;
      const force=spring+inward*76+bind*145+(drop.main?reeds*132:0);
      const drag=Math.exp(-dt*((drop.main?(hand?12:9.8):lerp(lerp(5.7,3.6,suspension),1.44,freeFlight))+inward*10+bind*9));
      if(inward>0){
        const gather=inward*(drop.main?.56:.35)*(1-bind);
        aimX=lerp(aimX,centerX+drop.sectorX*.58,gather);
        aimY=lerp(aimY,centerY+drop.sectorY*.58,gather);
      }
      drop.vx=(drop.vx+(aimX-drop.x)*dt*force)*drag;
      drop.vy=(drop.vy+(aimY-drop.y)*dt*force)*drag;
      const gravity=freeFlight*.56+suspension*.26;
      drop.vx+=gx*dt*gravity;
      drop.vy+=gy*dt*gravity;
      drop.x+=drop.vx*dt;
      drop.y+=drop.vy*dt;
      const thrown=toss>.16;
      const canSplash=!reduced&&(buoyancy>.1||thrown);
      if(Math.abs(drop.x)>wall){
        drop.x=Math.sign(drop.x)*wall;
        hitWall(drop,-Math.sign(drop.x),0,canSplash,thrown);
      }
      if(Math.abs(drop.y)>wall){
        drop.y=Math.sign(drop.y)*wall;
        hitWall(drop,0,-Math.sign(drop.y),canSplash,thrown);
      }
      const speed=Math.hypot(drop.vx,drop.vy);
      if(freeFlight>.5&&speed>1.25){
        drop.trail-=dt;
        if(drop.trail<=0){
          const drift=.27+random()*.34;
          scatter(drop.x,drop.y,drop.vx*drift,drop.vy*drift,drop.r*(.14+.26*random()),.27+random()*.30);
          drop.trail=.038+random()*.052;
        }
      }
      if(drop.r>.002)moving=moving||Math.abs(drop.vx)+Math.abs(drop.vy)>.006||Math.abs(drop.r-r)>.001||drop.contact>.01;
      const offset=i*4;
      // The wet edge clings to the wall briefly while the body recoils.
      // Ease back to round before stretching along the new flight direction.
      const cling=ease(.10,.51,drop.contact);
      const rim=.5-drop.r*.24;
      positions[offset]=drop.wallX?lerp(drop.x,-drop.wallX*rim,cling):drop.x;
      positions[offset+1]=drop.wallY?lerp(drop.y,-drop.wallY*rim,cling):drop.y;
      positions[offset+2]=drop.r;
      positions[offset+3]=(drop.z+buoyancy*.16*Math.sin(time*.87+drop.angle))*(1-drop.contact);
      if(drop.main){
        form.x+=drop.x/coreCount;
        form.y+=drop.y/coreCount;
      }
      const squash=drop.contact>.10;
      const strain=ease(.11,drop.main?1.32:2.28,speed)*(1-ease(0,.1,drop.contact));
      stretch[offset]=squash?drop.wallY:drop.vx;
      stretch[offset+1]=squash?-drop.wallX:drop.vy;
      stretch[offset+2]=squash?1+cling*drop.contact*1.45:1+strain*(drop.main?.77:1.04);
      stretch[offset+3]=squash?0:strain*.63;
      if(reedHeight&&!squash){
        const weight=ease(.07,.88,reeds);
        stretch[offset]=lerp(stretch[offset],-reedAngle+.13*Math.cos(form.phase-i*.52),weight);
        stretch[offset+1]=lerp(stretch[offset+1],1,weight);
        stretch[offset+2]=lerp(stretch[offset+2],reedHeight,weight);
        stretch[offset+3]=lerp(stretch[offset+3],-.24,weight);
      }
      if(tip>0&&!squash){
        const weight=tip*(1-strain*.79);
        stretch[offset]=lerp(drop.vx,Math.cos(axis),weight);
        stretch[offset+1]=lerp(drop.vy,Math.sin(axis),weight);
        stretch[offset+2]+=weight*.86;
        stretch[offset+3]=lerp(stretch[offset+3],-.91,weight);
      }
    }
    let active=count;
    if(forming){
      // Anchor the chamber independently of the satellites so an asymmetric
      // silhouette cannot pull its own centre a little farther every frame.
      const focus=ease(.05,.48,shapeWeight);
      form.x=lerp(form.x,centerX,focus);
      form.y=lerp(form.y,centerY,focus);
    }
    // Tangential stretch turns the slow stream into a continuous stroke,
    // while leaving each tip free to follow the motion of the liquid.
    if(form.flow>.08&&coreCount>2){
      for(let i=0;i<coreCount;i++){
        if(particles[i].contact>.10)continue;
        const a=Math.max(0,i-1)*4,b=Math.min(i+1,coreCount-1)*4;
        const offset=i*4;
        const along=2*i/(coreCount-1)-1;
        const tip=ease(.29,1,Math.abs(along));
        const dx=positions[b]-positions[a],dy=positions[b+1]-positions[a+1];
        const influence=form.flow*ease(.01,.06,Math.hypot(dx,dy));
        if(influence>.20){
          stretch[offset]=dx;
          stretch[offset+1]=dy;
          stretch[offset+2]+=influence*(.22+.95*tip);
          stretch[offset+3]=-along*influence*.84;
        }
      }
    }
    if(reduced)clearTouches();
    if(pools.length){
      advancePools(dt,energy,inkAccent);
      active=drawPools(active);
      moving=true;
    }
    for(const speck of mist){
      if(speck.life<=0)continue;
      if(reduced){speck.life=0;continue;}
      speck.life-=dt;
      if(speck.life<=0)continue;
      const drag=Math.exp(-dt*2.9);
      speck.vx=(speck.vx+gx*dt*1.07)*drag;
      speck.vy=(speck.vy+gy*dt*1.07)*drag;
      speck.x+=speck.vx*dt;
      speck.y+=speck.vy*dt;
      const radius=speck.radius*ease(0,.29,speck.life);
      const wall=.497-radius;
      if(Math.abs(speck.x)>wall){speck.x=Math.sign(speck.x)*wall;speck.vx*=-.23;}
      if(Math.abs(speck.y)>wall){speck.y=Math.sign(speck.y)*wall;speck.vy*=-.23;}
      if(active>=count+sprayCapacity)continue;
      const offset=active++*4;
      positions[offset]=speck.x;
      positions[offset+1]=speck.y;
      positions[offset+2]=radius;
      stretch[offset]=speck.vx;
      stretch[offset+1]=speck.vy;
      stretch[offset+2]=1+Math.min(.85,Math.hypot(speck.vx,speck.vy)*.55);
      stretch[offset+3]=.27;
      moving=true;
    }
    positions.fill(0,active*4);
    // Many beads may land together. Only the first firm impact gets a tap.
    const tap=wallStrike>1.17&&time-lastStrike>.38;
    if(tap)lastStrike=time;
    return {positions,stretch,active,split,moving,shape:held>.35?shape:0,form,note,noteStrength,tap};
  }
  return {excite,step,restore,resetHand,release,touch,clearTouches,capacity:count+sprayCapacity};
}
`;
