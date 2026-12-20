import { fluidAperture } from './PlayerFluidStage';

// Draw each drop only over its footprint. Summing the fields before shading
// gives a single surface as streams stretch, pinch off and coalesce.
export const dropVertex = /* glsl */ `
attribute vec4 point;
attribute vec3 material;
varying mediump vec2 local;
varying mediump vec3 ink;

void main(){
    gl_Position=vec4(point.xy*2.,0.,1.);
    local=point.zw;
    ink=material;
}
`;

export const dropFragment = /* glsl */ `
precision mediump float;
varying mediump vec2 local;
varying mediump vec3 ink;

void main(){
    float taper=clamp(1.+local.x*ink.x,.36,1.32);
    vec2 d=vec2(local.x,local.y/taper);
    float dist2=dot(d,d);
    float f=max(0.,1.-dist2);
    float broad=max(0.,1.-dist2*.5);
    float mass=f*f*f;
    float shadow=ink.z*exp(-dist2*1.15);
    gl_FragColor=vec4(mass*.5, broad*broad*broad*.108, mass*ink.y, shadow);
}
`;

export const playerFluidShader = /* glsl */ `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
${fluidAperture}
uniform vec2 size;
uniform float warmth;
uniform vec2 tilt;
uniform sampler2D field;

float bell(float value){
  return exp(-value*value);
}

vec3 chamberLight(vec2 p,vec2 tilt,out float beam){
    vec2 lightDrift=tilt*.018;
    float belowRoof=clamp(.50-p.y,0.,1.0);
    float beamX=p.x+.055+lightDrift.x+belowRoof*.075;
    float emitter=bell(length(vec2(beamX*7.9,belowRoof*9.5)));
    beam=bell(beamX/(.108+belowRoof*.42))*exp(-belowRoof*2.35);
    float bounce=bell(length((p-vec2(.025,-.36)+lightDrift)*vec2(2.1,3.8)));
    float volume=bell(length((p-vec2(-.024,.059)-lightDrift)*vec2(1.83,1.55)));
    float falloff=smoothstep(.30,.73,length((p+vec2(.02,-.024))*vec2(1.,.98)));
    // The white diffuser picks up the player's petrol colour at the sides.
    vec3 chamber=mix(vec3(.80,.884,.896),vec3(.66,.80,.834),smoothstep(-.50,.60,p.x+.28*p.y));
    chamber+=vec3(.117,.084,.067)*volume;
    chamber+=vec3(.088,.098,.110)*beam;
    chamber+=vec3(.187,.161,.148)*emitter;
    chamber+=vec3(.095,.084,.062)*bounce;
    chamber-=vec3(.108,.083,.075)*falloff;
    float floorMask=1.-smoothstep(.10,.51,abs(p.x));
    float meniscus=p.y+.431-.094*p.x*p.x-tilt.x*p.x*.046;
    chamber-=vec3(.046,.037,.029)*bell((meniscus+.018)/.029)*floorMask;
    chamber+=vec3(.070,.065,.060)*bell(meniscus/.016)*floorMask;
    return chamber;
}

void main(){
    vec2 uv=gl_FragCoord.xy/size;
    float exposure=1.;
    vec2 p=uv-.5;
    if(reveal<1.){
      // A soft spill of light, independent of the liquid above it. Keep
      // the original rounded glass still until the player fades beneath it.
      vec2 local=(uv-origin.xy)/origin.zw;
      vec2 q=abs(local)-.452;
      float sd=length(max(q,0.))+min(0.,max(q.x,q.y))-.048;
      float feather=.002+.28*smoothstep(0.,.42,reveal);
      float windowLight=1.-smoothstep(-feather,feather,sd);
      float travel=length((uv-origin.xy)*vec2(.83,1.));
      float wash=smoothstep(.02+.39*travel,.56+.42*travel,reveal);
      exposure=mix(windowLight,1.,wash);
      p=mix(clamp(local,vec2(-.5),vec2(.5)),p,smoothstep(.0,.84,reveal));
    }
    // A shallow curved return on the *inside* of the artwork. Bend the
    // existing field a little at grazing angles, with no second texture.
    vec2 corner=abs(p)-.452;
    float inset=.048-length(max(corner,vec2(0.)))-min(0.,max(corner.x,corner.y));
    float roll=(1.-smoothstep(.0,.046,inset))*(1.-.94*sin(reveal*3.14159));
    uv-=p*(.018*roll*exposure)*mix(origin.zw,vec2(1.),reveal);
    float beam;
    vec3 chamber=chamberLight(p,tilt,beam);

    if(warmth>0.){
      // Warm only the diffuser and its reflected pool. Keep the ink black,
      // and leave a restrained ivory highlight near the actual light source.
      float y=dot(chamber,vec3(.2126,.7152,.0722));
      vec3 linen=vec3(.985,.898,.768)*(.146+.814*y);
      linen+=vec3(.067,.041,.018)*beam;
      linen-=vec3(.013,.029,.036)*smoothstep(.23,.68,length(p));
      chamber=mix(chamber,linen,warmth);
    }
    vec4 sampleField=texture2D(field,uv);
    // Soft penumbra on the back of the chamber, closer to the ink at the floor.
    vec2 offset=vec2(.022+p.x*.065,-.064)*(1.+p.y*.87)+tilt*.007;
    offset.y*=size.x/size.y;
    float shadow=texture2D(field,uv-offset).a*.58+texture2D(field,uv-offset*.48).a*.49;
    chamber*=1.-min(shadow,.26)*vec3(1.,.90,.84);
    float density=sampleField.r*2.;
    float cover=exposure;
    float veil=.065*smoothstep(.017,.095,sampleField.g);
    chamber*=1.-veil;
    if(density>.04){
      vec2 texel=1./size;
      float dx=texture2D(field,uv+vec2(texel.x,0.)).r-texture2D(field,uv-vec2(texel.x,0.)).r;
      float dy=texture2D(field,uv+vec2(0.,texel.y)).r-texture2D(field,uv-vec2(0.,texel.y)).r;
      float aa=clamp(length(vec2(dx,dy))*.44,.027,.175);
      float silhouette=smoothstep(.235-aa,.274+aa,density);
      // Sample over a wider footprint for the highlights than for the
      // contour, preserving fine tips without sparkling along the edge.
      vec2 span=vec2(.014,.014*size.x/size.y);
      vec2 slope=vec2(
        texture2D(field,uv+vec2(span.x,0.)).g-texture2D(field,uv-vec2(span.x,0.)).g,
        texture2D(field,uv+vec2(0.,span.y)).g-texture2D(field,uv-vec2(0.,span.y)).g);
      vec2 gradient=slope*(1.-.74*smoothstep(.87,1.9,density));
      float surface=sqrt(clamp((density-.235)*1.7,.0,1.));
      vec3 normal=normalize(vec3(-gradient*5.25,.25+surface*.64));
      // The broad ceiling and the narrow strip inside it reflect in the
      // moving field normals. A second, dimmer reflection comes off the floor.
      vec2 reflected=normal.xy+vec2(.22*p.x,.14*p.y)+tilt*.055;
      float softbox=bell(length((reflected-vec2(-.18,.54))*vec2(1.86,3.8)));
      float strip=bell(length((reflected-vec2(-.20,.62))*vec2(2.84,10.)));
      float rim=bell(length((reflected-vec2(.38,-.74))*vec2(2.4,8.)));
      float film=(1.-smoothstep(.26,1.1,density))*(.46+.37*normal.y);
      float depth=sampleField.b/max(.01,sampleField.r);
      vec3 liquid=mix(vec3(.006,.011,.021),vec3(.035,.057,.075),smoothstep(.22,.86,depth));
      liquid+=vec3(.19,.24,.27)*softbox*(.72+.28*beam);
      liquid+=vec3(.68,.75,.80)*strip*(.68+.32*beam);
      liquid+=vec3(.084,.15,.18)*rim;
      liquid+=vec3(.10,.15,.17)*film;
      liquid*=mix(vec3(1.),vec3(1.09,.98,.85),warmth);
      // Outside the glass use the same material with a narrow edge light,
      // so black droplets still read against the dark player.
      liquid+=(1.-exposure)*vec3(.46,.61,.72)*(.32*film+.29*softbox+.30*rim+.075);
      cover=max(cover,silhouette);
      chamber=mix(chamber,liquid,silhouette/max(.001,cover));
    }
    float reflection=bell((p.y-.463+.22*(p.x+.05)*(p.x+.05)-tilt.y*.018)/.029);
    float reflectionMask=bell((p.x+.053)/.18);
    chamber+=vec3(.075,.111,.135)*reflection*reflectionMask*exposure;
    if(inset<.065){
      // The softbox glances off the top left and the reflected floor.
      // Leave the opposite walls in shade; avoid a uniform frame.
      float glint=bell((p.x+.24+tilt.x*.13)/.24)*smoothstep(.32,.49,p.y)
                 +bell((p.y-.24+tilt.y*.09)/.30)*(1.-smoothstep(-.49,-.35,p.x));
      float bounce=bell((p.x-.12-tilt.x*.14)/.32)*(1.-smoothstep(-.50,-.35,p.y));
      chamber*=1.-roll*(.092+.048*p.x+.030*p.y);
      chamber+=(1.-.94*sin(reveal*3.14159))*vec3(.115,.131,.145)*bell((inset-.010)/.006)*(glint+.61*bounce);
      chamber+=(1.-.94*sin(reveal*3.14159))*vec3(.036,.043,.046)*bell((inset-.024)/.014)*(glint+bounce);
    }
    gl_FragColor=vec4(clamp(chamber,0.,1.)*cover,cover);
}
`;
