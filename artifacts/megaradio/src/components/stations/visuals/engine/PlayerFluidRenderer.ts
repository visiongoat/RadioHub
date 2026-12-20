import { dropFragment, dropVertex, playerFluidShader } from './PlayerFluidShader';
import { playerFluidForms } from './PlayerFluidForms';

export const playerFluidRenderer = `
${playerFluidForms}

function createFluidRenderer(gl,capacity){
  function shader(type,source){
    const compiled=gl.createShader(type);
    gl.shaderSource(compiled,source);
    gl.compileShader(compiled);
    if(!gl.getShaderParameter(compiled,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(compiled));
    return compiled;
  }

  function program(vertex,fragment){
    const result=gl.createProgram();
    gl.attachShader(result,shader(gl.VERTEX_SHADER,vertex));
    gl.attachShader(result,shader(gl.FRAGMENT_SHADER,fragment));
    gl.bindAttribLocation(result,0,'point');
    gl.linkProgram(result);
    if(!gl.getProgramParameter(result,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(result));
    return result;
  }

  const fieldProgram=program(${JSON.stringify(dropVertex)},${JSON.stringify(dropFragment)});
  const material=gl.getAttribLocation(fieldProgram,'material');
  const lightProgram=program('attribute vec2 point; void main(){gl_Position=vec4(point,0.,1.);}',${JSON.stringify(playerFluidShader)});
  const sourceRect=gl.getUniformLocation(lightProgram,'origin');
  const warmth=gl.getUniformLocation(lightProgram,'warmth');
  const reveal=gl.getUniformLocation(lightProgram,'reveal');
  const size=gl.getUniformLocation(lightProgram,'size');
  const tilt=gl.getUniformLocation(lightProgram,'tilt');
  const screen=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,screen);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);

  const buffer=gl.createBuffer();
  const stride=7;
  const slots=capacity+inkStrokeCapacity+96;
  const vertices=new Float32Array(slots*4*stride);
  const indices=new Uint16Array(slots*6);
  for(let i=0;i<slots;i++){
    const first=i*4;
    indices.set([first,first+1,first+2,first+2,first+1,first+3],i*6);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
  const texture=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  const field=gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER,field);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
  gl.clearColor(0,0,0,0);
  gl.blendFunc(gl.ONE,gl.ONE);
  let fieldWidth=0,fieldHeight=0,aspect=1;

  let cursor=0,scaleX=1,scaleY=1,shiftX=0,shift=0;
  function deposit(x,y,ux,uy,length,width,taper,depth,shadow){
    x=x*scaleX+shiftX; y=y*scaleY+shift;
    length*=scaleX; width*=scaleX;
    for(let corner=0;corner<4;corner++){
      const s=(corner&1)?1.8:-1.8;
      const t=(corner&2)?1.8:-1.8;
      vertices[cursor++]=x+ux*length*s-uy*width*t;
      vertices[cursor++]=y+(uy*length*s+ux*width*t)*aspect;
      vertices[cursor++]=s;
      vertices[cursor++]=t;
      vertices[cursor++]=taper;
      vertices[cursor++]=.24+depth*.17;
      vertices[cursor++]=shadow;
    }
  }
  // Stretch along velocity in flight and along the wall at impact. Narrowing
  // the other axis keeps each drop's projected area approximately constant.
  function writeDrops({positions,stretch,active,form},gx,gy,stage){
    cursor=0;
    for(let i=0;i<active*4;i+=4){
      const depth=positions[i+3];
      const radius=positions[i+2]*(1+depth*.10);
      if(radius<.0017)continue;
      const x=positions[i]+gx*depth*.014;
      const y=positions[i+1]+gy*depth*.014;
      const speed=Math.hypot(stretch[i],stretch[i+1]);
      const ux=speed>0?stretch[i]/speed:1;
      const uy=speed>0?stretch[i+1]/speed:0;
      const scale=stretch[i+2];
      const length=radius*1.64*scale;
      const width=radius*1.64/Math.pow(scale,.78);
      const shadow=.046*ease(.008,.066,radius);
      deposit(x,y,ux,uy,length,width,stretch[i+3],depth,shadow);
    }
    form.portrait=Math.max(0,1-aspect*scaleX/scaleY);
    if(form.amount>.06)drawInkForm(form,deposit);
    if(form.flow>.16)drawInkTails(form,positions,deposit);
    scaleX=scaleY=1; shiftX=shift=0;
    if(stage?.jets.length)for(const j of stage.jets){
      const speed=Math.hypot(j.vx,j.vy)||.001;
      const r=j.radius*ease(0,.35,j.life)*(1-stage.reveal);
      if(r<.001)continue;
      const stretch=1+Math.min(1.05,speed*.23);
      deposit(j.x,j.y,j.vx/speed,j.vy/speed,r*stretch,r/Math.sqrt(stretch),.16,j.depth,.036);
    }
    return cursor/(4*stride);
  }

  const unitRect=[.5,.5,1,1];
  return function render(frame,width,height,gx,gy,stage){
    const rect=stage?.origin||unitRect, t=stage?.reveal??1;
    aspect=width/height;
    scaleX=rect[2]+(1-rect[2])*t;
    scaleY=rect[3]+(1-rect[3])*t;
    shiftX=(rect[0]-.5)*(1-t);
    shift=(rect[1]-.5)*(1-t);
    gl.bindFramebuffer(gl.FRAMEBUFFER,field);
    if(fieldWidth!==width||fieldHeight!==height){
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Ink field unavailable');
      fieldWidth=width;fieldHeight=height;
    }
    gl.viewport(0,0,width,height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.useProgram(fieldProgram);
    const count=writeDrops(frame,gx,gy,stage);
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    gl.bufferData(gl.ARRAY_BUFFER,vertices.subarray(0,cursor),gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(0,4,gl.FLOAT,false,stride*4,0);
    gl.enableVertexAttribArray(material);
    gl.vertexAttribPointer(material,3,gl.FLOAT,false,stride*4,16);
    gl.drawElements(gl.TRIANGLES,count*6,gl.UNSIGNED_SHORT,0);
    gl.disableVertexAttribArray(material);
    gl.disable(gl.BLEND);

    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.useProgram(lightProgram);
    gl.viewport(0,0,width,height);
    gl.bindBuffer(gl.ARRAY_BUFFER,screen);
    gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
    gl.uniform4fv(sourceRect,rect);
    gl.uniform1f(reveal,t);
    gl.uniform1f(warmth,(stage?.warm||0)*t);
    gl.uniform2f(size,width,height);
    gl.uniform2f(tilt,gx,gy);
    gl.drawArrays(gl.TRIANGLES,0,3);
  };
}
`;
