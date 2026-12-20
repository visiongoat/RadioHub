export const inkAnalog = String.raw`else if(kind===72){
    // Compact cassette. Ink winds between two independently turning hubs.
    const bow=.018*Math.sin(phase*.71)+.038*pulse;
    stroke(-.235,.173,-.043,.195+bow,.236,.173,.014,.006,.014,22);
    stroke(-.241,-.175,.028,-.182-bow,.243,-.175,.014,.009,.014,22);
    for(let s=-1;s<=1;s+=2){
      const x=s*(.275+.012*pulse);
      stroke(s*.235,.173,x,.174,x,.121,.014,.005,.012,6);
      stroke(x,.121,x+s*.016*echo,-.008,x,-.121,.012,.007,.013,12);
      stroke(x,-.121,x,-.175,s*.24,-.175,.013,.004,.014,6);
      const hub=s*.131,r=.059+s*.012*Math.sin(phase*.57);
      for(let j=0;j<4;j++){
        const a=phase*(.92+s*.11)+j*Math.PI*.5;
        const u=r*Math.cos(a),v=r*Math.sin(a);
        stroke(hub+u,.025+v,hub+u-v,.025+v+u,hub-v,.025+u,.009,j===1?.013:.002,.009,7);
        bead(hub+u*.76,.025+v*.76,.009);
      }
      stroke(.133*s,-.104,.157*s,-.104,.179*s,-.17,.007,.003,.006,8);
      bead(.103*s,-.136,.008);
      bead(.232*s,.119,.008+.005*beat);
    }
    stroke(-.135,-.104,.004,-.091,.135,-.104,.008,.001,.008,13);
    stroke(-.132,.115,.013,.125+bow,.191,.116,.001,.008,0,17);
    stroke(-.066,.022,.033,.014+.027*echo,.066,.022,.007,.005,.006,10);
  }else if(kind===73){
    // A platter with eccentric grooves. The stylus rides the lead-in,
    // then slides inwards as the kick relaxes.
    const cx=-.052,r=.228+.013*pulse;
    bead(cx,0,.014+.009*beat);
    for(let j=0;j<6;j++){
      const a=phase*.79+j*Math.PI/3;
      const mid=a+Math.PI/6;
      stroke(cx+r*Math.cos(a),r*Math.sin(a),cx+r*1.155*Math.cos(mid),r*1.155*Math.sin(mid),
        cx+r*Math.cos(a+Math.PI/3),r*Math.sin(a+Math.PI/3),.012,j===1?.021:.005,.012,13);
    }
    for(let j=0;j<4;j++){
      const a=phase*.79+j*Math.PI*.5;
      const u=Math.cos(a),v=Math.sin(a);
      stroke(cx+.069*u,.069*v,cx+.069*(u-v),.069*(v+u),cx-.069*v,.069*u,.007,.006,.007,8);
      const ring=.158+.023*Math.sin(j*2.7)+.018*echo;
      stroke(cx+ring*u,ring*v,cx+ring*(u-v),ring*(v+u),cx-ring*v,ring*u,.001,.005+j*.002,0,13,.12);
    }
    const arm=.405+.081*echo-.072*pulse+.04*Math.sin(phase*.43);
    const x=.261-.319*Math.sin(arm),y=.175-.319*Math.cos(arm);
    bead(.261,.175,.038+.009*beat);
    stroke(.281,.235,.25,.19,.261,.175,.018,.002,.013,6);
    stroke(.261,.175,.243,-.043,x,y,.011,.002,.009,16);
    stroke(x,y,x-.041,y-.011,x-.073,y+.014,.011,.011,.005,9);
    stroke(x-.061,y+.009,x-.082,y+.021,x-.093,y+.03,.021,.005,.008,6);
    flick(cx-r*.62,-r*.78,.41,-.09);
  }else if(kind===74){
    // Two three-spoke reels shed a springy length of tape over the heads.
    const pull=.012*Math.sin(phase)+.024*pulse;
    for(let s=-1;s<=1;s+=2){
      const x=.148*s,y=.073+s*pull*.38;
      const r=.117+.011*s*Math.sin(phase*.5);
      const turn=-phase*(.74+s*.087)+.42*s;
      for(let j=0;j<4;j++){
        const a=turn+j*Math.PI*.5,u=r*Math.cos(a),v=r*Math.sin(a);
        stroke(x+u,y+v,x+u-v,y+v+u,x-v,y+u,.009,.004,.009,9);
      }
      for(let j=0;j<3;j++){
        const a=turn+j*2*Math.PI/3,u=Math.cos(a),v=Math.sin(a);
        stroke(x,y,x+.047*u-.032*v,y+.047*v+.032*u,x+r*u,y+r*v,.015,.017,.007,8);
      }
      bead(x,y,.026);
      const roller=.164*s;
      stroke(x+s*r,y,.248*s,-.037,roller,-.103,.004,.003,.005,12);
      bead(roller,-.102,.021+.006*beat);
      stroke(roller,-.115,.083*s,-.124+pull,0,-.112,.005,.002,.005,9);
      stroke(.24*s,-.023,.244*s,-.209,.207*s,-.203,.001,.006,.009,11);
    }
    stroke(-.207,-.203,-.034,-.213+pull,.207,-.203,.009,.005,.009,17);
    for(let j=0;j<4;j++)bead(-.161+j*.046,-.155,.011+.003*beat);
    stroke(.051,-.156,.116,-.151,.179,-.156,.002,.012,.002,11);
  }else if(kind===75){
    // A wet VU dial. Fast attack swings the needle across the arc,
    // the suspended droplets on the hot end trail its return.
    const swing=-.76+1.23*beat+.56*echo+.15*Math.sin(phase*1.17);
    const pivot=-.142;
    for(let i=-6;i<=6;i++){
      const a=i*.179,u=Math.sin(a),v=Math.cos(a);
      const hot=ease(.66,1,1-Math.abs(a-swing));
      const end=.314+(i%3===0?.046:.019)+hot*.033;
      stroke(.288*u,pivot+.288*v,u*.316,pivot+.316*v,u*end,pivot+v*end,.003,i%3===0?.009:.004,.002,6,.02*(i+6));
      if(i>2)bead(u*(end+.026),pivot+v*(end+.026),.005+.009*hot);
    }
    stroke(-.285,-.011,-.163,.169,0,.141,.002,.006,.007,18);
    stroke(0,.141,.158,.146,.271,-.018,.007,.013,.001,18);
    stroke(-.285,-.089,-.118,-.296,.159,-.199,.001,.019,.011,21);
    stroke(.159,-.199,.274,-.163,.283,-.072+.019*echo,.011,.008,0,11);
    const tip=.312+.023*pulse;
    stroke(0,pivot,.114*Math.sin(swing-.14*pulse),pivot+.114*Math.cos(swing),
      tip*Math.sin(swing),pivot+tip*Math.cos(swing),.019,.001,.001,23);
    bead(0,pivot,.036+.009*beat);
    stroke(-.087,pivot,0,pivot+.123,.087,pivot,.002,.011,.002,14);
    flick(.289,.052,.23,.55);
  }else if(kind===76){
    // A narrow wave of pigment travels through an uneven bank of reeds.
    const tide=Math.sin(phase*.55);
    for(let i=-6;i<=6;i++){
      const x=i*.047,wave=Math.sin(phase*1.39-i*.91);
      const bend=.018*Math.cos(phase-i*.51)+.022*pulse;
      const y=.039*Math.sin(i*.59+phase*.47);
      const amp=(1-Math.abs(i)/7)*(.11+.067*wave+.098*(i<0?beat:echo));
      const top=y+amp+.015,low=y-amp*(.76+.15*tide)-.012;
      const pressure=.009+.006*(1-Math.abs(i)/6);
      stroke(x,low,x-bend,y,x+bend*.42,top,.003,pressure,.002,13,.035*Math.abs(i));
      if(i%2===0){
        bead(x+bend*.58,top+.018+.023*strike,.006+.006*bright);
        bead(x-bend*.38,low-.021-.022*echo,.005+.004*echo);
      }
    }
    stroke(-.282,.011,-.328,.045*tide,-.355,-.031,.007,.003,0,9);
    stroke(.282,-.011,.324,-.047*tide,.354,.032,.006,.002,0,9);
  }`;
