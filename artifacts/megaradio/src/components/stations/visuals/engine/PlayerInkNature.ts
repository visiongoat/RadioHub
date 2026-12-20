// Branches of drawInkForm. The shared brush handles the reveal and breakup.
export const inkNature = String.raw`
else if(kind===33){
    // Windswept bonsai. The roots stay put as the crown leans.
    const wind=.024*Math.sin(phase*.72)+pulse*.021;
    stroke(.013,-.179,-.109,-.097,.013,.013,.044,.008,.024,16);
    stroke(.013,.013,.103,.119,.021+wind,.219,.024,.002,.006,13);
    for(let s=-1;s<=1;s+=2){
      stroke(0,-.153,.038*s,-.228,.226*s,-.225,.03,.008,0,13);
      stroke(.044*s,-.201,.077*s,-.203,.107*s,-.264,.01,0,0,7);
    }
    for(let i=0;i<4;i++){
      const s=i%2?1:-1;
      const x=i===3?.025+wind:s*(.174-.023*i)+wind;
      const y=.004+i*.074+.015*Math.sin(phase*.82-i)+.018*echo;
      const w=i===3?.105:.088;
      const joint=i<2?-.041+.028*i:.046;
      stroke(joint,y-.098,x,y-.088,x,y,.015,.001,.006,9);
      stroke(x-w,y-.013,x-.022,y+.059,x+w,y,.003,.033,.001,12,.06);
      stroke(x-w*.77,y-.01,x,y-.027,x+w*.68,y-.006,.005,.012,0,8,.12);
      bead(x-w*.62,y+.035,.012+.006*bright);
    }
  }else if(kind===34){
    // Maple leaf. The five lobes fold on their veins.
    const fold=.84+.16*opening+.082*pulse;
    stroke(0,-.102,.021,-.212,-.077,-.287,.014,.002,0,13);
    for(let i=-2;i<=2;i++){
      const u=Math.abs(i),a=i*.806;
      const dx=Math.sin(a)*fold,dy=Math.cos(a);
      const r=.385-.065*u+.014*Math.sin(phase+i*.8)+.014*beat;
      const x=dx*r,y=dy*r-.109;
      stroke(0,-.109,x*.57,y*.47-.059,x,y,.013,.032,0,16);
      for(let s=-1;s<=1;s+=2){
        const edge=.084-.014*u+.013*echo;
        stroke(.28*x,.28*r*dy-.109,.64*x+s*dy*edge,.57*r*dy-.109-s*dx*edge,
          .73*x+s*dy*edge,.73*r*dy-.109-s*dx*edge,.022,.021,0,9,.065);
      }
    }
    flick(0,.248,.085,.38);
  }else if(kind===35){
    // Mountain range with ink washes on the shaded faces.
    const dawn=.017*Math.sin(phase*.56)+.029*echo;
    bead(.167,.144+dawn,.048+.012*beat);
    for(let i=-1;i<=1;i++){
      const x=.151*i-.026;
      const y=(i?.087-.035*i:.227)+.023*Math.sin(phase*.67+i)+.026*pulse;
      const w=i?.119:.191;
      for(let s=-1;s<=1;s+=2){
        const side=x+s*w;
        if(i*s<0)continue;
        stroke(x,y,x+s*w*.48,y*.34-.062,side,-.151,.006,s>0?.031:.007,0,15);
        stroke(x,y,x+s*w*.27,-.071,side-s*.058,-.125,.003,s>0?.017:.003,0,12);
      }
      if(i){
        stroke(x,y,x-i*.027,y-.031,x-i*.073,y-.11,.004,.014,0,9);
      }else{
        stroke(x,y,x+.016,y-.078,x+.002,y-.108,.01,.004,0,9);
        stroke(x+.002,y-.108,x-.02,y-.078,x-.028,y-.062,.004,.002,0,5);
      }
    }
    stroke(-.285,-.168,-.032,-.139,.284,-.159,.003,.014,0,16,.21);
    stroke(.191,-.213,-.11,-.184,-.231,-.227,.001,.005,0,12,.29);
  }else if(kind===36){
    // A rolling breaker. The lip plunges after the crest rises.
    const crest=.155+.019*Math.sin(phase*.89)+.035*pulse;
    const lip=.182+.026*Math.sin(phase*.89-1)+.038*echo;
    stroke(-.302,-.161,-.147,-.151,-.087,.052,.002,.036,.054,19);
    stroke(-.087,.052,-.014,crest+.091,lip,crest-.043,.054,.021,.015,18);
    stroke(lip,crest-.043,lip+.048,.033,lip-.021,.019-.047*echo,.016,.009,0,11);
    stroke(.066,crest-.027,-.131,-.011,.095,-.128,.029,.018,.034,20);
    stroke(-.217,-.159,.029,-.124,.303,-.155,.017,.041,0,20);
    stroke(-.258,-.227,.067,-.178,.255,-.233,.002,.007,0,16);
    for(let i=0;i<4;i++){
      const x=.068+.054*i,y=crest+.048-.026*i+.018*Math.sin(phase+i);
      stroke(-.074+.028*i,crest-.09,.02+.037*i,y+.036,x,y-.039*i,.012,.002,0,12,.09);
      bead(x+.013,y+.024,.012-.001*i);
    }
    flick(lip,.059,.139,.42);
  }else if(kind===37){
    // Mushroom. A flexing cap lifts the gills and releases spores.
    const tip=.228+.026*pulse+.017*Math.sin(phase);
    const lean=.027*Math.sin(phase*.74);
    stroke(-.016,-.228,.052+lean,-.161,0,-.021,.038,.023,.024,16);
    for(let s=-1;s<=1;s+=2){
      const x=s*(.231+.024*echo),y=.011+.017*s*variation;
      stroke(lean,tip,x*.71,tip+.007,x,y,.033,.016,.009,19);
      stroke(x,y,x*.55,-.076,0,-.032,.009,.012,.008,14);
      stroke(x,y,x*.42,.056,0,.019,.008,.003,.008,13);
      for(let i=1;i<=3;i++)
        stroke(0,.009,x*i*.19,.007,x*i*.23,-.032,.006,.003,0,6);
      bead(lean+s*.068,.123+.025*s,.028);
      bead(lean+s*.134,.082,.014);
      flick(x,y,s*.112,.45);
      stroke(0,-.228,.084*s,-.202,.184*s,-.255,.02,.004,0,12);
    }
    bead(lean,.074,.016+.008*bright);
  }else if(kind===38){
    // Pine cone. The overlapping scales fan out in rows.
    const fan=.89+.11*opening+.082*beat;
    stroke(.032,-.271,-.018,-.255,0,-.161,.007,.01,.023,10);
    stroke(0,-.189,0,.043,0,.254,.028,.03,0,16);
    for(let i=0;i<6;i++){
      const y=-.181+.069*i;
      const w=(.166-.012*(i-2)*(i-2))*fan;
      const h=.085+.02*Math.sin(phase-i*.54)+.022*echo;
      for(let s=-1;s<=1;s+=2){
        stroke(0,y,s*w*.88,y-.016,s*w,y+h,.012,.017,0,8,.04*i);
        stroke(0,y+.024,s*w*.39,y+.029,s*w*.52,y+.095,.009,.009,0,5,.04*i);
      }
    }
    bead(.034,.256,.009);
    bead(.058,.271,.005);
  }else if(kind===39){
    // Dandelion. A gust lifts seeds off one side of the crown.
    const bend=.024*Math.sin(phase*.68)+.01*pulse;
    stroke(-.107,-.289,.033+bend,-.172,bend,.065,.008,.004,.005,18);
    bead(bend,.065,.033);
    for(let i=0;i<14;i++){
      const a=i*Math.PI/7+.081*Math.sin(phase*.61);
      const dx=Math.cos(a),dy=Math.sin(a);
      const r=.162+.014*Math.sin(phase+i*1.63)+.015*beat;
      const gust=i<3?.041+.012*echo:0;
      const x=bend+dx*r+gust,y=.065+dy*r+gust*.29;
      stroke(bend+.98*gust,.065+.62*gust,x*.59+bend*.41-dy*.018,y*.55+.03,x,y,.006,0,.002,6);
      for(let s=-1;s<=1;s+=2){
        stroke(x,y,x+dx*.02,y+dy*.02,x+dx*.023+dy*.028*s,y+dy*.023-dx*.028*s,.005,.003,0,3);
      }
    }
  }else if(kind===40){
    // Thundercloud. The bolt forks under a swelling bank of clouds.
    const rise=.025*Math.sin(phase*.8)+.027*beat;
    const fork=.039*pulse;
    stroke(-.094,.139,-.047,.298+rise,.068,.179,.038,.041,.045,15);
    stroke(-.088,.123,-.259,.187,-.231,.051,.041,.017,.024,16);
    stroke(.047,.16,.207,.19,.228,.076,.044,.026,.032,17);
    stroke(-.235,.046,-.024,.023,.234,.063,.021,.015,.029,22);
    stroke(-.167,.081,0,.139,.161,.071,.016,.028,.024,13);
    stroke(.026,.08,-.03,.026,-.074,-.076,.05,.002,.006,11);
    stroke(-.074,-.076,0,-.058,.061,-.044,.006,.004,.021,9);
    stroke(.062,-.044,-.002,-.167,-.121+fork,-.297,.021,.006+strike*.016,0,16);
    stroke(.023,-.113,.081,-.125,.167+fork,-.211,.008,0,0,12);
    for(let i=-2;i<=2;i++){
      if(!i)continue;
      const x=.091*i,y=-.054-.06*echo+.025*Math.sin(phase+i);
      stroke(x+.021,-.007,x,y*.68,x-.009,y,.001,.005,.004,7);
      bead(x-.028,y-.052,.009);
    }
  }else if(kind===41){
    // Saturn. The far arc vanishes behind the planet.
    const slope=.31+.12*Math.sin(phase*.64)+.09*pulse;
    const ring=.277+.025*echo;
    for(let s=-1;s<=1;s+=2){
      const x=s*ring,y=x*slope;
      stroke(0,.162,s*.149,.154,s*.162,0,.027,.016,.018,18);
      stroke(s*.162,0,s*.153,-.157,0,-.162,.018,.008,.019,17);
      stroke(0,-.084,x*.96,y-.092,x,y,.015,.006,.003,21);
      stroke(x,y,x*.98,y+.064,s*.151,.073+s*.151*slope,.004,.008,.004,12);
      stroke(0,-.126,x*.92,y*.92-.124,x,y-.029,.002,.003,0,14);
    }
    const a=phase*.48;
    bead(.248*Math.cos(a),.237*Math.sin(a),.016+.009*bright);
    bead(-.19,.202,.007);
  }else if(kind===42){
    // A waxing crescent with a pulsing four-point star.
    const horn=.117+.042*Math.sin(phase*.58)+.018*pulse;
    for(let s=-1;s<=1;s+=2){
      const y=s*(.241+.014*echo);
      stroke(-.157,0,-.15,y*1.19,horn,y,.069,.032,0,28);
      stroke(-.10,0,-.108,y*.83,horn,y,.038,.003,0,22);
      stroke(-.265,0,-.257,y*.71,-.082,y*1.08,.002,.005,0,15);
      const r=.082+.031*beat;
      stroke(.133,.022,.133,.022+s*r*.41,.133,.022+s*r*1.25,.026,0,0,10);
      stroke(.133,.022,.133+s*r*.33,.022,.133+s*r,.022,.022,0,0,9);
      bead(.227,s*.145,.008+.005*bright);
    }
  }else if(kind===43){
    // Comet. The ion tail bends more slowly than the dust stream.
    const drift=.031*Math.sin(phase*.79)+.021*pulse;
    const head=-.136-drift;
    bead(head,-.112,.067+.018*beat);
    stroke(head-.093,-.112,head-.095,-.292,.012,-.149,.009,.009,0,17);
    stroke(head-.093,-.112,head-.105,-.023,-.106,-.009,.009,.003,0,13);
    for(let i=0;i<6;i++){
      const u=i*.2;
      const bend=.046*Math.sin(phase*.94-i*.53)+.036*echo;
      const x=.074+.211*u+.021*beat;
      const y=.254-.194*u+.024*Math.cos(phase-i);
      stroke(head,-.112,x*.26-.11+bend,-.051+.104*(1-u)+bend,x,y,.015,.025-.003*i,0,19,i*.041);
      bead(x-.027,y+.03,.011-.001*i);
    }
    flick(head-.054,-.179,-.131,.22);
  }else if(kind===44){
    // Six snow crystal arms, branching outward in two waves.
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3+phase*.135;
      const x=Math.sin(a),y=Math.cos(a);
      const r=.252+.017*Math.sin(phase+i)+.022*beat;
      stroke(0,0,x*.114,y*.114,x*r,y*r,.017,.001,.005,10);
      for(let j=0;j<2;j++){
        const d=r*(.28+.28*j),h=.042+.015*j+.015*echo;
        for(let s=-1;s<=1;s+=2){
          stroke(x*d,y*d,x*(d+.034)-s*y*.021,y*(d+.034)+s*x*.021,
            x*(d+h)-s*y*h,y*(d+h)+s*x*h,.012,.002,0,5,.08*j);
        }
      }
      bead(x*(r+.017),y*(r+.017),.009+.004*bright);
    }
  }else if(kind===45){
    // Flame. Two short tongues recoil around a long twisting tip.
    const lean=.055*Math.sin(phase*1.28)+.036*pulse;
    const high=.249+.038*beat+.019*Math.cos(phase);
    stroke(-.071,-.147,-.163,-.047,-.019+lean,.098,.032,.031,.029,17);
    stroke(-.019+lean,.098,.063+lean,.156,lean-.032,high,.029,.012,0,16);
    stroke(.086,-.093,.131,.056,lean-.032,high,.033,.026,0,22);
    for(let s=-1;s<=1;s+=2){
      const x=s*(.185+.018*Math.sin(phase*1.7+s)+.027*echo);
      const y=.068+.041*s+.034*beat;
      stroke(0,-.239,x*1.06,-.195,x*.82,-.071,.029,.03,.028,17);
      stroke(x*.82,-.071,x*1.24,.014,x,y,.028,.007,0,12);
      stroke(0,-.239,x*.72,-.147,x*.43,-.058,.026,.004,0,11);
      bead(x,y+.045,.012+.004*bright);
      flick(x,y,s*.143,.34);
    }
    stroke(0,-.231,-.059,-.127,.027-lean*.47,-.021,.009,.025,0,15);
  }else if(kind===46){
    // Saguaro. Jointed arms bloom at different phases of the beat.
    const top=.211+.019*Math.sin(phase*.75)+.017*beat;
    stroke(0,-.233,0,-.062,0,top,.033,.013,.046,22);
    bead(0,top,.046);
    for(let s=-1;s<=1;s+=2){
      const x=s*(.166+.014*Math.sin(phase+s*.72)+.021*echo);
      const y=-.052+.051*s;
      const arm=y+.158+.027*beat;
      stroke(0,y,x*.94,y-.017,x,y+.056,.024,.002,.023,15);
      stroke(x,y+.056,x,arm-.04,x,arm,.023,.005,.03,10);
      bead(x,arm,.03);
      for(let j=-1;j<=1;j++){
        const bloom=.029+.019*bright+.014*Math.sin(phase+j+s);
        stroke(x,arm+.016,x+.025*j,arm+.038,x+bloom*j,arm+.071-.021*j*j,.006,.013,0,6);
      }
      for(let j=0;j<4;j++){
        const h=.168-.104*j+.037*s;
        stroke(.021*s,h,.051*s,h+.004,.073*s,h+.037,.009,0,0,4);
      }
      stroke(0,-.22,.123*s,-.202,.282*s,-.253,.021,.005,0,17);
    }
    bead(.241,-.214,.012);
    bead(.263,-.207,.006);
  }else if(kind===47){
    // Palm. Wind runs from the arched trunk into successive fronds.
    const wind=.031*Math.sin(phase*.84)+.028*pulse;
    const x=.04+wind;
    stroke(-.099,-.225,-.084,-.006,x,.12,.028,0,.012,22);
    stroke(-.252,-.264,-.117,-.185,.186,-.246,0,.023,0,16);
    for(let s=-1;s<=1;s+=2){
      for(let i=0;i<4;i++){
        const gust=.023*Math.sin(phase*1.16+i*.84-s)+.021*echo;
        const tip=s*(.269-.047*(i-1)*(i-1))+.42*wind;
        const y=.211-.086*i-.036*(i===0?1:0)+gust;
        stroke(x,.12,tip*.71,.331-.067*i+gust,tip,y,.009,.021,0,13,.035*i);
        stroke(x,.12,tip*.61,.267-.056*i+gust,tip*.92,y-.035,.008,.008,0,5,.05*i);
      }
      bead(x+.026*s,.088,.024);
    }
    flick(.117,-.237,.32,.294);
  }else if(kind===48){
    // A falling droplet. Concentric ripples widen with the delayed beat.
    const fall=.035*Math.sin(phase)+.048*pulse;
    const tip=.243-.74*fall;
    for(let s=-1;s<=1;s+=2){
      const x=s*(.092+.021*echo);
      stroke(0,-.047-fall,x,-.051-fall,x,.042-fall,.027,.011,.029,15);
      stroke(x,.042-fall,x*.86,.102-fall,0,tip,.029,.006,0,16);
      stroke(0,.154-fall,x*.49,.043-fall,0,-.031-fall,.006,.014,.017,10);
      for(let i=0;i<2;i++){
        const rim=s*(.145+i*.123+.031*echo);
        const h=.035+.039*i;
        stroke(0,-.172-h,rim,-.172-h,rim,-.172,.011-.004*i,.003,.003,12,.14*i);
        stroke(0,-.172+h,rim,-.172+h,rim,-.172,.004,.001,.003,9,.14*i);
      }
      const lift=.021*Math.sin(phase+s)+.064*beat;
      stroke(.062*s,-.163,.126*s,-.11,.171*s,-.093+lift,.009,.004,0,9);
      bead(.19*s,-.061+lift,.013);
      bead(.207*s,-.032+lift,.006);
    }
  }
`;
