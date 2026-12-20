import { inkWildlife } from './PlayerInkWildlife';
import { inkNature } from './PlayerInkNature';
import { inkObjects } from './PlayerInkObjects';
import { inkRadio } from './PlayerInkRadio';
import { inkAnalog } from './PlayerInkAnalog';
import { inkAirwaves } from './PlayerInkAirwaves';

// Sample tapered curves into the same density field as the airborne ink.
// The brush follows the simulated centre, so a strike can pull a stroke
// apart and returning drops flow into the drawing without a separate layer.
export const playerFluidForms = String.raw`
const inkStrokeCapacity=224;
// Pull short filaments out of the free ends on softer passages. Sample
// the moving particles so the wisps stay attached as the body turns.
function drawInkTails({flow,phase,beat,angle,amount,bright},positions,deposit){
  const strength=ease(.12,.75,flow)*(1-ease(.0,.06,amount));
  for(const side of [-1,1]){
    const tip=side<0?0:12*4;
    const inner=tip-side*8;
    const x=positions[tip],y=positions[tip+1];
    const wave=Math.sin(phase*.83+side*1.73);
    const size=strength*(.34+.31*wave+beat*.66);
    if(size<.12)continue;
    const dx=(x-positions[inner])*.65+side*Math.cos(angle)*.095;
    const dy=(y-positions[inner+1])*.65+side*Math.sin(angle)*.095;
    const turn=Math.sin(phase*.47+side)+side*(.29+bright*.30);
    const length=.88*size;
    for(let i=0;i<16;i++){
      const t=(i+.5)/16;
      const nx=dx-dy*turn*t*2,ny=dy+dx*turn*t*2;
      const speed=Math.hypot(nx,ny);
      if(speed<.001)continue;
      const radius=size*(.018*(1-t)*(1-t)+.003);
      deposit(x+length*t*(dx-dy*turn*t),y+length*t*(dy+dx*turn*t),
        nx/speed,ny/speed,.102*length*speed+radius,1.64*radius,0,.2,.004);
    }
    for(let i=0;i<3;i++){
      const t=1.09+i*(.129+beat*.107);
      const radius=size*(.018-i*.006);
      deposit(x+length*t*(dx-dy*turn*t),y+length*t*(dy+dx*turn*t),1,0,radius,radius,0,.35,0);
    }
  }
}

function drawInkForm(form,deposit){
  const {kind,amount,phase,beat,echo,bright,facing,variation,strike,guides}=form;
  // Live ink needs the full path before it is visible. The same samples
  // guide incoming drops and tell the brush where the surface is wet.
  const span=guides?1:ease(.025,.98,form.reach);
  const airborne=kind===1||kind===4||kind===7||kind===12||kind===27||kind===31||
    kind===34||kind===41||kind===42||kind===43||kind===44||kind===52||kind===56||kind===61;
  const pulse=beat-echo;
  const opening=ease(.12,.87,span);
  // The travelling drawings need more clearance than compact silhouettes.
  // Apply the same adjustment to their guides and their visible strokes.
  const room=form.portrait||0;
  const scale=(1+room*(airborne?.13:.24))*(.72+.28*span)*(1+beat*.057+variation*.037+(guides ? .15 : .44)*form.tear);
  const angle=kind===65?form.angle*.15+pulse*.065:form.angle*.71+Math.sin(phase*.37)*.087+variation*.13+facing*pulse*(airborne?.23:.09);
  const lift=airborne?.088*pulse+.035*Math.sin(phase*.96):0;
  const side=.135-.10*room;
  const centerX=limit(form.x+facing*(airborne?.047*echo:0),-side,side);
  const centerY=limit(form.y+lift*span,-.16,.145);
  // Project once, before calculating wet contacts, guides and release tips.
  const projectY=y=>room ? form.y+(y-form.y)*(1-room) : y;
  const cos=Math.cos(angle),sin=Math.sin(angle);
  const weight=(guides?1:ease(0,.98,amount))*(.97+bright*.08);
  const progress=guides?1:limit(form.reach*1.035,0,1);
  if(guides)for(const d of guides)d.distance=Infinity;
  let written=0;
  form.tipCount=0;
  function dab(x,y,tx,ty,length,width,depth){
    if(width<.00135||written>=inkStrokeCapacity)return;
    written++;
    x*=facing;
    tx*=facing;
    const px=centerX+(cos*x-sin*y)*scale,py=projectY(centerY+(sin*x+cos*y)*scale);
    if(guides){
      let nearest=1;
      // Once fully wet, alternate samples suffice for tracking the
      // invisible guides. Keep every sample for the actual surface.
      if(amount<.86||written%2===1)for(const d of guides){
        // Give each drop a sector of the silhouette. Use points on real
        // strokes so gaps between the wings, spokes, etc. stay open.
        const dx=x-d.sectorX,dy=y-d.sectorY;
        const cost=dx*dx+dy*dy-width*.029;
        if(cost<d.distance){
          d.distance=cost;
          d.anchorX=px;
          d.anchorY=py;
        }
        if(amount<.86&&d.r>.003){
          const u=px-d.x,v=py-d.y;
          nearest=Math.min(nearest,u*u+v*v-d.r*d.r);
        }
      }
      // Pool at the contact points first. Capillary fronts meet along
      // the curves, then separate in staggered strands as the ink leaves.
      const wet=1-ease(.0001,.008,nearest);
      const grain=.5+.5*Math.sin(x*23+y*15+kind);
      const delay=.12+.20*grain+.72*(x*x+y*y);
      const local=ease(delay,Math.min(.99,delay+.39),amount+.23*wet);
      const pressure=local*ease(.06,.41,amount)*(.48+.52*ease(.14,.86,amount));
      width*=pressure;
      if(width<.00135)return;
      length*=.48+.52*pressure;
    }
    deposit(px,py,
      tx*cos-ty*sin,ty*cos+tx*sin,length*1.64,width*1.64,0,depth,.016*ease(.005,.045,width));
  }
  function bead(x,y,r){
    const radius=r*weight*ease(.53,.85,progress);
    dab(x*progress,y*progress,1,0,radius,radius,.3);
  }
  // Quadratic spine, varying pressure. Elongate each sample along the
  // tangent to keep the fine ends continuous at phone resolution.
  function stroke(x0,y0,cx,cy,x1,y1,start,belly,end,steps,lag=0){
    // Branches draw out from their roots after the spine has reached them.
    const delay=Math.min(.59,Math.hypot(x0,y0)*1.38+lag);
    const reach=ease(delay,.78+.36*delay,progress);
    if(reach<.01)return;
    if(reach>.93&&form.tipCount<form.tips.length&&x1*x1+y1*y1>.026){
      form.tips[form.tipCount++]=centerX+(cos*x1*facing-sin*y1)*scale;
      form.tips[form.tipCount++]=projectY(centerY+(sin*x1*facing+cos*y1)*scale);
    }
    for(let i=0;i<steps;i++){
      const t=(i+.5)*reach/steps,u=1-t;
      const x=u*u*x0+2*u*t*cx+t*t*x1;
      const y=u*u*y0+2*u*t*cy+t*t*y1;
      const vx=2*(u*(cx-x0)+t*(x1-cx));
      const vy=2*(u*(cy-y0)+t*(y1-cy));
      const speed=Math.max(.0001,Math.hypot(vx,vy));
      // When the field breaks, narrow the necks between drops before
      // the thicker sections let go. Keep the same curve as it stretches.
      const neck=1-form.tear*(.86+.92*Math.sin(t*19+(guides?0:phase)+cx*31+cy*17));
      const width=(start*u+end*t+belly*4*u*t)*weight*ease(0,.27,reach)*Math.max(0,neck);
      const length=speed*scale*reach*.87/steps+width*.62;
      dab(x,y,vx/speed,vy/speed,length,width,.45-t*.81);
    }
  }

  // Fine tips shed secondary beads with the fast attack, then drift
  // behind the slower movement of the wing, leaf or tail.
  function flick(x,y,dx,dy){
    const travel=echo*.79+strike*.25;
    for(let i=1;i<=3;i++){
      const distance=travel*i*.13;
      bead(x+dx*distance,y+dy*distance-distance*distance,(.015-.003*i)*ease(.025,.25,travel));
    }
  }

  if(kind===1){
    // Both wings hinge on the wet spine. The two sides trail the beat
    // slightly differently and the trailing edges lag the leading tips.
    for(const side of [-1,1]){
      const flutter=Math.sin(phase*1.68+side*.24);
      const trail=Math.sin(phase*1.68+side*.24-.82);
      const reach=side*(.86+.168*flutter+.27*pulse+.084*strike)*(.51+.49*opening);
      const up=.246-trail*.039+pulse*.114+variation*.029;
      const tip=.302*reach;
      stroke(0,.013,.092*reach,up*1.04,tip,up,.005,.035,.0005,16);
      stroke(.008*side,.009,.256*reach,-.027,tip*.98,up*.97,.006,.029,.001,16,.12);
      stroke(.022*side,.014,.15*reach,.058,tip*.88,up*.84,.005,.012,0,12,.25);
      stroke(.031*side,.032,.159*reach,.166,tip*.81,up*.89,.003,.004,0,10,.37);
      const tail=.157*reach+side*(.019*trail+.064*echo);
      const low=-.165+flutter*.017-echo*.067;
      stroke(0,-.010,.22*reach,-.006,tail,low,.009,.041,.001,12,.21);
      stroke(.008*side,-.016,.03*reach,-.165,tail*.99,low,.004,.022,.001,11,.27);
      stroke(tail,low,tail*.91,low-.088,tail*.43,low-.106,.009,.002,.001,8,.35);
      stroke(.002*side,.021,side*.017,.174,side*.070,.208+flutter*.012,.004,.0005,.002,11);
      bead(side*.077,.213+flutter*.012,.006);
      bead(tip*(1.005+.25*echo),up*.52,.012+.004*trail);
      bead(tip*(1.058+.31*echo),up*.63,.004+.006*beat);
      bead(tail*.31,low-.108,.007);
      bead(tail*.08,low-.094,.005);
      flick(tip,up,side*.54,.64);
    }
  }else if(kind===2){
    // Two interleaved, curling waves. The open ends shed a narrow wake.
    for(const side of [-1,1]){
      const turn=phase*.34+(side<0?Math.PI:0);
      const spread=.275+beat*.085-echo*.064+.018*Math.sin(phase+side*.7);
      const sweep=4.75+bright*.64+.28*Math.sin(phase*.75);
      for(let i=0;i<60;i++){
        const t=i*progress/60;
        const a=turn+t*sweep;
        const r=.009+spread*t;
        const x=Math.cos(a),y=Math.sin(a);
        const taper=Math.sin(Math.PI*t);
        const width=weight*(.0028+.043*taper*taper*(.52+t));
        const speed=Math.hypot(spread,r*sweep);
        dab(x*r,y*r,(x*spread-y*r*sweep)/speed,(y*spread+x*r*sweep)/speed,
          speed*scale*progress*.016+width*.62,width,.35-t*.55);
        if(i>10&&i<56){
          const w=weight*(.002+.003*taper+.003*beat);
          const wake=r+.061+.015*Math.sin(phase+6*t);
          const dr=spread+.09*Math.cos(phase+6*t);
          const arc=Math.hypot(dr,wake*sweep);
          dab(x*wake,y*wake,(x*dr-y*wake*sweep)/arc,(y*dr+x*wake*sweep)/arc,.018*arc*scale,w,.18);
        }
      }
      const end=turn+sweep;
      for(let j=1;j<=4;j++){
        const a=end+j*.127,r=spread+j*.009;
        bead(Math.cos(a)*r,Math.sin(a)*r,.014-j*.0028);
      }
    }
  }else if(kind===3){
    // Fine, twisting petals unfurl from a common reservoir.
    for(let i=0;i<7;i++){
      const a=i*Math.PI*2/7+phase*.18;
      const x=Math.cos(a),y=Math.sin(a);
      const sway=Math.sin(phase+i*1.79);
      const reach=.234+.041*sway+.074*beat+variation*.021;
      const curl=.094+.029*Math.cos(phase*.85+i)+.05*bright+.065*echo;
      stroke(0,0,x*.14-y*curl,y*.14+x*curl,x*reach,y*reach,.016,.026,0,13);
      stroke(x*.022,y*.022,x*.10+y*.046,y*.10-x*.046,x*reach,y*reach,.009,.006,0,10);
      bead(x*(reach+.024),y*(reach+.024),.007+.003*sway);
      bead(x*(reach+.047)-y*.009,y*(reach+.047)+x*.009,.004);
    }
  }else if(kind===4){
    // Swallow banking into an upstroke. Secondary feathers follow the wrist.
    const sweep=Math.sin(phase*1.65)*.095+pulse*.224;
    stroke(0,-.126,.006,.034,.02,.168,.006,.037,.006,16);
    stroke(.009,.11,.026,.178,.045,.198,.017,.012,.0005,8);
    for(const s of [-1,1]){
      const wing=s*(.342+.037*Math.cos(phase*1.65+s*.3)+pulse*.075);
      const y=.087+sweep+s*variation*.05;
      stroke(0,.048,wing*.42,.183+sweep*.40,wing,y,.027,.028,0,17);
      stroke(.006*s,-.035,wing*.64,.075+sweep*.54,wing*.99,y,.016,.025,0,15);
      for(let j=0;j<4;j++){
        const u=.86-j*.118;
        stroke(.016*s,.016-j*.014,wing*u*.58,.039-j*.017+sweep*.33,
          wing*u,y*(u-.235)-j*.032,.017,.008,.0006,9,.035*j);
      }
      const fork=s*(.124+.039*Math.sin(phase-.9)+beat*.071);
      stroke(0,-.053,fork*.19,-.204,fork,-.272+echo*.038,.018,.012,0,12);
      flick(wing,y,s*.74,.50);
    }
  }else if(kind===5){
    // A koi swims nose first. Phase lag travels down the tail and fins.
    const sway=Math.sin(phase*1.17);
    const fin=Math.sin(phase*1.17-1.10);
    const hip=-.083*sway;
    const tail=.13*fin+pulse*.105;
    stroke(.25,.018,.103,.057+hip*.35,-.087,hip,.011,.078,.022,21);
    stroke(-.032,hip*.53,-.115,hip*1.47,-.172,tail,.042,.005,.009,14);
    for(const s of [-1,1]){
      const tip=tail*.65+s*(.128+beat*.058)+.03*sway;
      stroke(-.156,tail*.87,-.235,tail*.49+s*.045,-.315,tip,.008,.030,.0004,14);
      stroke(-.17,tail,-.247,tail*.56+s*.017,-.329,tip*.67,.004,.006,0,12);
      stroke(.119,.021+s*.029,.024,s*(.184+.027*fin),-.117,hip+s*(.117+.052*beat),.007,.032,.001,15);
      stroke(.09,.029+s*.035,.017,s*.129,-.091,hip+s*.104,.004,.005,0,11);
      flick(-.307,tip,-.69,s*.54);
    }
    bead(.285,.037,.014);
    bead(.315,.065+.035*beat,.007);
  }else if(kind===6){
    // Curved fern with alternating pairs of leaves.
    const sway=.077*Math.sin(phase*.68)+.072*pulse;
    stroke(-.134,-.276,.091+sway,-.094,.071+sway,.262,.011,.003,.0015,24);
    for(let i=0;i<12;i++){
      const t=.14+.061*i,u=1-t,s=i%2===0?-1:1;
      const x=-.134*u*u+2*u*t*(.091+sway)+t*t*(.071+sway);
      const y=-.276*u*u-2*u*t*.094+t*t*.262;
      const span=(.096+.125*Math.sin(Math.PI*t)+.042*beat)*(1.17-.61*t);
      const reach=x+s*span;
      const up=y+span*(.55+.25*Math.sin(phase+i*.87));
      stroke(x,y,reach-s*span*.41,y+.015,reach,up,.003,.021+.009*u,0,11,.16*t);
      if(i%3===0)flick(reach,up,s*.64,.44);
    }
    stroke(.068+sway,.171,.037+sway,.257,.134+sway,.326,.003,.016,.0005,14);
  }else if(kind===7){
    // Hummingbird with a needle bill and two banks of trailing feathers.
    const flap=Math.sin(phase*2.7)*.069+pulse*.129;
    stroke(-.147,-.151,.04,-.037,.117,.086,.009,.057,.024,18);
    bead(.118,.089,.045);
    stroke(.135,.096,.21,.128,.344,.084,.013,.001,.0005,13);
    for(let i=0;i<5;i++){
      const x=-.21-.026*i+.068*flap;
      const y=.322-.055*i+flap*(1-i*.11);
      stroke(.036-i*.014,-.006,-.079-i*.035,.015+y*.39,x,y,.011,.023-i*.002,0,16,i*.062);
      if(i===0)flick(x,y,-.55,.59);
    }
    stroke(.046,.018,.097,.159,.058,.247-flap*.47,.009,.026,0,14);
    stroke(.015,-.029,.13,-.084,.177,-.156,.009,.011,0,13);
    for(let i=0;i<3;i++){
      const y=-.156-.056*i+.061*echo;
      stroke(-.064,-.074,-.187,-.149,-.30+i*.04,y,.011,.013,0,12);
    }
  }else if(kind===8){
    // Bell compression and the delayed pulse down the tentacles.
    const lift=.034*Math.sin(phase)+pulse*.114;
    for(const s of [-1,1]){
      const rim=s*(.202-lift*.58);
      stroke(0,.222+lift,rim,.234+lift,rim,.03,.046,.026,.004,16);
      stroke(0,.196+lift,rim*.44,.184+lift,rim*.64,.041,.039,.030,.004,13);
      stroke(0,.032,rim*.57,.079,rim,.03,.016,.008,0,12);
    }
    for(let i=-3;i<=3;i++){
      const x=i*.042;
      const drift=Math.sin(phase*1.22+i*.68);
      const y=-.316+.039*Math.abs(i)+lift;
      const end=x*1.33-.061*drift;
      stroke(x,.051,x+.08*drift,-.128,end,y,.013,.001,.001,17);
      bead(end,y-.016,.005+.004*echo);
    }
  }else if(kind===9){
    // Lotus opening in layers, from the inner bud to the outer petals.
    for(let i=-3;i<=3;i++){
      const a=i*(.47+.042*Math.sin(phase)+pulse*.094)*(.48+.52*opening);
      const x=.307*Math.sin(a),y=.334*Math.cos(a)-.104;
      const bow=.107*Math.cos(a),lift=.118*Math.sin(a);
      stroke(0,-.117,x*.55-bow,y*.5+lift-.061,x,y,.008,.024,0,13,Math.abs(i)*.08);
      stroke(0,-.117,x*.55+bow,y*.5-lift-.061,x,y,.011,.013,0,13,Math.abs(i)*.09);
      bead(x*1.10,y+.021,.009);
    }
    for(const s of [-1,1]){
      stroke(0,-.143,.172*s,-.255,.295*s,-.159,.006,.012,0,12);
      flick(.28*s,-.16,s*.68,.47);
    }
  }else if(kind===10){
    // Breaching dolphin. A crest travels from the forehead down the
    // back to the flukes, which finish the kick after the snout rises.
    const arc=.03*Math.sin(phase)+.066*pulse;
    const nose=.045+arc;
    const kick=.069*Math.sin(phase-1.42)+.106*echo;
    const tail=-.164+kick;
    stroke(-.012,.077,.151,.126+arc,.221,nose,.061,.022,.042,22);
    stroke(.179,nose+.01,.236,nose-.042,.314,nose-.049,.026,.004,.009,14);
    stroke(-.012,.077,-.183,.056-arc,-.254,tail,.063,.009,.014,26);
    stroke(.022,.115,-.018,.211,-.13,.205+arc*.43,.032,.009,0,13);
    stroke(.002,.117,-.061,.12,-.129,.204+arc*.43,.032,0,0,12);
    stroke(.097,.05,.077,-.053,-.037,-.102-.055*echo,.021,.009,0,15);
    stroke(-.252,tail,-.316,tail+.046,-.359,tail-.025+arc,.012,.014,0,12);
    stroke(-.252,tail,-.19,tail-.011,-.17,tail-.111+arc,.012,.018,0,12);
    flick(-.322,tail+.01,-.21,.84);
    flick(-.21,tail-.034,.59,.56);
  }else if(kind===11){
    // Manta. A pressure wave bows the broad leading edge, then runs
    // through the scalloped trailing edge and the thread-like tail.
    const swoop=.078*Math.sin(phase*.94)+pulse*.11;
    stroke(0,.154,0,.045,0,-.131,.04,.05,.013,16);
    for(const s of [-1,1]){
      const tip=.339-.064*Math.abs(swoop)-.047*(1-opening);
      const y=.06+swoop+s*variation*.036;
      stroke(s*.024,.089,s*.148,.151,s*tip,y,.051,.022,0,22);
      stroke(s*.031,-.052,s*.14,.087,s*tip,y,.035,.025,0,22);
      stroke(s*.018,-.095,s*.093,-.012,s*.158,.08,.019,.019,.009,14);
      stroke(s*.043,.115,s*.096,.162,s*.058,.223+bright*.039,.023,.004,0,13);
      flick(s*tip,y,s*.45,.68);
    }
    const wake=.079*Math.sin(phase-1.2)+pulse*.064;
    stroke(0,-.097,wake,-.201,-wake*.35,-.264,.015,0,.005,15);
    stroke(-wake*.35,-.264,-wake,-.332,.087-wake,-.356,.005,0,.001,14);
  }else if(kind===12){
    // Dragonfly. The two pairs of wings have different attack and
    // recovery times. Keep a sliver of negative space inside each.
    stroke(0,.107,0,.034,0,-.071,.015,.017,.012,13);
    for(const s of [-1,1]){
      bead(.014*s,.12,.021);
      for(let i=0;i<2;i++){
        const swing=Math.sin(phase*1.93-i*.91+s*.08);
        const y=.064-.052*i;
        const tipY=y+.123-.223*i+swing*.031+.075*(i?echo:beat);
        const tipX=s*(.332-.034*i+.021*bright)*(.63+.37*opening);
        const mid=(y+tipY)*.5;
        stroke(0,y,tipX*.65,mid+.076,tipX,tipY,.006,.009,0,18,i*.06);
        stroke(0,y,tipX*.56,mid-.065,tipX,tipY,.005,.006,.002,18,i*.06);
        flick(tipX,tipY,s*.38,.59-i*.88);
      }
    }
    for(let i=0;i<10;i++){
      const t=i/9;
      bead(.063*t*t*Math.sin(phase-t*2),-.074-.253*t,.017-.008*t+.005*echo);
    }
  }else if(kind===13){
    // Seahorse. The snout nods on the attack. The curl tightens one
    // beat behind, with a ripple passing down the dorsal spines.
    const nod=.048*pulse+.021*Math.sin(phase);
    stroke(-.039,.061,-.113,.26,.061,.21+nod,.035,.031,.038,21);
    stroke(.016,.217+nod,.067,.232+nod,.106,.157+nod,.039,.011,.022,12);
    stroke(.083,.175+nod,.16,.106+nod,.218,.122+2*nod,.025,0,.016,13);
    bead(.217,.122+2*nod,.019);
    stroke(-.052,.101,.084,.013,-.009,-.123,.042,.032,.018,19);
    for(let i=0;i<6;i++){
      const x=-.048+i*.017,y=.207+.031*i-.011*i*i;
      stroke(x,y,x-.041,y+.045,x-.056+.029*i,y+.099+.043*bright,.012,.003,0,8);
    }
    for(let i=0;i<4;i++){
      const y=.064-i*.031;
      stroke(-.036,y,-.105,y+.024,-.148+.033*Math.sin(phase+i*.63),y-.036,.012,.007,0,9);
    }
    const curl=.053*echo;
    stroke(-.009,-.119,-.128,-.303,.079,-.293+curl,.019,0,.012,24);
    stroke(.079,-.293+curl,.21,-.256+curl,.122,-.169+curl,.012,0,.008,18);
    stroke(.122,-.169+curl,.05,-.135+curl,.057,-.221+curl,.008,0,.005,13);
    bead(.061,-.218+curl,.011);
    flick(.218,.122+2*nod,.45,.82);
  }else if(kind===14){
    // Peacock. Open the fan from the centre out, with a separate
    // travelling shimmer across the eyes of the train.
    for(let i=-5;i<=5;i++){
      const t=i/5,wave=Math.sin(phase*1.32-i*.71);
      const a=t*(1.63+.08*pulse)*(.5+.5*opening);
      const r=.429+.019*wave+.038*beat-.087*t*t;
      const dx=Math.sin(a),dy=Math.cos(a);
      const x=dx*r,y=dy*r-.153;
      stroke(0,-.15,x*.56+.04*dy,y*.52-.065-.04*dx,x,y,.008,.003,.012,11,.2*Math.abs(t));
      stroke(x-dx*.107,y-dy*.107,x-dx*.039+.016*dy,y-dy*.039-.016*dx,x,y,.003,.017,.007,4);
      bead(x+.024*dx,y+.024*dy,.008+.005*bright);
    }
    stroke(0,-.214,0,-.147,.007,-.086,.014,.028,.018,12);
    stroke(.007,-.09,-.027,-.004,.036,.041+pulse*.044,.021,0,.018,11);
    bead(.036,.041+pulse*.044,.026);
    stroke(.039,.042+pulse*.044,.073,.04,.097,.022,.016,0,0,7);
    for(const s of [-1,1])stroke(s*.014,-.189,s*.019,-.243,s*.047,-.278,.009,0,.002,8);
  }else if(kind===15){
    // Sea turtle, seen from above. Stagger the strokes of the four
    // flippers around the shell rather than scaling the whole animal.
    const glide=.042*Math.sin(phase*.95)+.065*pulse;
    stroke(0,.107,0,-.01,0,-.173,.043,.066,.013,22);
    stroke(0,.107,0,.192,0,.22+glide*.36,.031,0,.038,12);
    bead(0,.22+glide*.36,.043);
    for(const s of [-1,1]){
      const y=.146+glide+.029*s*Math.cos(phase);
      const x=s*(.309-.043*echo);
      stroke(s*.053,.081,s*.183,.297+glide,x,y,.02,.023,0,24);
      stroke(s*.064,.077,s*.199,.206+glide,x,y,.019,.011,0,19);
      stroke(s*.052,-.093,s*.16,-.133,s*(.168+.061*echo),-.236+glide*.74,.021,.018,0,17);
      stroke(s*.029,.122,s*.18,-.004,s*.019,-.14,.026,.009,.018,17);
      flick(x,y,s*.41,-.56);
    }
  }else if(kind===16){
    // Octopus. Pass an impulse down eight independent arms. Offset the
    // curls so that the tips never all fold in or release together.
    stroke(0,.038,0,.135,0,.204+.03*pulse,.053,.05,.052,19);
    for(let i=0;i<8;i++){
      const s=i<4?-1:1;
      const u=Math.min(i,7-i)/3;
      const wave=Math.sin(phase*1.08+i*1.79);
      const bend=Math.sin(phase*1.08+i*1.79-1.36);
      const x=s*(.295-u*.232+.016*wave);
      const y=.084-.36*u+.028*bend+.053*pulse;
      const curl=s*(.032*wave+.028*echo);
      stroke(s*.034,.04,s*(.178-.14*u),y-.151+.19*u,x,y,.023,.002,.009,14,.08*u);
      stroke(x,y,x+curl,y+.109-.204*u,x+s*(.043-.095*u)+curl,y+.035-.081*u,.009,0,.001,10);
      if(i===0||i===7)flick(x,y,.51*s,.59);
    }
  }
${inkWildlife}
${inkNature}
${inkObjects}
${inkRadio}
${inkAnalog}
${inkAirwaves}
  else if(kind===65){
    // MegaMarkIcon, Figma 1226:2980. Trace the centre of its variable
    // width stroke from the note head, through both crests to the fine tip.
    const nod=.009*Math.sin(phase)+.013*pulse;
    const crest=.235+.014*beat;
    const tail=.071+.024*echo+.013*Math.sin(phase-.9);
    stroke(-.235,-.19+nod,-.188,-.16+nod,-.125,-.16+nod,.052,.03,.046,20);
    stroke(-.227,-.206+nod,-.145,-.245+nod,-.085,-.107,.031,.023,.027,16);
    stroke(-.088,-.133+nod,-.072,.014,-.046,.135,.031,0,.027,24);
    stroke(-.046,.135,-.012,.272,.024,crest,.027,.001,.031,16,.06);
    stroke(.024,crest,.059,.212,.057,.068,.031,0,.027,19,.08);
    stroke(.057,.068,.059,-.029,.13,.093,.027,.002,.023,17,.24);
    stroke(.13,.093,.184,.198,.197,.133,.023,.005,.021,13,.22);
    stroke(.197,.133,.204,.014,.28,tail,.021,.002,.0005,16,.28);
    flick(.28,tail,.37,.48);
  }else if(kind===66){
    // A listening shell. The rim opens on the first impulse, then its
    // shadow rolls back under it, leaving the ear in the negative space.
    const tide=Math.sin(phase*.69);
    const drift=Math.sin(phase*.69-1.42);
    const crest=.247+.029*tide+.033*pulse;
    const lip=.189+.052*beat-.023*drift;
    const fall=-.138-.062*echo+.025*drift;
    const turn=.029*drift-.041*echo;
    stroke(-.229-.047*echo,.021+.085*drift,-.103,crest+.051,.058,crest,.001,.012,.030,32);
    stroke(.058,crest,lip+.071,crest-.043,lip,.064+.015*tide,.030,.023,.024,23);
    stroke(lip,.064+.015*tide,lip-.033,-.027,turn,fall,.024,.002,.001,21);
    // A thread detaches from the crest and drops off the outer curve.
    stroke(.062,crest+.05,.293+.019*beat,crest-.011,lip+.056,.045+.078*tide,.001,.0035,.001,22,.15);
    bead(lip+.052,.014+.076*tide,.008+.005*bright);
    bead(lip+.040,-.017+.071*tide,.003+.004*beat);
    // A loose S-shaped wash coils in from the left on the echo.
    const coil=.023+.031*pulse;
    const catchY=.123+.035*drift;
    stroke(-.298,-.022+.077*tide,-.206,-.108+.055*drift,-.105,.007,.001,.014,.013,18,.03);
    stroke(-.105,.007,-.021,catchY+.043,coil,catchY,.013,.012,.021,15);
    stroke(coil,catchY,.122+.039*echo,.061,-.026,.007-.025*tide,.021,.006,.003,16,.07);
    stroke(-.026,.007-.025*tide,-.079,-.027,-.058,-.088-.026*drift,.003,.003,0,9,.17);
    // Only the echo hints at a lobe, trailing into a run of loose ink.
    const tail=-.244-.036*echo;
    stroke(.235+.03*tide,-.008,.109+.06*drift,-.099,.028,tail+.046,.001,.003,.020,19,.17);
    stroke(.028,tail+.046,-.034,tail-.042,-.137-.035*drift,tail+.033,.020,.017,.001,16,.14);
    bead(-.163-.034*drift,tail+.056,.008+.004*echo);
    bead(-.208-.04*drift,tail+.103,.004);
    flick(-.31,-.02+.077*tide,-.36,.26);
  }else if(kind===82){
    // A dancer in arabesque. The wrist leads the beat, the lifting leg
    // and the folds of the skirt travel on the echo.
    const sway=Math.sin(phase*.94);
    const lift=.034*sway+.059*pulse;
    const wrist=.209+lift;
    const train=.037*Math.sin(phase*.94-1.08)+echo*.054;
    const kick=-.068+.059*echo+.055*sway;
    const point=.074-.037*sway+.036*beat;
    // A bun, tilted head and curved neck.
    bead(.038,.21,.017);
    stroke(.061,.191,.076,.183,.081,.166,.029,.006,.02,8);
    stroke(.066,.181,.067,.135,.036,.121,.011,.002,.013,8);
    stroke(.034,.12,.021,.081,-.021,.009,.021,.006,.016,13);
    // One arm frames the face while the other draws out a ribbon.
    stroke(.031,.126,-.132,.236,.005,.313+lift*.36,.013,.002,.005,20);
    stroke(.005,.313+lift*.36,.025,.325+lift*.36,.055,.318+lift*.36,.005,.003,0,6);
    stroke(.034,.122,.138,.101+lift*.54,.266,wrist-.024,.013,.001,.005,16);
    stroke(.265,wrist-.024,.29,wrist+.001,.315,wrist,.006,.002,0,6);
    flick(.315,wrist,.26,.24);
    // Pointe and extended rear leg.
    stroke(-.017,.009,.025,-.054,.031,-.155,.023,.005,.011,14);
    stroke(.031,-.153,.038,-.213,point,-.295,.011,.006,.004,12);
    stroke(point,-.295,point+.009,-.311,point+.006,-.342,.005,.002,0,6);
    stroke(-.022,.002,-.081,-.054,-.168,-.067,.023,.005,.011,12);
    stroke(-.166,-.067,-.215,-.077+kick*.55,-.309,kick,.011,.005,.004,14);
    stroke(-.308,kick,-.334,kick+.007,-.363,kick-.008,.005,.002,0,6);
    // The hem fans out behind the waist.
    stroke(-.017,.024,-.027,-.036,.098,-.091+.014*sway,.015,.026,.001,14);
    stroke(-.022,.009,-.04,-.075,-.108,-.119+train*.51,.02,.031,.001,14);
    stroke(-.019,.008,-.103,-.012,-.207,-.047+train,.025,.025,0,14);
    stroke(-.018,.012,-.094,.036,-.236,.015+train,.018,.01,0,16);
    stroke(-.069,.029,-.168,.08+train,-.27,.048+train,.005,.001,0,15);
    flick(-.236,.015+train,-.38,.18);
  }else if(kind===83){
    // A single, hand-drawn heart. Pressure travels round the two lobes
    // at slightly different times and runs out into a fine brush tail.
    const swell=.035*pulse+.013*Math.sin(phase*.79);
    const cleft=.088+.038*beat;
    const xTip=.019+.03*Math.sin(phase*.79-.75);
    const yTip=-.253-.027*echo;
    for(const s of [-1,1]){
      const shoulder=s<0?.035:.024;
      const rise=.208+swell+s*(.021+.015*echo);
      const side=s*(.26+swell);
      stroke(0,cleft,s*.071,rise+.047,s*.169,rise,.002,.012,shoulder,22);
      stroke(s*.169,rise,side,rise-.03,side,.066,shoulder,.007,.024,19);
      stroke(side,.066,side+.01*s,-.043,.141*s,-.132,.024,.004,.014,21);
      stroke(.141*s,-.132,.05*s,-.2,xTip,yTip,.014,.002,0,18);
    }
    stroke(xTip,yTip,.002,-.202,.168,-.067,.001,.003,.001,17);
    stroke(-.095,.256+swell,-.299,.258+swell,-.329-swell,.082,.001,.003,0,18);
    bead(-.325-swell,.056,.007);
    bead(-.317-swell,.027,.004);
    flick(.19,.254+swell,.35,.17);
    flick(xTip,yTip,.15,-.26);
  }
}
`;
