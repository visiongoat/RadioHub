// The same pressure brush as the original forms. A strike moves joints
// first, leaving secondary motion in the ears, tail, fins and wing tips.
export const inkWildlife = String.raw`
  else if(kind===17){
    // Cat, seated in profile. The tip curls back after the tail swings.
    const nod=.018*Math.sin(phase)+.028*pulse;
    const tail=.055*Math.sin(.82*phase)+.065*echo;
    stroke(.053,.102,.069,-.041,-.055,-.166,.036,.061,.071,23);
    stroke(-.067,-.152,-.071,-.214,.063,-.198,.066,.013,.017,13);
    stroke(.059,.021,.103,-.063,.093,-.195,.033,.003,.014,14);
    stroke(.09,-.195,.12,-.212,.163,-.205,.019,.005,0,9);
    bead(.072,.124+nod,.07);
    stroke(.062,.132+nod,.101,.079+nod,.164,.119+nod,.045,.009,.006,11);
    for(let s=-1;s<=1;s+=2){
      const x=.071+s*.048;
      stroke(x,.147+nod,x,.205+nod,x+s*(.021+.025*bright),.24+nod,.033,.003,0,9);
      stroke(.133,.118+nod,.181,.121+nod,.219,.104+nod+s*.019,.004,0,.001,8);
    }
    stroke(-.096,-.171,-.263,-.257,-.253,.023+tail,.029,.001,.017,21);
    stroke(-.253,.023+tail,-.245,.176+tail,-.158,.111+tail,.017,0,.011,14);
    stroke(-.158,.111+tail,-.126,.077+tail,-.173,.043+tail,.011,0,0,8);
    flick(-.173,.043+tail,-.19,.25);
  }else if(kind===18){
    // Horned owl. Open eye discs frame the beak as the head cocks.
    const tilt=.019*Math.sin(.72*phase)+.027*pulse;
    stroke(0,.026,0,-.116,0,-.214,.075,.05,.024,19);
    stroke(0,.034,0,.082,tilt,.171,.025,0,.009,10);
    for(let s=-1;s<=1;s+=2){
      const y=.111+s*tilt;
      const x=.152*s;
      stroke(0,.149,.081*s,.219+s*tilt,x,y,.021,.011,.014,12);
      stroke(x,y,x,.002+s*tilt,0,.049,.015,.013,.018,12);
      stroke(s*.084,y+.059,s*.14,y+.068,s*.18,y+.134+.017*bright,.029,.003,0,10);
      bead(.08*s+tilt*.3,y,.024+.007*beat);
      stroke(.096*s,.036,s*(.211+.053*echo),-.097,s*.087,-.227,.034,.023,0,16);
      stroke(.09*s,.021,.125*s,-.127,.029*s,-.203,.031,.013,.006,11);
      stroke(.042*s,-.166,.041*s,-.226,.074*s,-.252,.011,.001,.002,8);
      flick(x,y,s*.29,.38);
    }
    stroke(0,.069,0,.04,0,.001,.022,0,0,8);
  }else if(kind===19){
    // Breaching whale with a split fluke and a two-part spout.
    const arc=.03*Math.sin(phase*.75)+.047*pulse;
    const fin=.046*Math.sin(phase*.75-1.6)+.036*echo;
    stroke(.18,.044+arc,.031,-.155,-.181,-.067,.096,.043,.018,26);
    stroke(.202,.068+arc,.069,.135+arc,-.091,-.068,.068,.017,.024,19);
    stroke(-.157,-.073,-.23,-.032,-.22,.078+fin,.024,.002,.013,14);
    for(let s=-1;s<=1;s+=2){
      const y=.14+fin+s*arc;
      stroke(-.22,.061+fin,-.21+.068*s,.073+fin,-.211+.092*s,y,.014,.017,0,13);
      const h=.256+.033*beat-.014*s;
      stroke(.138,.11+arc,.138,.31,.14+s*.079,h,.006,.003,.001,14);
      bead(.144+s*.097,h-.016,.008);
      flick(.14+s*.081,h,s*.15,.22);
    }
    stroke(.068,-.04,.052,-.177,-.081,-.213+fin,.029,.02,0,16);
    stroke(-.064,-.048,-.139,.004,-.126,.056,.031,0,0,11);
  }else if(kind===20){
    // Flamingo. The S neck rocks over one planted leg.
    const rock=.023*Math.sin(phase)+.033*pulse;
    const heel=-.1+.055*echo;
    stroke(-.242,.014,-.066,-.097,.088,-.003,.002,.057,.024,23);
    stroke(-.207,.004,-.072,.081,.082,-.008,.003,.035,.034,17);
    stroke(.074,-.005,.168,.026,.067,.137+rock*.55,.026,0,.015,15);
    stroke(.067,.137+rock*.55,-.007,.242+rock,.14,.245+rock,.015,.001,.022,17);
    bead(.141,.236+rock,.035);
    stroke(.153,.236+rock,.216,.247+rock,.207,.167+rock,.018,.005,.002,10);
    stroke(-.045,-.065,-.056,-.172,-.058,-.286,.008,0,.004,16);
    stroke(-.058,-.286,-.025,-.295,.006,-.288,.005,.002,0,7);
    stroke(.018,-.057,.069,-.117,.128,heel-.04,.008,0,.005,11);
    stroke(.128,heel-.04,.047,heel-.062,-.095,heel-.091,.006,0,.002,13);
    for(let j=0;j<3;j++)stroke(-.034,.009,-.15,.058,-.265+j*.013,.056-.022*j+rock,.012,.007,0,12);
    flick(-.262,.055+rock,-.12,.51);
  }else if(kind===21){
    // Hare at full stretch. Rear feet fold underneath on the rebound.
    const leap=.029*Math.sin(phase*1.25)+.042*pulse;
    stroke(-.144,-.055,-.067,.083+leap,.094,.018+leap,.062,.044,.035,22);
    stroke(.081,.012+leap,.132,.124+leap,.239,.045+leap,.036,.038,.007,16);
    bead(-.208,-.033,.033);
    for(let s=-1;s<=1;s+=2){
      const ear=.218+.045*s+.038*echo;
      const paw=.255+s*.048;
      stroke(.135,.09+leap,.053,.131+leap,-.038+.091*s,ear,.012,.021,0,17);
      stroke(.088,.001+leap,.121,-.117+leap,paw,-.084+.047*s+leap,.023,.003,.003,16);
      stroke(-.134,-.029,-.021,-.11,-.115,-.14+s*.023,.048,.009,.017,14);
      stroke(-.115,-.14+s*.023,-.209,-.146,-paw,-.18+.051*s+.067*echo,.018,.003,.001,15);
      flick(-paw,-.18+.051*s+.067*echo,-.25,.25);
    }
  }else if(kind===22){
    // Stag. Each tine grows out of the curving main beam.
    const nod=.021*pulse+.013*Math.sin(phase);
    stroke(0,.01,0,-.102,0,-.236,.047,.035,.023,18);
    for(let s=-1;s<=1;s+=2){
      const x=s*(.247+.032*echo);
      const y=.249+nod+s*.012*variation;
      stroke(.026*s,-.03,x*.89,.032,x,y,.019,0,.001,21);
      for(let j=1;j<=3;j++){
        const t=.195*j,u=1-t;
        const a=.026*s*u*u+x*(1.78*u*t+t*t),b=-.03*u*u+.064*u*t+y*t*t;
        stroke(a,b,a-s*.024,b+.065,a-s*(.025+.021*bright),b+.092+.017*j+nod,.009,0,0,10,.05*j);
      }
      stroke(x*.885,y*.46,x*1.14,y*.69,x*1.093,y+.014,.008,0,0,9);
      stroke(s*.04,-.067,s*.123,-.033,s*.196,-.064+nod,.016,.02,0,11);
      stroke(s*.053,-.067,s*.114,-.142,s*.026,-.197,.02,.004,0,10);
      flick(x,y,s*.26,.24);
    }
  }else if(kind===23){
    // Running fox. The hind legs and the tip of the brush follow the
    // shoulders with a delay, opening a gap under the arched back.
    const spring=.026*Math.sin(phase*1.35)+.021*pulse;
    const tail=.059*Math.sin(phase*1.35-1.6)+.047*echo;
    stroke(-.116,-.032,-.01,.024+spring,.133,.026,.034,.024,.044,23);
    stroke(-.091,-.045,.051,.041+spring,.167,.105+spring,.037,.018,.037,17);
    stroke(.123,.092+spring,.183,.111+spring,.286,.041+spring,.05,.01,.004,16);
    stroke(.131,.099+spring,.113,.135+spring,.106,.219+spring,.031,.004,0,12);
    stroke(.179,.101+spring,.163,.148+spring,.181,.194+spring,.026,.004,0,11);
    stroke(-.109,-.029,-.241,-.028+tail,-.293,.155+tail,.022,.042,.001,23);
    stroke(-.122,-.032,-.21,.004+tail,-.229,.136+tail,.012,.019,0,14);
    for(let s=-1;s<=1;s+=2){
      const step=s*(.036+.022*beat);
      stroke(.08,.013,.121,-.091+step,.205+step,-.128+spring,.023,.002,.006,15);
      stroke(-.086,-.013,-.106,-.113+step,-.213+step,-.176-spring,.036,0,.005,15);
    }
    flick(-.293,.155+tail,-.09,.28);
  }else if(kind===24){
    // Crab. The two pincers snap out of phase.
    stroke(-.153,0,0,.023,.153,0,.018,.069,.018,15);
    for(let s=-1;s<=1;s+=2){
      const open=.031+.037*(s<0?beat:echo)+.014*Math.sin(phase+s);
      const x=.227*s;
      stroke(.092*s,.018,x,.05,x,.137,.015,.005,.027,10);
      for(let k=-1;k<=1;k+=2)
        stroke(x,.127,x+s*k*.082,.198,x+s*k*open,.239,.034,.007,0,9);
      stroke(.048*s,.056,.05*s,.08,.063*s,.096,.007,.002,.007,6);
      bead(.063*s,.099,.015);
      for(let j=0;j<4;j++){
        const a=s*(.228-j*.034),b=.004-.037*j;
        const sway=.013*Math.sin(phase*1.43+j+s)+.021*pulse;
        stroke(.087*s,-.017-j*.009,a*.8,b-.008,a,b,.012,.003,.006,5);
        stroke(a,b,a+s*.027,b-.009,a+s*(.043-.013*j+sway),b-.104+sway,.008,.003,.001,6);
      }
      flick(x,.23,s*.28,.29);
    }
  }else if(kind===25){
    // Swan. The folded flight feathers lift in sequence.
    const nod=.024*Math.sin(phase*.86)+.027*pulse;
    stroke(-.266,-.051,-.002,-.241,.137,-.074,.003,.064,.037,23);
    stroke(-.12,-.121,.097,-.186,.151,-.049,.03,.026,.017,17);
    stroke(.115,-.1,.207,-.047,.098,.103,.042,0,.016,17);
    stroke(.098,.103,.023,.274+nod,.177,.221+nod,.016,.005,.015,16);
    bead(.175,.217+nod,.031);
    stroke(.175,.217+nod,.214,.197+nod,.255,.159+nod,.017,.002,.001,8);
    for(let i=0;i<5;i++){
      const y=.133-.056*i+.019*Math.sin(phase+i*.69)+.063*echo;
      const x=-.138-.033*i;
      stroke(.051,-.109,-.081,-.129+i*.02,x,y,.025,.023-.003*i,0,16,.061*i);
      if(i===0)flick(x,y,-.37,.26);
    }
    stroke(-.227,-.212,-.018,-.192,.254,-.203,.002,.004,0,21);
  }else if(kind===26){
    // Scallop. Fluted ridges separate towards the waving lip.
    for(let i=-4;i<=4;i++){
      const a=i*(.273+.028*pulse),wave=.015*Math.sin(phase-i*.67);
      const r=.439-.009*i*i+wave+.017*echo;
      const x=r*Math.sin(a),y=r*Math.cos(a)-.19;
      stroke(0,-.196,x*.53,y*.46-.105,x,y,.014,.018,.021,17,.03*Math.abs(i));
      bead(x*1.025,y+.027,.006+.005*bright);
      if(i===-3||i===3)flick(x,y,x,.39);
    }
    for(let s=-1;s<=1;s+=2)
      stroke(0,-.18,.054*s,-.165,.129*s,-.217,.025,.014,.002,11);
  }else if(kind===27){
    // Bat. The membrane stretches across three articulated fingers.
    const lift=.055*Math.sin(phase*1.68)+.062*pulse;
    stroke(0,.081,0,.012,0,-.173,.029,.022,0,11);
    for(let s=-1;s<=1;s+=2){
      const x=s*(.159+.027*echo),y=.142+lift+s*.017*variation;
      const tip=.032+lift*1.42+.026*echo;
      stroke(0,.061,.041*s,.116,.044*s,.152,.014,.002,0,6);
      stroke(.019*s,.011,x*.7,.079,x,y,.026,.011,.017,10);
      stroke(x,y,x*1.46,y+.036,.304*s,tip,.018,.012,.001,10);
      for(let j=0;j<3;j++){
        const a=s*(.304-j*.093),b=tip-j*(.076+lift*.44);
        stroke(x,y,a*.83,b+.07,a,b,.021,.036,.001,10);
        stroke(a,b,a-s*.072,b+.042,a-s*.093,b-.076-lift*.44,.005,.016,.001,6);
      }
      stroke(.029*s,-.067,x*.55,-.01,x,y,.028,.037,.011,10);
      flick(s*.304,tip,s*.17,.46);
    }
  }else if(kind===28){
    // Elephant. A travelling bend runs to the tip of the trunk.
    const curl=.051*Math.sin(.94*phase)+.066*echo;
    stroke(-.18,.023,-.081,.122,.102,.017,.053,.056,.064,23);
    stroke(.069,.079,.153,.128,.203,.004,.046,.053,.028,15);
    stroke(.183,.037,.254,-.177,.28,-.04+curl,.034,.001,.012,18);
    stroke(.28,-.04+curl,.304,.016+curl,.254,.026+curl,.013,0,.005,9);
    stroke(.144,.014,.184,-.093,.261,-.077,.015,0,0,10);
    stroke(.091,.085,.014,.127-.044*beat,.014,-.055,.046,.021,.005,14);
    for(let j=0;j<4;j++){
      const x=-.176+j*.09;
      const step=.029*Math.sin(phase+j*2.7)+.035*pulse;
      stroke(x,-.004,x-.023,-.088,x+step,-.194+Math.abs(step),.035,.004,.021,13);
      stroke(x+step,-.194+Math.abs(step),x+step+.02,-.2+Math.abs(step),x+step+.036,-.2+Math.abs(step),.016,0,0,6);
    }
    stroke(-.167,.067,-.254,.064,-.259-.029*beat,-.114,.011,0,.003,14);
    flick(.259,.024+curl,-.16,.47);
  }else if(kind===29){
    // Starfish. A ripple rolls around the five independently curled rays.
    for(let i=0;i<5;i++){
      const a=i*1.256637+.19*Math.sin(phase*.41);
      const x=Math.sin(a),y=Math.cos(a);
      const bend=.052*Math.sin(phase+i*1.25)+.045*pulse;
      const r=.249+.018*Math.sin(phase*.84+i*2.51)+.022*echo;
      stroke(0,0,x*.123-y*bend,y*.123+x*bend,x*r+y*bend,y*r-x*bend,.049,.008,.003,19);
      stroke(.011*x,.011*y,x*.109+y*.044,y*.109-x*.044,x*.186+y*bend*.27,y*.186-x*bend*.27,.035,.01,0,13);
      bead(x*r+y*bend,y*r-x*bend,.007+.004*bright);
      if(i%2===0)flick(x*r+y*bend,y*r-x*bend,x*.32,y*.32);
    }
  }else if(kind===30){
    // Snail. A spiral shell rides a slow crawling wave.
    const feel=.027*Math.cos(phase)+.034*pulse;
    stroke(-.307,-.145,-.079,-.219,.189,-.147,.001,.028,.025,23);
    stroke(.077,-.16,.194,-.181,.203,.019+feel,.023,.024,.027,16);
    bead(.206,.017+feel,.038);
    for(let s=-1;s<=1;s+=2){
      const x=.21+s*(.061+.028*echo);
      stroke(.205,.027+feel,.21+s*.025,.083+feel,x,.122+feel,.009,0,.003,11);
      bead(x,.122+feel,.013);
      flick(x,.122+feel,.11*s,.38);
    }
    const roll=.17*Math.sin(phase*.75)+.17*echo;
    let x=.019,y=-.143;
    for(let j=1;j<=12;j++){
      const a=j*.937-.96+roll,r=.184-j*.0138;
      const u=-.069+r*Math.cos(a),v=.032+r*Math.sin(a);
      const m=(r+.007)/.892;
      stroke(x,y,-.069+m*Math.cos(a-.468),.032+m*Math.sin(a-.468),u,v,.031-.0016*j,0,.029-.0016*j,9,.017*j);
      x=u;y=v;
    }
  }else if(kind===31){
    // Bee. Stagger the wing pair above the striped abdomen.
    const buzz=.046*Math.sin(phase*3.1)+.042*pulse;
    stroke(-.092,-.041,-.023,.008,.089,.009,.024,.036,.034,14);
    stroke(-.207,-.093,-.126,-.038,-.079,-.036,.004,.004,.009,11);
    bead(.132,.024,.047);
    for(let i=0;i<3;i++){
      const x=-.108-.041*i,y=-.048-.022*i;
      stroke(x-.02,y+.053,x+.026,y,x+.011,y-.051+.009*i,.005,.013,0,11);
      stroke(.053-.051*i,-.023,.068-i*.081,-.11,.106-.084*i,-.145+.034*echo,.008,.003,.001,10);
    }
    stroke(-.182,-.088,-.214,-.11,-.258,-.121,.014,.003,0,9);
    for(let s=-1;s<=1;s+=2){
      const x=-.055+s*.133,y=.211+s*buzz;
      stroke(.01,.021,x-.088,y*.71,x,y,.008,.008,.012,14);
      stroke(.01,.021,x+.079,y*1.19,x,y,.014,.012,.011,14);
      stroke(.149,.051,.207,.142,.239+.024*s,.09+.025*s,.005,0,.002,10);
      flick(x,y,s*.22,.28);
    }
  }else if(kind===32){
    // Sea lion. A balancing droplet hangs over the upturned nose.
    const nose=.129+.022*Math.sin(phase)+.034*pulse;
    stroke(-.18,-.152,.061,-.199,.087,.038,.019,.071,.036,24);
    stroke(.069,-.064,.141,.02,.109,nose-.042,.04,.021,.031,15);
    stroke(.107,nose-.057,.134,nose-.016,.179,nose,.033,.005,.009,10);
    bead(.177,nose,.012);
    bead(.186,nose+.064+.054*echo,.042);
    for(let s=-1;s<=1;s+=2){
      const x=-.257+s*.034,y=-.121+s*.058+.049*echo;
      stroke(-.149,-.151,-.22,-.13+s*.044,x,y,.018,.011,.001,13);
      stroke(.03,-.08,.102,-.199,.182+s*.066,-.192-s*.033+.02*pulse,.023,.01,0,15);
      stroke(.148,nose-.022,.179,nose-.039,.236,nose-.041+s*.017,.004,0,0,8);
      flick(x,y,-.16,.39);
    }
  }
`;
