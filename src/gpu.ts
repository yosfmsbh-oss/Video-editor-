import type {Clip} from './model';
import type {LUT} from './lut';
/** Shared WebGL2 effects path. Falls back to Canvas 2D if unavailable. */
const vertex=`#version 300 es
in vec2 aPos;
out vec2 uv;
void main(){uv=(aPos+1.0)*0.5;gl_Position=vec4(aPos,0.,1.);}`;
const fragment=`#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 uv;
out vec4 outColor;
uniform sampler2D sourceTex;
uniform sampler3D lutTex;
uniform vec2 pixel;
uniform float crop,brightness,contrast,saturation,temperature,blur,noise,time,chromakey,tolerance,lutSize,lutStrength;
uniform vec3 keyColor,lutMin,lutMax;
vec4 readPixel(vec2 p){return texture(sourceTex,clamp(p,vec2(crop),vec2(1.-crop)));}
void main(){
 vec2 p=mix(vec2(crop),vec2(1.-crop),uv);vec2 d=pixel*blur;
 vec4 v=readPixel(p);
 if(blur>0.01){v=v*.28+(readPixel(p+vec2(d.x,0.))+readPixel(p-vec2(d.x,0.))+readPixel(p+vec2(0.,d.y))+readPixel(p-vec2(0.,d.y)))*.12+(readPixel(p+d)+readPixel(p-d)+readPixel(p+vec2(d.x,-d.y))+readPixel(p+vec2(-d.x,d.y)))*.06;}
 if(chromakey>0.5){float dist=length((v.rgb-keyColor)*255.);v.a*=clamp((dist-tolerance)/35.,0.,1.);}
 if(noise>0.){float r=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233))+time*53.1)*43758.5453);v.rgb=clamp(v.rgb+(r-.5)*noise/255.,0.,1.);}
 if(lutSize>1.){vec3 q=clamp((v.rgb-lutMin)/max(lutMax-lutMin,vec3(.0001)),0.,1.);vec3 c=texture(lutTex,(q*(lutSize-1.)+.5)/lutSize).rgb;v.rgb=mix(v.rgb,c,lutStrength);}
 vec3 c=v.rgb*brightness; c=(c-.5)*contrast+.5;
 float luma=dot(c,vec3(.2126,.7152,.0722));c=mix(vec3(luma),c,saturation);
 c+=vec3(.12,.025,-.12)*temperature;
 outColor=vec4(clamp(c,0.,1.),v.a);
}`;
function shader(gl:WebGL2RenderingContext,type:number,src:string){const s=gl.createShader(type)!;gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){const log=gl.getShaderInfoLog(s);gl.deleteShader(s);throw Error(log??'Shader compilation failed');}return s;}
export class GPUProcessor{
 readonly canvas=document.createElement('canvas');private gl:WebGL2RenderingContext;private program:WebGLProgram;private source:WebGLTexture;private lutTexture:WebGLTexture;private buf:WebGLBuffer;private currentLut?:LUT;
 constructor(){const gl=this.canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:false,preserveDrawingBuffer:true,antialias:false});if(!gl)throw Error('WebGL2 unavailable');this.gl=gl;
 const v=shader(gl,gl.VERTEX_SHADER,vertex),f=shader(gl,gl.FRAGMENT_SHADER,fragment);const prog=gl.createProgram()!;gl.attachShader(prog,v);gl.attachShader(prog,f);gl.linkProgram(prog);gl.deleteShader(v);gl.deleteShader(f);if(!gl.getProgramParameter(prog,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(prog)??'GPU pipeline link failed');this.program=prog;gl.useProgram(prog);
 this.buf=gl.createBuffer()!;gl.bindBuffer(gl.ARRAY_BUFFER,this.buf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);const loc=gl.getAttribLocation(prog,'aPos');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);
 this.source=gl.createTexture()!;gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.source);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.uniform1i(gl.getUniformLocation(prog,'sourceTex'),0);
 this.lutTexture=gl.createTexture()!;gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_3D,this.lutTexture);for(const d of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T,gl.TEXTURE_WRAP_R])gl.texParameteri(gl.TEXTURE_3D,d,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texImage3D(gl.TEXTURE_3D,0,gl.RGBA8,1,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));gl.uniform1i(gl.getUniformLocation(prog,'lutTex'),1);
 gl.disable(gl.BLEND);}
 process(img:TexImageSource,w:number,h:number,c:Clip,t:number,crop:number){const gl=this.gl;if(gl.isContextLost())throw Error('WebGL context lost');
 w=Math.max(2,Math.round(w));h=Math.max(2,Math.round(h));if(w>gl.getParameter(gl.MAX_TEXTURE_SIZE)||h>gl.getParameter(gl.MAX_TEXTURE_SIZE))throw Error('GPU texture limit reached');
 if(this.canvas.width!==w||this.canvas.height!==h){this.canvas.width=w;this.canvas.height=h;}gl.viewport(0,0,w,h);gl.useProgram(this.program);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.source);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
 const u=(name:string,value:number)=>gl.uniform1f(gl.getUniformLocation(this.program,name),value);const vec=(name:string,v:number[])=>gl.uniform3fv(gl.getUniformLocation(this.program,name),v);
 gl.uniform2f(gl.getUniformLocation(this.program,'pixel'),(1-2*crop)/w,(1-2*crop)/h);
 u('crop',crop);u('brightness',c.brightness/100);u('contrast',c.contrast/100);u('saturation',c.saturation/100);u('temperature',c.temperature/100);u('blur',c.blur*h/1080);u('noise',c.noise);u('time',t);u('chromakey',c.chroma?1:0);u('tolerance',c.chromaTolerance);
 const color=parseInt(c.chromaColor.slice(1),16);vec('keyColor',[(color>>16&255)/255,(color>>8&255)/255,(color&255)/255]);
 if(c.lut){if(c.lut!==this.currentLut){const lut=c.lut,n=lut.size,data=new Uint8Array(n**3*4);for(let i=0;i<n**3;i++){for(let k=0;k<3;k++)data[i*4+k]=Math.round(Math.max(0,Math.min(1,lut.values[i*3+k]))*255);data[i*4+3]=255;}gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_3D,this.lutTexture);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.texImage3D(gl.TEXTURE_3D,0,gl.RGBA8,n,n,n,0,gl.RGBA,gl.UNSIGNED_BYTE,data);this.currentLut=lut;}u('lutSize',c.lut.size);u('lutStrength',c.lutStrength??1);vec('lutMin',c.lut.min);vec('lutMax',c.lut.max);}else u('lutSize',0);
 gl.drawArrays(gl.TRIANGLE_STRIP,0,4);if(gl.getError()!==gl.NO_ERROR)throw Error('GPU render failed');return this.canvas;
 }
 dispose(){const gl=this.gl;gl.deleteBuffer(this.buf);gl.deleteTexture(this.source);gl.deleteTexture(this.lutTexture);gl.deleteProgram(this.program);gl.getExtension('WEBGL_lose_context')?.loseContext();}
}
export const effectsNeedGPU=(c:Clip)=>c.brightness!==100||c.contrast!==100||c.saturation!==100||c.temperature!==0||c.blur!==0||c.noise!==0||c.chroma||!!c.lut;
