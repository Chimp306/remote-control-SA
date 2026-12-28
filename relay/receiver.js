import { advancePhase } from "./cadence.js?v=tempo-1";
// The model illustrates the requested motor setting. No device or sensor input
// is used for position. Model space is centred on the vertical travel axis.
const vertex = `
attribute vec3 pos, normal;
attribute float part;
uniform vec4 view; // sine, cosine of azimuth and elevation
uniform vec2 lens;
uniform float offset;
varying vec3 N, V, local;
varying float surface;

vec3 turn(vec3 v) {
  vec3 a=vec3(v.x*view.y+v.z*view.x,v.y,v.z*view.y-v.x*view.x);
  return vec3(a.x,a.y*view.w-a.z*view.z,a.z*view.w+a.y*view.z);
}
void main() {
  local=pos;
  surface=part;
  N=turn(normal);
  vec3 p=turn(pos+vec3(0.,part>=1. && part<7. ? offset : 0.,0.));
  V=vec3(0.,0.,58.)-p;
  gl_Position=vec4(p.xy*lens,-p.z*.11,1.-p.z/58.);
}`;

const fragment = `
precision highp float;
uniform float offset, pixel;
uniform vec4 view;
varying vec3 N, V, local;
varying float surface;

float band(float x, float a, float width) {
  float f=(x-a)/width;
  return exp(-f*f);
}
float strip(float x, float a, float w, float edge) {
  return 1.-smoothstep(w,w+edge,abs(x-a));
}

void main(){
  if(surface>6.5){
    float r=length(local.xz);
    float light=.15*band(r,.73,.46)+.24*band(r,0.,.38);
    gl_FragColor=vec4(mix(vec3(.02,.04,.045),vec3(.51,.87,.68),smoothstep(.25,1.,r)),light);
    return;
  }
  vec3 n=normalize(N), eye=normalize(V);
  float y=local.y;
  float fresnel=1.-clamp(dot(n,eye),0.,1.);
  float a=n.x;
  vec3 c;

  if (surface<.5) {
    // Polished lilac acrylic. Internal reflections are separate from the
    // white reflected studio strips on the outer curved surface.
    float vertical=1.-smoothstep(.03,.75,abs(n.y));
    float inner=.57*strip(a,.57,.131,.056)+.14*band(a,.37,.27)
              +.40*band(a,-.76,.093)+.19*strip(a,-.445,.025,.03)
              +.15*band(a,-.64,.026);
    float rim=pow(fresnel,2.);
    c=vec3(.13,.117,.17)+vec3(.24,.17,.29)*abs(a)*.6;
    c+=vec3(.53,.46,.67)*inner*vertical;
    c+=vec3(.29,.24,.36)*band(abs(a),.948,.048);
    c+=vec3(.48,.41,.64)*rim;
    c+=vec3(.26,.28,.32)*(band(a,.68,.019)+band(a,-.81,.026))*vertical;
    float crown=length(vec2((n.x+.10)*2.27,(n.y-.50)*6.6));
    c+=vec3(.52,.51,.59)*(1.-smoothstep(.77,1.10,crown));
    c+=vec3(.22,.14,.31)*abs(n.y);
    c+=.25*band(y,3.39+.075*abs(a),.027)*band(abs(a),.69,.24);
    // Refraction of the bottom and back surfaces through the clear wall.
    float backY=y-.82*sqrt(max(0.,1.-a*a))*(view.z+.045);
    c+=vec3(.17,.13,.23)*band(backY,3.32,.026);
    c+=vec3(.14,.11,.19)*band(backY,-3.52,.016);
    c+=vec3(.18,.13,.18)*band(y,-3.49,.09)+vec3(.34,.28,.46)*band(y,-3.54,.024);
    c+=vec3(.24,.18,.24)*band(y,-3.537,.027)*band(a,0.,.38);
    c+=vec3(.20,.17,.23)*band(y,-3.571,.013);
    float clearance=abs(y-offset)-1.61;
    c*=.54+.46*smoothstep(-.09,.41,clearance);
    c+=vec3(.12,.10,.17)*band(clearance,.016,.025);
    c+=vec3(.14,.12,.18)*band(backY-offset,1.58,.020);
  } else if(surface<1.5) {
    // Satin metal with two broad softboxes, grazing highlights and subtle
    // circumferential brush marks.
    float box=.66*band(a,.30,.255)+.35*band(a,-.72,.143)+.12*band(a,.81,.10);
    c=vec3(.115,.13,.135)+vec3(.95,.99,1.)*box;
    c+=vec3(.13,.074,.056)*band(a,-.72,.144);
    c+=.16*band(a,-.90,.038)+.32*band(a,.975,.026);
    c+=vec3(.04,.04,.05)*abs(n.y);
    c*=.59+.41*smoothstep(-.72,.27,n.y);
    c+=.009*sin(y*344.);
    c+=.19*pow(fresnel,3.);
  } else if(surface<2.5) {
    // Vertical fluting. Suppress unresolved ribs on narrow screens and
    // silhouettes, where they would shimmer in motion.
    float ridge=sin(117.*atan(local.x,local.z));
    float resolved=smoothstep(18.,48.,abs(n.z)/pixel);
    float spec=.13+.80*band(a,.46,.32)+.47*band(a,-.77,.14);
    c=vec3(.026,.034,.041)+vec3(.46,.47,.47)*spec*(.56+.54*ridge*resolved);
    c+=.08*pow(fresnel,3.)+vec3(.073,.042,.023)*band(a,-.74,.17);
  } else if(surface<3.5) {
    // Smoked window and fixed status light.
    float spec=.15*strip(a,-.62,.115,.038)+.13*band(a,.37,.27)
              +.095*strip(a,.39,.14,.04)+.25*band(abs(a),.927,.032)
              +.24*band(a,-.74,.014)+.074*band(a,.6,.026);
    c=vec3(.021,.045,.043)+vec3(.93,.99,.97)*spec;
    c+=vec3(.23,.27,.26)*pow(fresnel,3.);
    float led=length(vec2(max(abs(local.x)-.238,0.),y-.01));
    if(local.z>0.) {
      c+=vec3(.065,.205,.145)*band(led,0.,.134);
      c=mix(c,vec3(.61,1.,.765),1.-smoothstep(.04,.04+pixel*1.25,led));
    }
    c+=vec3(.02,.13,.09)*band(y,.60,.075);
    c+=.10*band(y,-.585,.018)+.08*band(y,.56,.015);
  } else if(surface<4.5){
    c=vec3(.032,.038,.042)+.08*band(a,.1,.6);
  } else if(surface<5.5){
    c=vec3(.47,.99,.73)*(.8+.2*abs(n.z));
  } else {
    // Upper and lower lips of the machined bevel.
    c=vec3(.45,.5,.51)+.38*band(a,.21,.31)+.16*band(a,-.75,.28);
  }
  gl_FragColor=vec4(c,1.);
}`;

// Lathe a cross-section into a single indexed mesh. Each band specifies
// [material, radius, height, optional normal angles for smooth curves], in order from the previous point.
function lathe(){
  const points=[], indices=[], sides=96;
  function profile(radius, height, bands) {
    for(const [material,r,y,startAngle,endAngle] of bands){
      const a0=startAngle??Math.atan2(radius-r,y-height), a1=endAngle??a0;
      const nr=Math.cos(a0), ny=Math.sin(a0), er=Math.cos(a1), ey=Math.sin(a1);
      const start=points.length/7;
      for(let i=0;i<=sides;i++){
        const a=2*Math.PI*i/sides, x=Math.sin(a), z=Math.cos(a);
        points.push(x*radius,height,z*radius,nr*x,ny,nr*z,material,
          x*r,y,z*r,er*x,ey,er*z,material);
        if(i<sides){
          const k=start+2*i;
          indices.push(k,k+2,k+1,k+2,k+3,k+1);
        }
      }
      radius=r;
      height=y;
    }
  }
  profile(0,-3.687,[[7,1.67,-3.687]]);
  const cap=[];
  for(let i=1;i<=14;i++){
    const angle=i*Math.PI/28;
    cap.push([0,.064+.346*Math.cos(angle),3.308+.358*Math.sin(angle),angle-Math.PI/28,angle]);
  }
  profile(0,-3.66,[[0,.31,-3.66],[0,.369,-3.64,-1.571,-1.01],[0,.401,-3.60,-1.01,-.5],
    [0,.41,-3.55,-.5,0],[0,.41,3.308],...cap,[0,0,3.666]]);
  profile(.439,-1.38,[
    [4,.68,-1.38],[4,.726,-1.61],[6,.742,-1.62],
    [1,.856,-1.62],[6,.876,-1.603],[1,.978,-1.45,-.74,-.29],
    [1,.99,-1.41],[4,.99,-1.38],[2,1.,-1.365],[2,1.,-.82],
    [4,.985,-.792],[6,.983,-.775],[1,.983,-.626],[6,.98,-.615],
    [4,.976,-.594],[3,.976,.572],[4,.977,.584],[5,.98,.613],
    [1,.985,.664],[6,.983,.676],[4,.984,.698],
    [2,1.,.714],[2,1.,1.352],[4,.99,1.375],[6,.994,1.392],
    [1,.994,1.442,0,.26],[1,.897,1.595,.26,.75],[6,.883,1.611],[4,.754,1.611],
    [6,.738,1.595],[4,.695,1.46],[4,.439,1.38],[4,.405,1.415]
  ]);
  return {vertices:new Float32Array(points),indices:new Uint16Array(indices)};
}

export function initReceiver(canvas,onFailure){
  if (!canvas) return null;
  let gl;
  try{
    gl=canvas.getContext('webgl',{alpha:true,antialias:true,depth:true,
      powerPreference:'low-power',premultipliedAlpha:true});
  }catch{ return null; }
  if (!gl) return null;
  let frame=0, observer, motionChange, closed=false;
  const program=gl.createProgram(), vertices=gl.createBuffer(), elements=gl.createBuffer();
  const still=matchMedia('(prefers-reduced-motion: reduce)');
  function dispose(){
    if (closed) return;
    closed=true;
    cancelAnimationFrame(frame);
    observer?.disconnect();
    still.removeEventListener?.('change',motionChange);
    document.removeEventListener('visibilitychange',motionChange);
    canvas.removeEventListener('webglcontextlost',failed);
    gl.deleteBuffer(vertices);
    gl.deleteBuffer(elements);
    gl.deleteProgram(program);
  }
  function failed(){
    dispose();
    onFailure?.();
  }
  function compile(stage,source){
    const shader=gl.createShader(stage);
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  try{
    compile(gl.VERTEX_SHADER,vertex);
    compile(gl.FRAGMENT_SHADER,fragment);
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const mesh=lathe();
    gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
    gl.bufferData(gl.ARRAY_BUFFER,mesh.vertices,gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,elements);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.indices,gl.STATIC_DRAW);
    for (const [key,count,first] of [['pos',3,0],['normal',3,3],['part',1,6]]) {
      const attrib=gl.getAttribLocation(program,key);
      gl.enableVertexAttribArray(attrib);
      gl.vertexAttribPointer(attrib,count,gl.FLOAT,false,28,first*4);
    }
    const uniform=name=>gl.getUniformLocation(program,name);
    const view=uniform('view'), lens=uniform('lens'), pixel=uniform('pixel'), offset=uniform('offset');
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    const count=mesh.indices.length;
    const views=[['Front',0,9],['Left',-32,22],['Right',32,5]];
    let perspective=0, phase=0, spm=0, previous=0;
    function resize(){
      if(closed) return;
      const w=canvas.clientWidth, h=canvas.clientHeight;
      if (!w || !h) return;
      const density=Math.min(devicePixelRatio||1,2.5,420/w,1024/h);
      canvas.width=Math.round(w*density);
      canvas.height=Math.round(h*density);
      gl.viewport(0,0,canvas.width,canvas.height);
      // Slightly broader at phone sizes without cropping either travel end.
      const scale=Math.min(w/2.24,h/7.68);
      gl.uniform2f(lens,2*scale/w,2*scale/h);
      gl.uniform1f(pixel,1/(scale*density));
      draw();
    }
    function draw(){
      if(closed) return;
      const [,yaw,pitch]=views[perspective], a=yaw*Math.PI/180, b=pitch*Math.PI/180;
      gl.uniform4f(view,Math.sin(a),Math.cos(a),Math.sin(b),Math.cos(b));
      gl.uniform1f(offset,1.87*Math.sin(phase));
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_SHORT,0);
    }
    function animate(now){
      frame=0;
      if(!spm || still.matches || document.hidden || closed) return;
      if(previous) phase=advancePhase(phase,spm,now-previous);
      previous=now;
      draw();
      frame=requestAnimationFrame(animate);
    }
    function schedule(){
      if(frame) cancelAnimationFrame(frame);
      frame=previous=0;
      if(spm && !still.matches && !document.hidden && !closed)
        frame=requestAnimationFrame(animate);
    }
    motionChange=()=>{
      schedule();
      if(!document.hidden) draw();
    }
    observer=new ResizeObserver(resize);
    observer.observe(canvas);
    still.addEventListener('change',motionChange);
    document.addEventListener('visibilitychange',motionChange);
    canvas.addEventListener('webglcontextlost',failed);
    resize();
    return {
      setCadence(value){
        const last=spm;
        spm=Number.isFinite(value)?Math.min(300,Math.max(0,value)):0;
        if((spm>0)!==(last>0)) schedule();
      },
      cycleView(){
        perspective=(perspective+1)%views.length;
        draw();
        return views[perspective][0];
      },
      dispose
    };
  }catch{
    dispose();
    return null;
  }
}
