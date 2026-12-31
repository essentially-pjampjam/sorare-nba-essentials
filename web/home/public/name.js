'use strict';
/*
 * pjampjam: the name is a set of soft tubes on a wall, lit by one lamp that follows the pointer.
 *
 * Every letter is made of straight strokes and circular arcs only. One unit is the radius of the
 * p and a rings. The same numbers draw the SVG in index.html, which is the version without WebGL.
 *
 * Two passes. FIELD runs once per resize and stores, for each point of the wall, the direction to
 * the nearest stroke and its exact distance, squared. SCENE runs only while something moves: because all strokes lie
 * at one height, a pixel meets its tube with one ray and circle intersection instead of a long march.
 */
(() => {
  const G = {
    r: 0.41,      // stroke radius
    m: 0.74,      // radius of the m arches
    drop: 1.12,   // descender below the ring
    hook: 0.66,   // radius of the j hook
    dot: 2.13,    // height of the j dot
    dotr: 0.06,   // the dot is this much wider than the stroke
    round: 1.08,  // gap from a ring to a stem, between centre lines
    stem: 1.26,   // gap from a stem to a stem
    line: 5.7    // line distance when stacked
  };
  G.word = 4 + 2 * G.round + G.stem + 4 * G.m;
  G.top = G.dot + G.dotr + G.r;
  G.bottom = 1 + G.drop + G.r;

  const CAM_DEPTH = 46;  // distance of the eye, in units
  const LIFT = 0.7;      // how far the bubbles float off the wall
  const MAX = 5;

  const root = document.documentElement;
  const canvas = document.querySelector('canvas');
  const links = [...document.querySelectorAll('.projects a')].slice(0, MAX);
  const query = new URLSearchParams(location.search);
  const fixed = query.has('x') || query.has('y');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const noHover = matchMedia('(hover: none), (pointer: coarse)');

  const f = (n) => n.toFixed(5);
  const VERT = `#version 300 es
in vec2 a; void main(){ gl_Position = vec4(a, 0., 1.); }`;

  const FIELD = `#version 300 es
precision highp float;
uniform vec4 uMap;   // xy: lowest corner, zw: size, in units
uniform vec4 uWords; // xy: first pjam, zw: second pjam
uniform vec2 uSize;
out vec4 o;
const float M=${f(G.m)}, D=${f(1 + G.drop)}, K=${f(G.hook)};
// Each stroke returns the vector away from its centre line and the squared distance to it.
// Squared, because that stays smooth across the centre line, and so does the light on top of it.
vec3 away(vec2 v){ return vec3(v, dot(v,v)); }
vec3 near(vec3 a, vec3 b){ return a.z<b.z?a:b; }
vec3 stem(vec2 p, float lo, float hi){ return away(vec2(p.x, p.y-clamp(p.y,lo,hi))); }
vec3 ring(vec2 p, float r){ float l=max(length(p),1e-5); return away(p*(1.-r/l)); }
vec3 arch(vec2 p, float r, float leg){ // half circle with two legs
  if(p.y>0.) return ring(p,r);
  return stem(vec2(p.x-(p.x<0.?-r:r),p.y),-leg,0.);
}
// Melt two strokes into each other, only inside the wedge between them: where they run as one
// line their nearest points coincide, k is zero and the stroke keeps its exact width; where
// they are far apart k fades out, so the counters stay round.
vec3 weld(vec3 a, vec3 b){
  vec2 s=a.xy-b.xy; float w=dot(s,s), k=w/(1.+w*w*14.)+1e-7;
  float h=max(k-abs(a.z-b.z),0.)/k;
  vec3 lo=near(a,b), hi=a.z<b.z?b:a;
  return vec3(mix(lo.xy,hi.xy,h*.5), lo.z-h*h*k*.25);
}
vec3 pjam(vec2 p){
  vec3 d = weld(stem(p,-D,0.), ring(p-vec2(1.,0.),1.));
  p.x -= ${f(2 + G.round)};
  vec2 h = p-vec2(-K,K-D);
  vec3 hook = h.x>0.&&h.y<0. ? ring(h,K) : away(h+vec2(0.,K));
  d = near(d, near(stem(p,K-D,1.), hook));
  d = near(d, away((p-vec2(0.,${f(G.dot)}))*${f(G.r / (G.r + G.dotr))}));
  p.x -= ${f(G.round + 1)};
  d = near(d, weld(stem(p-vec2(1.,0.),-1.,0.), ring(p,1.)));
  p.x -= ${f(1 + G.stem)};
  vec2 q = p-vec2(M,1.-M);
  return near(d, weld(arch(q,M,2.-M), arch(q-vec2(2.*M,0.),M,2.-M)));
}
float name(vec2 p){ return min(pjam(p-uWords.xy).z, pjam(p-uWords.zw).z); }
void main(){
  vec2 p = uMap.xy + gl_FragCoord.xy/uSize*uMap.zw, e=vec2(.004,0.);
  o = vec4(vec2(name(p+e)-name(p-e), name(p+e.yx)-name(p-e.yx))/(4.*e.x), max(name(p),0.), 1.);
}`;

  const SCENE = `#version 300 es
precision highp float;
uniform sampler2D uField;
uniform vec4 uMap;
uniform vec4 uBall[${MAX}]; // centre, radius
uniform int uCount;
uniform vec3 uHue[${MAX}]; // colour of each bubble
uniform vec3 uLight;
uniform vec3 uCam;   // xy: slope of the eye, z: units per device pixel
uniform vec2 uRes, uMid;
uniform float uReach;
out vec4 o;
const float R=${f(G.r)}, SOFT=.34;
const vec3 WALL=vec3(.0262,.0262,.0268), CLAY=vec3(.092,.092,.0945);

vec3 field(vec2 p){ // direction, distance
  vec3 w=textureLod(uField,(p-uMap.xy)/uMap.zw,0.).xyz;
  return vec3(w.xy,sqrt(w.z));
}
const int WALL_ID=-1, TUBE_ID=-2;
float penumbra(float x){ x=clamp(x,-1.,1.); return .25*(1.+x)*(1.+x)*(2.-x); }

float tubeShadow(vec3 q, vec3 l){
  vec2 slope=l.xy/l.z;
  float rise=2.*R-q.z;
  if(rise<=0.) return 1.;
  float reach=rise*length(slope);
  if(field(q.xy).z > reach+R+SOFT*rise/l.z) return 1.;
  float res=1.;
  for(int i=1;i<=10;i++){
    float h=rise*float(i)/10., t=h/l.z;
    float d=length(vec2(field(q.xy+slope*h).z, q.z+h-R))-R;
    res=min(res,d/(SOFT*t+.004));
  }
  return penumbra(res);
}
vec2 ballShadow(vec3 q, vec3 n, vec3 l, int self){ // x: lamp, y: sky
  vec2 s=vec2(1.);
  for(int i=0;i<uCount;i++){
    if(i==self) continue;
    vec3 c=uBall[i].xyz-q; float b=dot(c,l), cc=dot(c,c), r=uBall[i].w;
    if(b>0.) s.x*=mix(.45,1.,penumbra((sqrt(max(cc-b*b,0.))-r)/(SOFT*1.5*b)));
    s.y*=1.-clamp(dot(n,c)/sqrt(cc),0.,1.)*min(r*r/cc,1.)*.8;
  }
  return s;
}
vec3 lit(vec3 q, vec3 n, vec3 eye, vec3 clay, float sky, float gloss, int self){
  vec3 l=uLight-q;
  float fall=1./(1.+dot(l.xy,l.xy)/uReach);
  l=normalize(l);
  vec2 s=ballShadow(q,n,l,self);
  float wrap=self>=0?.24:.12; // a large ball turns into its shade more slowly
  float k=max((dot(n,l)+wrap)/(1.+wrap),0.);
  if(self==WALL_ID) s.x*=tubeShadow(q,l);
  if(self==TUBE_ID) s.x*=mix(.45,1.,smoothstep(0.,R*1.1,q.z)); // the foot of a tube is shaded by its neighbours
  float spec=pow(max(dot(n,normalize(l+eye)),0.),22.)*gloss;
  return clay*(k*s.x*fall*1.15+sky*s.y*.22)+spec*s.x*fall;
}
void main(){
  vec2 s=(gl_FragCoord.xy-uMid)*uCam.z;
  vec2 c=uCam.xy-s/${f(CAM_DEPTH)};
  vec2 p0=s*${f(1 + G.r / CAM_DEPTH)}+uCam.xy*2.;
  vec3 dir=normalize(vec3(c,1.)); // towards the eye
  float px=uCam.z;

  // bubbles are nearest to the eye
  vec3 top=vec3(0.); float cover=0.;
  for(int i=0;i<uCount;i++){
    vec3 b=uBall[i].xyz-vec3(p0,0.); float r=uBall[i].w, t=dot(b,dir);
    float e=length(b-dir*t);
    float a=clamp(.5+(r-e)/px,0.,1.);
    if(a>0.){
      vec3 q=vec3(p0,0.)+dir*(t+sqrt(max(r*r-e*e,0.)));
      vec3 n=normalize(q-uBall[i].xyz);
      vec3 col=lit(q,n,dir,uHue[i],.5+.5*n.z,.05,i);
      top=mix(top*cover,col,a)/max(cover+a-cover*a,1e-4); cover=cover+a-cover*a;
    }
  }
  vec3 col=vec3(0.);
  if(cover<1.){
    // tube: cut its round section with the eye ray, then refine once
    vec2 at=p0+c*R; vec3 w=field(at); float tube=0.; vec3 q, n;
    if(w.z<R*1.3){
      vec2 g=w.xy/max(length(w.xy),1e-5);
      float a=dot(c,g), aa=1.+a*a;
      float z=(-w.z*a+sqrt(max(R*R*aa-w.z*w.z,0.)))/aa;
      tube=clamp(.5+(R-w.z/sqrt(aa))/px,0.,1.);
      q=vec3(at+c*z,R+z);
      w=field(q.xy); n=normalize(vec3(w.xy,sqrt(max(R*R-w.z*w.z,0.))));
    }
    if(tube<1.){
      float d=field(p0).z;
      col=lit(vec3(p0,0.),vec3(0.,0.,1.),dir,WALL,d*d/(d*d+R*R),0.,WALL_ID);
    }
    if(tube>0.) col=mix(col,lit(q,n,dir,CLAY,.5+.5*n.z,.13,TUBE_ID),tube);
  }
  col=mix(col,top,cover);
  col=mix(col*12.92,1.055*pow(max(col,0.),vec3(1./2.4))-.055,step(.0031308,col));
  // half a grey step of ordered noise: invisible, but it stops bands in the dark gradient
  float i=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  o=vec4(col+(i-.5)/255.,1.);
}`;

  let gl, scene, bake, tex, fbo, U, V;
  let W = 0, H = 0, unit = 1, scale = Math.min(devicePixelRatio || 1, 2);
  let midX = 0, midY = 0;
  let raf = 0, last = 0, slow = 0, drawn = 0, started = 0;
  const want = { x: 0.36, y: 0.3 };   // lamp and eye, 0..1 of the window
  const now = { ...want };
  let touchedAt = -1e9;
  if (fixed) {
    want.x = now.x = Number(query.get('x') ?? 0.5);
    want.y = now.y = Number(query.get('y') ?? 0.5);
  }
  const balls = links.map((el) => ({ el, hx: 0, hy: 0, r: 0, dx: 0, dy: 0, vx: 0, vy: 0, lift: 0, up: false, held: null }));

  function program(vs, fs) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw Error(gl.getShaderInfoLog(s));
    }
    gl.bindAttribLocation(p, 0, 'a');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error('link');
    const u = {};
    for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) {
      const n = gl.getActiveUniform(p, i).name;
      u[n.replace('[0]', '')] = gl.getUniformLocation(p, n);
    }
    return [p, u];
  }

  function setup() {
    gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
    if (!gl) return false;
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return false;
    try {
      [bake, V] = program(VERT, FIELD);
      [scene, U] = program(VERT, SCENE);
    } catch (e) {
      console.warn('Showing the still version.', e);
      return false;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    tex = gl.createTexture();
    fbo = gl.createFramebuffer();
    return true;
  }

  // CSS places the SVG name and the bubbles; the scene is measured from them.
  function layout() {
    W = innerWidth; H = innerHeight;
    const svg = [...document.querySelectorAll('.name svg')].find((s) => s.getBoundingClientRect().width > 0);
    const box = svg.getBoundingClientRect();
    const stacked = svg.classList.contains('two');
    unit = box.width / svg.viewBox.baseVal.width;
    // world origin: middle of the window
    midX = W / 2; midY = H / 2;
    const left = (box.left - midX) / unit + G.r;
    const base = (midY - box.top) / unit - G.top;
    const words = stacked
      ? [left, base, left, base - G.line]
      : [left, base, left + G.word + G.stem, base];
    for (const b of balls) {
      b.el.style.transform = '';
      const e = b.el.getBoundingClientRect();
      b.r = e.width / 2;
      b.hx = e.left + b.r; b.hy = e.top + b.r;
      b.sx = midX + (left + 2 + G.round) * unit;   // the j dot it grew out of
      b.sy = midY - (base + G.dot) * unit;
    }

    canvas.width = Math.round(W * scale);
    canvas.height = Math.round(H * scale);
    const pad = 2, w = W / unit + 2 * pad, h = H / unit + 2 * pad;
    const map = [-w / 2, -h / 2, w, h];
    const cap = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const fw = Math.min(cap, Math.ceil(w * unit * scale)), fh = Math.min(cap, Math.ceil(h * unit * scale));
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, fw, fh, 0, gl.RGBA, gl.HALF_FLOAT, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return false;
    gl.viewport(0, 0, fw, fh);
    gl.useProgram(bake);
    gl.uniform4fv(V.uMap, map);
    gl.uniform4fv(V.uWords, words);
    gl.uniform2f(V.uSize, fw, fh);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(scene);
    gl.uniform4fv(U.uMap, map);
    gl.uniform2f(U.uMid, canvas.width / 2, canvas.height / 2);
    gl.uniform1i(U.uCount, balls.length);
    // A project brings its own colour, from data-color in the page.
    gl.uniform3fv(U.uHue, new Float32Array(balls.flatMap((b) => {
      const hex = parseInt((b.el.dataset.color || '#4b4b4d').slice(1), 16);
      return [16, 8, 0].map((n) => (((hex >> n) & 255) / 255) ** 2.2);
    })));
    return true;
  }

  const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (t * (6 * t - 15) + 10));

  function draw(time, rest) {
    const camX = (now.x - 0.5) * 0.34, camY = (0.5 - now.y) * 0.24;
    gl.uniform3f(U.uCam, camX, camY, 1 / (unit * scale));
    // the lamp hangs a little above the pointer, so light always falls from the upper side
    gl.uniform3f(U.uLight, (now.x - 0.5) * W * 0.9 / unit, (0.5 - now.y) * H * 0.7 / unit + 3.4, 8);
    const half = Math.min(Math.max(W, H) / unit / 2, 12);
    gl.uniform1f(U.uReach, half * half * 2);
    const data = new Float32Array(MAX * 4);
    balls.forEach((b, i) => {
      const t = started ? ease((time - started - i * 90) / 1300) : 1;
      const r0 = (G.r + G.dotr) * unit;
      const rad = (r0 + (b.r - r0) * t) / unit;
      const sx = b.sx + (b.hx - b.sx) * t + b.dx, sy = b.sy + (b.hy - b.sy) * t + b.dy;
      const z = rad + t * (LIFT + b.lift * 0.7);
      const far = 1 - (z - G.r) / CAM_DEPTH;
      const x = (sx - midX) / unit * far, y = (midY - sy) / unit * far;
      data.set([x, y, z, rad * far], i * 4);
      // where the eye sees it now
      const ex = (x - camX * (z + 2)) / far * unit + midX, ey = midY - (y - camY * (z + 2)) / far * unit;
      // at rest the label sits on whole pixels, so its text is sharp
      const snap = (v) => (rest ? Math.round(v) : v.toFixed(2));
      b.el.style.transform = `translate(${snap(ex - b.hx)}px,${snap(ey - b.hy)}px)`;
      b.el.style.setProperty('--ink', Math.max(0, t * 4 - 3).toFixed(3));
    });
    gl.uniform4fv(U.uBall, data);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function step(time) {
    raf = 0;
    const gap = time - last;
    const dt = Math.min(gap, 50) / 1000 || 0.016;
    const drift = !fixed && !calm.matches && noHover.matches && time - touchedAt > 2500;
    const intro = started && time - started < 1300 + balls.length * 90;
    let busy = drift || intro;

    if (drift) {
      const a = time / 1000;
      want.x = 0.5 + 0.4 * Math.sin(a * 0.42 - 1);
      want.y = 0.36 + 0.2 * Math.sin(a * 0.31);
    }
    const k = 1 - Math.exp(-dt * (drift ? 2 : 7));
    now.x += (want.x - now.x) * k;
    now.y += (want.y - now.y) * k;
    if (Math.abs(want.x - now.x) + Math.abs(want.y - now.y) > 4e-4) busy = true;
    for (const b of balls) {
      if (!b.held && (b.dx || b.dy)) {
        for (let n = 0; n < 4; n++) { // soft spring home
          const s = dt / 4;
          b.vx += (-70 * b.dx - 9 * b.vx) * s; b.vy += (-70 * b.dy - 9 * b.vy) * s;
          b.dx += b.vx * s; b.dy += b.vy * s;
        }
        if (Math.hypot(b.dx, b.dy) < 0.1 && Math.hypot(b.vx, b.vy) < 2) b.dx = b.dy = b.vx = b.vy = 0;
        busy = true;
      }
      const up = b.up || b.held ? 1 : 0;
      if (Math.abs(up - b.lift) > 0.002) { b.lift += (up - b.lift) * (1 - Math.exp(-dt * 10)); busy = true; } else b.lift = up;
    }

    // The slow drift is calm enough at about 40 frames a second.
    if (!drift || intro || time - drawn > 22) { drawn = time; draw(time, !busy); }
    // A slow graphics chip gets fewer pixels rather than fewer frames.
    if (last && gap < 200) slow = Math.max(0, slow + (gap > 24 ? 1 : -1));
    if (slow > 24 && scale > 0.75 && !fixed) { slow = 0; scale = Math.max(0.75, scale * 0.75); if (!layout()) return still(); }
    last = busy ? time : 0;
    if (busy) wake();
  }
  function wake() { if (!raf && gl && !document.hidden) raf = requestAnimationFrame(step); }

  function still() { // back to the SVG
    gl = null;
    cancelAnimationFrame(raf);
    root.classList.remove('lit');
    balls.forEach((b) => { b.el.style.transform = ''; b.el.style.removeProperty('--ink'); });
  }

  function start() {
    if (!setup() || !layout()) return still();
    root.classList.add('lit');
    if (calm.matches || fixed) draw(0, true);
    else { started = performance.now() + 250; wake(); }
  }

  function aim(e) {
    if (fixed || calm.matches) return;
    want.x = Math.min(1, Math.max(0, e.clientX / W));
    want.y = Math.min(1, Math.max(0, e.clientY / H));
    if (e.pointerType !== 'mouse') touchedAt = performance.now();
    wake();
  }
  addEventListener('pointermove', aim, { passive: true });
  addEventListener('pointerdown', aim, { passive: true });
  addEventListener('resize', () => {
    if (!gl) return;
    if (!layout()) return still();
    draw(performance.now());
    wake();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; last = 0; } else wake();
  });
  calm.addEventListener('change', () => { started = 0; if (gl) { draw(0, true); wake(); } });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); still(); });
  canvas.addEventListener('webglcontextrestored', () => { started = 0; start(); });

  for (const b of balls) {
    const { el } = b;
    let moved = false;
    const lift = (on) => () => { b.up = on; if (!calm.matches) wake(); };
    el.addEventListener('pointerenter', lift(true));
    el.addEventListener('pointerleave', lift(false));
    el.addEventListener('focus', lift(true));
    el.addEventListener('blur', lift(false));
    el.addEventListener('dragstart', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      moved = false;
      if (!gl || calm.matches || e.button) return;
      b.held = { id: e.pointerId, x: e.clientX - b.dx, y: e.clientY - b.dy, sx: e.clientX, sy: e.clientY };
    });
    el.addEventListener('pointermove', (e) => {
      if (!b.held || e.pointerId !== b.held.id) return;
      if (!moved && Math.hypot(e.clientX - b.held.sx, e.clientY - b.held.sy) < 7) return;
      if (!moved) { moved = true; el.setPointerCapture(e.pointerId); }
      b.dx = e.clientX - b.held.x; b.dy = e.clientY - b.held.y;
      b.vx = b.vy = 0;
      wake();
    });
    const drop = () => { b.held = null; wake(); };
    el.addEventListener('pointerup', drop);
    el.addEventListener('pointercancel', drop);
    el.addEventListener('click', (e) => { if (moved && e.detail > 0) e.preventDefault(); moved = false; });
  }

  start();
})();
