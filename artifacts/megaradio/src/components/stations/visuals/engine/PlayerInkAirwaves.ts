export const inkAirwaves = String.raw`else if(kind===77){
    // The reflector rocks on its pivot. The far wave lingers behind the feed.
    const nod=.019*Math.sin(.82*phase)+.029*pulse;
    const lip=.187+nod, rim=-.108-nod;
    const x=.051+.033*beat-nod,y=.155+.028*beat+nod;
    stroke(-.269,lip,-.215,-.251,.163,rim,.001,.038,.003,30);
    stroke(-.269,lip,-.142,-.101,.163,rim,.001,.012,.003,25);
    stroke(-.269,lip,.041,.163,.163,rim,.002,.005,.001,26);
    stroke(-.235,.133,-.191,-.043,-.102,-.059,.001,.015,0,13,.09);
    stroke(-.133,.001,-.034,.063,x,y,.018,.002,.009,14);
    stroke(.081,-.074,.095,.013,x,y,.006,.002,.004,12,.12);
    bead(x,y,.026+.007*strike);
    stroke(-.091,-.097,-.082,-.228,-.159,-.24,.018,.012,.004,14);
    stroke(-.092,-.094,-.046,-.25,.041,-.242,.01,.004,.001,14);
    stroke(-.24,-.257,-.118,-.217,.127,-.256,.002,.015,0,17);
    for(let i=0;i<2;i++){
      const r=.082+i*.081+.03*(i?echo:beat);
      stroke(x-r*.39,y+r*.82,x+r*.85,y+r*.97,x+r,y-r*.27,.001,.012-i*.004,0,15,.07+i*.15);
      bead(x+r,y-r*.47,.007+.003*bright);
    }
  }else if(kind===78){
    // The solar wings flex out of phase. Divisions in the ink catch the light.
    const tilt=.36+.14*Math.sin(.79*phase)+.1*pulse;
    const dish=-.089-.018*echo;
    for(let s=-1;s<=1;s+=2){
      const wing=s*(.298+.02*(s>0?beat:echo))*(.62+.38*opening);
      const root=s*.104,rise=wing*tilt+.046;
      stroke(s*.058,.043,s*.092,.045,root,root*tilt+.049,.014,.002,.01,6);
      stroke(root-.026,root*tilt+.117,wing*.69,rise+.055,wing-.029,rise+.066,.009,.006,.001,11);
      stroke(root+.026,root*tilt-.018,wing*.69,rise-.079,wing+.027,rise-.035,.01,.004,.002,11);
      for(let j=0;j<4;j++){
        const x=root+(wing-root)*j/3;
        const y=x*tilt+.046;
        stroke(x-.026,y+.07,x-.002,y+.012,x+.026,y-.065,.003,j===1?.018:.007,.003,7);
      }
      stroke(-.027+s*.06,.147+s*.022,s*.076,.088,.027+s*.056,-.033+s*.018,.006,.022,.015,13);
    }
    stroke(-.081,.127,-.024,.173,.035,.169,.003,.022,.006,10);
    stroke(-.051,dish-.047,-.018,.067,.144,dish+.023,.002,.034,.002,17);
    stroke(-.051,dish-.047,.031,dish-.013,.144,dish+.023,.001,.007,.002,12);
    stroke(.042,dish+.014,.068,dish-.033,.083,dish-.092,.012,.001,.005,9);
    bead(.083,dish-.092,.018);
    stroke(.011,dish-.089,.076,dish-.205,.178,dish-.093,.001,.01,.001,15,.19);
    flick(.178,dish-.093,.116,.18);
  }else if(kind===79){
    // A round stage capsule. Energy travels down the slack cable to the tip.
    const lift=.021*beat+.009*Math.sin(phase);
    const x=.112+lift,y=.145+lift;
    const r=.101+.009*beat;
    for(let s=-1;s<=1;s+=2){
      stroke(x-s*r,y,x-s*r,y+r,x,y+r,.016,.018,.009,13);
      stroke(x-s*r,y,x-s*r,y-r,x,y-r,.016,.009,.02,13);
      stroke(-.122-s*.016,-.11+s*.016,-.042-s*.029,-.006+s*.029,x-.062-s*.045,y-.068+s*.045,.009,.009,.015,17);
    }
    stroke(x-r*.69,y+r*.71,x-.032,y-.043,x+r*.72,y-r*.7,.009,.004,.006,16);
    stroke(x-.028,y+.044,x+.029,y+.096,x+.07,y+.018,.001,.02,.004,11);
    stroke(x-.066,y-.005,x-.051,y-.051,x+.013,y-.064,.004,.014,.002,10);
    stroke(-.123,-.108,-.06,-.038,x-.091,y-.049,.018,.014,.001,15);
    stroke(-.16,-.122,-.145,-.143,-.126,-.152,.008,.01,.003,7);
    const swing=.045*Math.sin(phase*1.14)-.03*echo;
    const end=.063*Math.sin(phase*1.14-1.6)+.06*echo;
    stroke(-.14,-.138,-.299,-.288,-.094,-.249+swing,.01,.003,.009,20);
    stroke(-.094,-.249+swing,.107,-.201-swing,.172,-.205+end,.009,.003,.006,18);
    stroke(.172,-.205+end,.255,-.196+end,.265,-.102+end,.006,.007,0,12);
    flick(.265,-.102+end,-.051,.169);
  }else if(kind===80){
    // A flared horn. The voice bends through the mouth before fanning out.
    const lift=.024*beat+.016*Math.sin(.93*phase);
    const rim=.101+.027*beat;
    const mouth=.09+lift;
    const flare=.168+.024*pulse;
    for(let s=-1;s<=1;s+=2){
      const end=rim-s*.048,high=mouth+s*flare;
      stroke(-.168,.009+s*.057,-.027,.04+s*.062,end,high,.014,s>0?.017:.01,.005,21);
      stroke(rim-.069,mouth-.017,rim-.068-s*.047,high-.014,end,high,.013,.004,.005,12);
      stroke(rim+.068,mouth+.014,rim+.068-s*.048,high+.014,end,high,.018,.005,.005,12);
    }
    stroke(-.174,-.049,-.202,.003,-.179,.073,.014,.014,.006,12);
    stroke(-.187,.056,-.309,.07,-.256,-.035,.013,.027,.014,14);
    stroke(-.256,-.035,-.222,-.046,-.168,-.032,.014,.005,.007,8);
    stroke(-.168,-.043,-.166,-.163,-.098,-.225,.027,.012,.018,16);
    stroke(-.107,-.045,-.108,-.174,-.066,-.203,.01,.002,.004,14);
    stroke(-.111,-.224,-.083,-.228,-.059,-.197,.013,.011,.002,7);
    stroke(-.125,.03,-.05,.068,.015,.138+lift,.001,.014,0,15);
    bead(rim-.015,mouth,.024+.009*beat);
    for(let j=-1;j<=1;j++){
      const x=.306-.04*j*j+.027*echo;
      const y=mouth+j*(.136+.041*echo)+.025;
      stroke(rim+.112,mouth+j*.062,x-.044,y-.026*j,x,y,.008,.005,0,10,.12);
      bead(x+.018,y+.015*j,.005+.004*bright);
    }
  }else if(kind===81){
    // A globe in a tilted, open orbit. The wet front of the orbit carries
    // the signal, leaving a string of smaller drops as the wave recedes.
    const r=.187+.012*beat;
    const twist=.047*Math.sin(phase*.66)+.014*pulse;
    for(let s=-1;s<=1;s+=2){
      const x=s*r;
      stroke(x,0,x,r,0,r,.014,.009,.009,14);
      stroke(x,0,x,-r,0,-r,.014,.005,.009,14);
      stroke(0,r,x*.58+twist,r,x*.58+twist,0,.005,.005,.006,10);
      stroke(x*.58+twist,0,x*.58+twist,-r,0,-r,.006,.003,.002,10);
      stroke(x,0,x*.88,-.038,0,-.038,.004,.004,.006,9);
      stroke(x*.86,.096,x*.69,.057,0,.059,.002,.003,.005,9);
    }
    const tilt=.138+.043*echo+.018*Math.sin(.86*phase);
    stroke(-.322,-tilt,-.35,-tilt+.062,-.203,-tilt*.46,.009,.004,.001,11);
    stroke(-.322,-tilt,-.287,-tilt-.091,.048,-.061,.009,.006,.011,19);
    stroke(.048,-.061,.322,tilt-.065,.321,tilt,.011,.008,.004,18);
    stroke(.321,tilt,.316,tilt+.056,.21,tilt-.003,.004,.004,0,10);
    const t=.69+.13*Math.sin(phase*1.5)+.055*beat;
    const x=.048+.548*t-.275*t*t;
    const y=-.061+(tilt-.004)*(2-t)*t+.065*t*t;
    bead(x,y,.028+.009*beat);
    for(let i=1;i<=4;i++)bead(x-.012*i,y-.021*i-.002*i*i,.017-.003*i);
    const swell=.014*echo;
    stroke(-.225,.07,-.2,.195,-.078,.219,.001,.012,.002,10,.09);
    stroke(-.274-swell,.103,-.24,.234+swell,-.12,.263+swell,0,.008,0,11,.17);
  }`;
