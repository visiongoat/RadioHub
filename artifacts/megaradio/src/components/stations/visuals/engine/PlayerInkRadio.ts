export const inkRadio = String.raw`else if(kind===67){
    // Ribbon microphone. The capsule rocks inside a suspended yoke.
    const sway=.019*Math.sin(phase*.75)+.038*pulse;
    const top=.251+.017*beat;
    const low=-.052-.013*echo;
    for(let s=-1;s<=1;s+=2){
      const x=.101*s+sway;
      const hinge=.151*s;
      stroke(0,top,x,top+.007,x,.156,.013,.012,.014,14);
      stroke(x,.156,x-sway*.32,.064,x-sway*.84,.03,.014,.002,.013,10);
      stroke(x-sway*.84,.03,x-sway,low,0,low,.013,.011,.014,12);
      for(let j=0;j<4;j++){
        const y=.18-j*.051;
        const ring=.012*Math.sin(phase*1.35-j*.78)*(.26+beat);
        const shift=sway*(.84-j*.21);
        stroke(shift+s*.033,y+ring,shift+s*.066,y-.005,s*.098+shift,y,.002,.006,.008,7,.035*j);
      }
      stroke(hinge,.075,hinge,-.103,0,-.116,.007,.012,.015,18,.1);
      bead(hinge,.073,.018+.004*strike);
      stroke(s*.141,-.26,s*.076,-.235,0,-.239,0,.012,.023,10,.21);
    }
    stroke(0,top-.009,sway,.099,0,low,.012,.003,.012,21);
    stroke(0,-.109,0,-.184,0,-.237,.016,0,.011,14);
  }else if(kind===68){
    // Lattice transmission mast. The wave travels out to the wider arc.
    const sway=.014*Math.sin(phase*.84)+.014*pulse;
    const hub=.122+.014*beat;
    bead(sway,hub,.035+.013*strike);
    stroke(0,-.023,sway*.7,.053,sway,hub,.016,0,.009,14);
    for(let s=-1;s<=1;s+=2){
      stroke(sway,hub-.039,s*.047,-.125,s*.159,-.262,.007,.01,.002,21);
      stroke(s*.026,-.003,s*.006,-.074,-s*.074,-.134,.003,.003,.007,10);
      stroke(s*.061,-.109,-s*.011,-.18,-s*.13,-.222,.006,.002,.004,10);
      stroke(s*.03,-.249,s*.122,-.247,s*.219,-.254,0,.008,0,9);
      for(let j=0;j<2;j++){
        const pulseWidth=j?echo:beat;
        const r=.084+.076*j+.04*pulseWidth;
        const h=r*(.75+.15*bright);
        const edge=sway+s*r;
        stroke(edge,hub+h,edge+s*r*.82,hub+.017*Math.sin(phase-j),edge,hub-h,.001,.012+.006*pulseWidth,.001,18+j*6,.16*j);
        bead(edge+s*.011,hub-h-.025,.006+.005*pulseWidth);
      }
    }
  }else if(kind===69){
    // A pocket radio. A flexible whip and a dancing tuning needle.
    const whip=.042*Math.sin(phase*.73)+.041*pulse;
    const roof=.109+.012*echo;
    stroke(-.183,roof,-.082,.222,.091+whip,.29,.008,.001,.002,19,.14);
    bead(.091+whip,.29,.012);
    for(let s=-1;s<=1;s+=2){
      stroke(s*.249,roof,s*.277,-.032,s*.239,-.195,.012,.005,.009,18);
      stroke(s*.249,roof,s*.116,roof+.017,0,roof+.014,.013,.002,.013,16);
      stroke(s*.239,-.195,s*.145,-.223,0,-.207,.009,.009,.014,16);
      const r=.089+.017*beat;
      stroke(-.105,-.051+r,-.105+s*r,-.051+r,-.105+s*r,-.051,.012,.005,.01,11);
      stroke(-.105+s*r,-.051,-.105+s*r,-.051-r,-.105,-.051-r,.01,.005,.012,11);
    }
    bead(-.105,-.051,.045+.008*strike);
    stroke(.027,.04,.109,.051,.195,.04,.001,.007,.002,14);
    const needle=.104+.048*Math.sin(phase*.92)+.03*beat;
    stroke(needle,.068,needle,.039,needle-.007,.014,.002,.005,0,7);
    bead(.072,-.092,.029);
    bead(.162,-.092,.022+.013*echo);
  }else if(kind===70){
    // Studio monitor. The cone moves out before the cabinet takes up
    // the vibration. Its ringing sides shed a pair of fine filaments.
    const r=.104+.028*beat-.006*echo;
    const y=-.076+.008*pulse;
    const wall=.161+.019*echo;
    const tilt=.019*Math.sin(.82*phase)+.013*pulse;
    stroke(-wall+tilt,.236,tilt,.268,wall+tilt,.236,.009,.009,.009,20);
    stroke(-wall,-.226,0,-.243,wall,-.226,.009,.012,.009,20);
    for(let s=-1;s<=1;s+=2){
      stroke(s*wall+tilt,.236,s*wall*1.14+tilt*.52,0,s*wall,-.226,.009,.003,.009,22);
      const bow=.233+.057*echo;
      stroke(s*.212,.122,s*(2*bow-.18),-.014,s*.21,-.162,0,.011+.008*strike,0,18,.2);
      bead(s*bow,-.162-.039*beat,.005+.004*bright);
    }
    for(let i=0;i<4;i++){
      const a=i*Math.PI*.5+.18*Math.sin(phase*.61);
      const u=Math.cos(a),v=Math.sin(a);
      stroke(u*r,y+v*r,(u-v)*r,y+(u+v)*r,-v*r,y+u*r,.011,.007+.006*(i%2),.011,13);
      const t=.051+.01*bright;
      stroke(tilt+u*t,.124+v*t,tilt+(u-v)*t,.124+(u+v)*t,tilt-v*t,.124+u*t,.006,.004,.006,8);
    }
    bead(tilt,.124,.021+.004*bright);
    bead(0,y,.048+.023*beat);
  }else if(kind===71){
    // Fader bank. Opposing channels lead and follow the same phrase.
    for(let i=-2;i<=2;i++){
      const x=.112*i;
      const high=.198-.014*i*i;
      const breath=Math.sin(phase*.93+i*2.35);
      const y=breath*(.086+.043*bright)+.069*(i%2?beat:-echo);
      stroke(x,-.219,x+.015*breath,0,x,high,.002,.004,.002,26,.046*(i+2));
      stroke(x-.041,y-.004,x,y+.014,x+.041,y-.004,.01,.013,.01,10,.09);
      stroke(x-.034,y-.035,x,y-.045,x+.034,y-.035,.001,.006,.001,6,.12);
      bead(x,high+.036,.009+.011*(i%2?echo:beat));
      bead(x,high+.075,.004+.006*strike);
    }
  }`;
