// Browsers allow only a few WebGL contexts per page, so all cards share one hidden canvas
// and copy their picture from it.

export type ShaderName = 'orb' | 'sky'
export type Vec4 = [number, number, number, number]
export interface ShaderInput {
  a: Vec4
  b: Vec4
  low: [number, number, number]
  high: [number, number, number]
}

const COMMON = `
precision highp float;
uniform vec2 u_res; uniform float u_time; uniform vec4 u_a; uniform vec4 u_b; uniform vec3 u_low; uniform vec3 u_high;
float hash(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float hash2(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float noise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float v=0., w=.5; for(int i=0;i<4;i++){ v+=w*noise(p); p=p*2.03+vec3(1.7,9.2,3.1); w*=.5; } return v; }
`

// a.x: energy 0–1, a.y: accumulated rotation.
const ORB = `${COMMON}
void main(){
  vec2 p=(gl_FragCoord.xy*2.-u_res)/min(u_res.x,u_res.y);
  float r=length(p), e=u_a.x, t=u_a.y, R=.76;
  vec3 n=vec3(p,sqrt(max(0.,R*R-r*r)))/R;
  float c=cos(t*.5), s=sin(t*.5);
  vec3 q=vec3(c*n.x+s*n.z,n.y,c*n.z-s*n.x)*1.7;
  float warp=fbm(q+vec3(0.,t*.35,t*.2));
  float f=fbm(q*1.5+warp*2.4-vec3(t*.25,0.,0.));
  float veins=pow(1.-abs(f*2.-1.),9.), fine=pow(1.-abs(fbm(q*3.2+warp*3.+t*.3)*2.-1.),12.);
  float rim=pow(1.-n.z,2.6), core=pow(max(n.z,0.),2.);
  vec3 col=u_low*(.25+.75*f)+u_low*core*.35;
  col+=u_high*veins*(.45+1.1*e)+u_high*fine*(.2+.8*e)+u_high*rim*(.55+.6*e);
  col+=vec3(1.)*(veins*fine*(.3+e)+pow(max(dot(n,normalize(vec3(-.45,.6,.7))),0.),40.)*.35);
  float inside=1.-smoothstep(R-.02,R,r);
  float glow=exp(-max(r-R,0.)*9.)*(.28+.5*e)*(1.-smoothstep(.86,1.,r));
  vec3 outp=mix(u_high*glow,min(col,1.),inside);
  gl_FragColor=vec4(outp,max(inside,glow));
}`

// a: sun elevation in degrees, cloud cover, gloom, fog. b: wind, lightning, moon phase, sun position across.
const SKY = `${COMMON}
void main(){
  vec2 uv=gl_FragCoord.xy/u_res; float aspect=u_res.x/u_res.y; vec2 p=vec2(uv.x*aspect,uv.y);
  float elev=u_a.x, cloud=u_a.y, gloom=u_a.z, fog=u_a.w;
  float day=smoothstep(-7.,9.,elev), dusk=exp(-pow((elev-1.)/7.,2.));
  vec3 top=mix(vec3(.012,.022,.065),vec3(.09,.30,.66),day), low=mix(vec3(.045,.075,.17),vec3(.48,.70,.90),day);
  low=mix(low,vec3(.98,.47,.24),dusk*.8); top=mix(top,vec3(.22,.16,.42),dusk*.55);
  vec3 grey=mix(vec3(.05,.065,.10),vec3(.42,.48,.56),day);
  float cover=smoothstep(.55,1.,cloud);
  top=mix(top,grey*.75,cover*.85); low=mix(low,grey*1.12,cover*.85);
  vec3 col=mix(low,top,pow(clamp(uv.y,0.,1.),.75));
  float clear=1.-cover;
  // Stars
  vec2 g=p*70.; vec2 id=floor(g); float h=hash2(id);
  vec2 off=vec2(hash2(id+7.3),hash2(id+3.1))*.6+.2;
  float star=step(.93,h)*(1.-smoothstep(.0,.16+.12*hash2(id+1.),length(fract(g)-off)));
  float dark=1.-smoothstep(-11.,-3.,elev);
  col+=star*dark*clear*(.55+.45*sin(u_time*(1.+h*3.)+h*50.))*smoothstep(.1,.5,uv.y);
  // Sun
  vec2 sun=vec2(mix(.12,.88,u_b.w)*aspect,clamp(.56+elev/110.,.3,.88));
  float d=length(p-sun), up=smoothstep(-5.,1.,elev);
  vec3 sunCol=mix(vec3(1.,.55,.25),vec3(1.,.95,.80),smoothstep(0.,22.,elev));
  col+=sunCol*(exp(-d*3.2)*.55+exp(-d*13.)*.6)*up*(1.-cover*.88);
  col+=vec3(.55,.48,.38)*(1.-smoothstep(.036,.058,d))*up*clear;
  // Moon with the real phase
  vec2 moon=vec2(.80*aspect,.74); vec2 m=(p-moon)/.066; float mr=length(m);
  float night=dark*clear;
  float mz=sqrt(max(0.,1.-mr*mr)), ph=u_b.z*6.28318;
  float lit=smoothstep(-.06,.10,dot(vec3(m,mz),vec3(sin(ph),0.,-cos(ph))));
  float disc=1.-smoothstep(.93,1.,mr);
  col=mix(col,vec3(.93,.94,.88)*(.78+.22*noise(vec3(m*3.2,4.))),disc*night*lit);
  col+=vec3(.55,.65,.9)*exp(-length(p-moon)*6.)*night*.22*(.5-.5*cos(ph));
  // Clouds in two layers
  float drift=u_time*(.008+u_b.x*.045);
  for(int i=0;i<2;i++){
    float k=float(i); vec3 q=vec3(p.x*(1.5+k*.9)+drift*(1.+k*.6),p.y*(2.7+k*1.4),u_time*.012+k*7.);
    float n=fbm(q+fbm(q*1.4)*.55), dens=smoothstep(1.02-cloud*.72,1.22-cloud*.50,n+.18*uv.y+.10);
    float light=clamp(.5+(n-fbm(q+vec3((sun-p)*.22,0.)))*2.4,0.,1.);
    vec3 shade=mix(vec3(.07,.09,.14),vec3(.55,.61,.70),day), bright=mix(vec3(.17,.20,.29),vec3(1.),day);
    bright=mix(bright,vec3(1.,.66,.45),dusk*.55*(1.-cover*.6));
    col=mix(col,mix(shade,bright,light)*(1.-gloom*.52),dens*(.52+.36*cloud));
  }
  // Lightning
  float slot=floor(u_time*.45), when=fract(u_time*.45), strike=step(.45,hash2(vec2(slot,3.)))*u_b.y;
  float flash=strike*(exp(-when*26.)+.7*exp(-abs(when-.16)*40.));
  float bx=(.25+.5*hash2(vec2(slot,9.)))*aspect+(noise(vec3(p.y*7.,slot,0.))-.5)*.32+(noise(vec3(p.y*26.,slot,5.))-.5)*.07;
  col+=vec3(.55,.60,.85)*flash*.45+vec3(.9,.92,1.)*flash*exp(-abs(p.x-bx)*110.)*smoothstep(.18,.3,uv.y);
  col=mix(col,mix(vec3(.13,.16,.21),vec3(.66,.70,.75),day),fog*(.45+.45*fbm(vec3(p.x*1.4+drift*2.,p.y*3.4,u_time*.03))));
  col+=(hash2(gl_FragCoord.xy)-.5)*.016;
  gl_FragColor=vec4(clamp(col,0.,1.),1.);
}`

const SOURCES: Record<ShaderName, string> = { orb: ORB, sky: SKY }
const UNIFORMS = ['u_res', 'u_time', 'u_a', 'u_b', 'u_low', 'u_high'] as const

interface Engine {
  canvas: HTMLCanvasElement
  gl: WebGLRenderingContext
  programs: Map<ShaderName, { program: WebGLProgram; at: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null> }>
}
let engine: Engine | null = null
let failures = 0

function start(): Engine | null {
  if (engine || failures > 2) return engine
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' })
  if (!gl) { failures = 3; return null }
  canvas.addEventListener('webglcontextlost', () => { engine = null; failures++ }, { once: true })
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  return engine = { canvas, gl, programs: new Map() }
}

function compile({ gl, programs }: Engine, name: ShaderName) {
  const known = programs.get(name)
  if (known) return known
  const program = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, 'attribute vec2 p; void main(){ gl_Position=vec4(p,0.,1.); }'],
    [gl.FRAGMENT_SHADER, SOURCES[name]],
  ] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.bindAttribLocation(program, 0, 'p')
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    failures = 3
    engine = null
    return null
  }
  const at = Object.fromEntries(UNIFORMS.map(key => [key, gl.getUniformLocation(program, key)])) as
    Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>
  const entry = { program, at }
  programs.set(name, entry)
  return entry
}

/** Draws one picture into the canvas. Returns false when WebGL is not available. */
export function drawShader(name: ShaderName, target: CanvasRenderingContext2D, seconds: number, input: ShaderInput): boolean {
  const current = start()
  const entry = current && compile(current, name)
  if (!current || !entry) return false
  const { gl, canvas } = current
  const { width, height } = target.canvas
  if (canvas.width < width) canvas.width = width
  if (canvas.height < height) canvas.height = height
  gl.viewport(0, 0, width, height)
  gl.useProgram(entry.program)
  gl.uniform2f(entry.at.u_res, width, height)
  gl.uniform1f(entry.at.u_time, seconds % 3600)
  gl.uniform4fv(entry.at.u_a, input.a)
  gl.uniform4fv(entry.at.u_b, input.b)
  gl.uniform3fv(entry.at.u_low, input.low)
  gl.uniform3fv(entry.at.u_high, input.high)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  target.clearRect(0, 0, width, height)
  target.drawImage(canvas, 0, canvas.height - height, width, height, 0, 0, width, height)
  return true
}
