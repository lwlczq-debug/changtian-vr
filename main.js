import * as THREE from 'three';

/* ------------------------------------------------------------------ *
 *  场景配置：每张照片 + 深度图 => 一个可走入的 2.5D 空间
 *  near / far：深度图最近 / 最远处对应的距离（相对单位）
 * ------------------------------------------------------------------ */
const SCENES = [
  { id: 'overview', name: '山谷初见', sub: '青山环抱 · 溪畔驿站',
    desc: '沿着乡道转过山口，竹林与杉木铺满整面山坡，白墙黛瓦的驿站就静静卧在溪边。',
    near: 3, far: 42, fov: 70,
    variants: [{ label: '俯瞰', img: 'overview', fx: 'dust', mood: 'day' },
               { label: '山前', img: 'hill', fx: 'dust', mood: 'day' }] },
  { id: 'arrive', name: '抵达驿站', sub: '餐饮 · 娱乐 · 民宿',
    desc: '棕榈树下的木牌指向长田度假农庄，竹篱、溪岸、木栈道，一路走进山谷深处。',
    near: 2.2, far: 34, fov: 68,
    variants: [{ label: '晴日', img: 'sign', fx: 'dust', mood: 'day' }] },
  { id: 'gate', name: '丁屋岭驿站', sub: '白墙黛瓦 · 木构门楼',
    desc: '荷花壁画铺满院墙，木构门楼两盏宫灯，穿过门洞，便是一方安静的院落。',
    near: 2.4, far: 32, fov: 68,
    variants: [{ label: '☀ 晴日', img: 'gate', fx: 'dust', mood: 'day' },
               { label: '☁ 云雾', img: 'gate_cloudy', fx: 'dust', mood: 'day' },
               { label: '🌆 黄昏', img: 'gate_dusk', fx: 'fireflies', mood: 'dusk' }] },
  { id: 'corridor', name: '木栈长廊', sub: '卵石溪沟 · 红灯笼',
    desc: '杉木栈道沿着屋檐一路延伸，卵石沟里流着山泉，尽头是竹林和远山。',
    near: 1.3, far: 26, fov: 70,
    variants: [{ label: '白天', img: 'corridor', fx: 'dust', mood: 'day' }] },
  { id: 'lounge', name: '木屋茶厅', sub: '全木构 · 雕花门窗',
    desc: '整屋杉木梁柱，宫灯暖光，红木桌椅上一壶热茶，推门就是客房。',
    near: 1.7, far: 9, fov: 72,
    variants: [{ label: '茶厅', img: 'lounge', fx: 'dust', mood: 'indoor' }] },
  { id: 'yard', name: '院落长桌', sub: '农家宴 · 团建聚餐',
    desc: '青石板铺满院子，长桌一摆就是一场农家宴；入夜灯带亮起，院子又安静下来。',
    near: 2.2, far: 26, fov: 70,
    variants: [{ label: '🍲 农家宴', img: 'banquet', fx: 'dust', mood: 'dusk' },
               { label: '🌙 夜色', img: 'night_yard', fx: 'fireflies', mood: 'night' }] },
  { id: 'tea', name: '夜色茶亭', sub: '灯带 · 老树 · 一壶茶',
    desc: '院子深处的茶亭，围着一棵老树。夜里亮起暖黄灯带，适合三五好友慢慢喝茶。',
    near: 2.2, far: 15, fov: 70,
    variants: [{ label: '夜晚', img: 'night_tea', fx: 'fireflies', mood: 'night' }] },
  { id: 'snow', name: '雪落黄陂', sub: '四季彩蛋 · 冬',
    desc: '冬天落雪时，村口红星碑与满山雪松，是另一种模样的山谷。',
    near: 4, far: 12, fov: 62,
    variants: [{ label: '冬雪', img: 'snow', fx: 'snow', mood: 'snow' }] },
];

/* ------------------------------------------------------------------ */
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // 纹理按原始 sRGB 值直出
renderer.setClearColor(0x0d0b09, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.02, 400);
camera.rotation.order = 'YXZ';
scene.add(camera);

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

/* ---------------------------- 资源加载 ---------------------------- */
const loader = new THREE.TextureLoader();
const cache = {};
const allImgs = [...new Set(SCENES.flatMap(s => s.variants.map(v => v.img)))];
let loaded = 0;
const total = allImgs.length * 2;

function loadTex(url, isColor) {
  return new Promise((res, rej) => loader.load(url, (t) => {
    if (isColor) {
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    } else {
      t.generateMipmaps = false;
      t.minFilter = THREE.LinearFilter;
    }
    t.magFilter = THREE.LinearFilter;
    loaded++;
    $('bar').style.width = (loaded / total * 100).toFixed(0) + '%';
    res(t);
  }, undefined, rej));
}
function getPair(img) {
  if (!cache[img]) cache[img] = Promise.all([loadTex(`img/${img}.jpg`, true), loadTex(`depth/${img}.png`, false)]);
  return cache[img];
}

/* ---------------------------- 深度网格 ---------------------------- */
const meshVS = /* glsl */`
uniform sampler2D dmap;
uniform vec2 tanHV;
uniform float invNear, invFar;
varying vec2 vUv;
varying float vZ;
void main(){
  vUv = uv;
  float d = texture2D(dmap, uv).r;
  float z = 1.0 / mix(invFar, invNear, d);
  vec3 p = vec3(position.x * tanHV.x * z, position.y * tanHV.y * z, -z);
  vZ = z;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const meshFS = /* glsl */`
uniform sampler2D map;
uniform sampler2D dmap;
uniform float opacity;
varying vec2 vUv;
varying float vZ;
void main(){
  vec3 c = texture2D(map, vUv).rgb;
  float smoothSurf = texture2D(dmap, vUv).g;
  float g = fwidth(vZ) / vZ;
  float stretch = smoothstep(0.02, 0.06, g) * (1.0 - smoothSurf);
  if (stretch > 0.5) discard;           // 遮挡边缘被拉伸的三角形 -> 露出后方模糊背景
  vec2 e = smoothstep(0.0, 0.012, vUv) * smoothstep(0.0, 0.012, 1.0 - vUv);
  gl_FragColor = vec4(c, opacity * e.x * e.y);
}`;
const backVS = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const backFS = /* glsl */`
uniform sampler2D map; uniform float opacity; varying vec2 vUv;
void main(){ gl_FragColor = vec4(texture2D(map, vUv, 5.0).rgb * 0.92, opacity); }`;

/* ---------------------------- 粒子氛围 ---------------------------- */
const fxVS = /* glsl */`
uniform float uTime, uSize, uScale, uMode, uRangeY, uFall;
attribute float aSeed;
varying float vA;
void main(){
  vec3 p = position;
  if (uMode < 0.5) {               // snow
    float sp = 0.5 + 0.8 * fract(aSeed * 7.13);
    p.y = mod(p.y - uTime * sp * uFall + uRangeY, 2.0 * uRangeY) - uRangeY;
    p.x += sin(uTime * 0.7 + aSeed * 20.0) * uFall * 0.4;
    vA = 0.85;
  } else if (uMode < 1.5) {        // fireflies
    p += vec3(sin(uTime * 0.37 + aSeed * 17.0), sin(uTime * 0.29 + aSeed * 11.0) * 0.6, cos(uTime * 0.23 + aSeed * 5.0)) * uFall * 2.5;
    vA = pow(0.5 + 0.5 * sin(uTime * (1.0 + fract(aSeed * 3.1)) + aSeed * 40.0), 3.0);
  } else {                          // dust motes
    p += vec3(sin(uTime * 0.11 + aSeed * 9.0), cos(uTime * 0.13 + aSeed * 7.0), 0.0) * uFall * 1.5;
    vA = 0.45 * (0.5 + 0.5 * sin(uTime * 0.6 + aSeed * 30.0));
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uSize * uScale / -mv.z, 1.0, 64.0);
}`;
const fxFS = /* glsl */`
uniform vec3 uColor; uniform float opacity; varying float vA;
void main(){
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(uColor, a * a * vA * opacity);
}`;

function makeFx(mode, cfg, tanH, tanV) {
  const M = { snow: 0, fireflies: 1, dust: 2 }[mode];
  const N = mode === 'snow' ? 1800 : mode === 'fireflies' ? 90 : 220;
  const zMin = cfg.near * 0.8, zMax = Math.min(cfg.far * 0.5, cfg.near * 6);
  const rangeY = tanV * zMax * 1.1;
  const pos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const z = lerp(zMin, zMax, Math.pow(Math.random(), mode === 'fireflies' ? 0.6 : 1));
    pos[i * 3] = (Math.random() * 2 - 1) * tanH * z * 1.15;
    pos[i * 3 + 1] = mode === 'snow' ? (Math.random() * 2 - 1) * rangeY
      : mode === 'fireflies' ? (Math.random() * 1.2 - 0.9) * tanV * z
      : (Math.random() * 2 - 1) * tanV * z;
    pos[i * 3 + 2] = -z;
    seed[i] = Math.random() * 10;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const color = mode === 'snow' ? 0xffffff : mode === 'fireflies' ? 0xffd966 : 0xfff1d0;
  const mat = new THREE.ShaderMaterial({
    vertexShader: fxVS, fragmentShader: fxFS, transparent: true, depthWrite: false,
    blending: mode === 'snow' ? THREE.NormalBlending : THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 }, uMode: { value: M }, uRangeY: { value: rangeY },
      uFall: { value: cfg.near * (mode === 'snow' ? 0.35 : 0.08) },
      uSize: { value: cfg.near * (mode === 'snow' ? 0.022 : mode === 'fireflies' ? 0.05 : 0.012) },
      uScale: { value: 500 }, uColor: { value: new THREE.Color(color) }, opacity: { value: 0 },
    },
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 3;
  return pts;
}

/* ---------------------------- World ---------------------------- */
class World {
  constructor(cfg, variant, color, depth) {
    this.cfg = cfg; this.variant = variant;
    const aspect = color.image.width / color.image.height;
    const t = Math.tan(THREE.MathUtils.degToRad(cfg.fov / 2));
    this.tanH = aspect >= 1 ? t : t * aspect;
    this.tanV = aspect >= 1 ? t / aspect : t;
    this.aspect = aspect;
    const segL = 512;
    const sx = aspect >= 1 ? segL : Math.round(segL * aspect);
    const sy = aspect >= 1 ? Math.round(segL / aspect) : segL;

    this.group = new THREE.Group();
    this.mat = new THREE.ShaderMaterial({
      vertexShader: meshVS, fragmentShader: meshFS, transparent: true,
      uniforms: {
        map: { value: color }, dmap: { value: depth }, opacity: { value: 0 },
        tanHV: { value: new THREE.Vector2(this.tanH, this.tanV) },
        invNear: { value: 1 / cfg.near }, invFar: { value: 1 / cfg.far },
      },
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2, sx, sy), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;

    const bz = cfg.far * 1.08;
    this.bmat = new THREE.ShaderMaterial({
      vertexShader: backVS, fragmentShader: backFS, transparent: true, depthWrite: false,
      uniforms: { map: { value: color }, opacity: { value: 0 } },
    });
    this.back = new THREE.Mesh(new THREE.PlaneGeometry(this.tanH * bz * 2.6, this.tanV * bz * 2.6), this.bmat);
    this.back.position.z = -bz;
    this.back.renderOrder = 1;

    this.group.add(this.back, this.mesh);
    this.fx = variant.fx ? makeFx(variant.fx, cfg, this.tanH, this.tanV) : null;
    if (this.fx) this.group.add(this.fx);
    this.opacity = 0;
  }
  setOpacity(o) {
    this.opacity = o;
    this.mat.uniforms.opacity.value = o;
    this.bmat.uniforms.opacity.value = o;
    if (this.fx) this.fx.material.uniforms.opacity.value = o;
  }
  setOrder(base) { this.back.renderOrder = base; this.mesh.renderOrder = base + 1; if (this.fx) this.fx.renderOrder = base + 2; }
  dispose() {
    scene.remove(this.group);
    this.mesh.geometry.dispose(); this.mat.dispose(); this.back.geometry.dispose(); this.bmat.dispose();
    if (this.fx) { this.fx.geometry.dispose(); this.fx.material.dispose(); }
  }
}

/* ---------------------------- 相机控制 ---------------------------- */
const view = {
  w: 1, h: 1, camTanH: 1, camTanV: 1, yawMax: 0, pitchMax: 0,
  yaw: 0, pitch: 0, tYaw: 0, tPitch: 0,
  px: 0, py: 0, ox: 0, oy: 0,          // 指针视差
  gx: 0, gy: 0,                         // 陀螺仪
  userDolly: 0, tUserDolly: 0, dolly: 0, transDolly: 0,
};
const MARGIN = 0.84;

function fitCamera(world) {
  if (!world) return;
  const sa = view.w / view.h;
  const ia = world.tanH / world.tanV;
  if (sa > ia) { view.camTanH = world.tanH * MARGIN; view.camTanV = view.camTanH / sa; }
  else { view.camTanV = world.tanV * MARGIN; view.camTanH = view.camTanV * sa; }
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(view.camTanV));
  camera.updateProjectionMatrix();
  view.yawMax = Math.max(0, Math.atan(world.tanH * 0.96) - Math.atan(view.camTanH));
  view.pitchMax = Math.max(0, Math.atan(world.tanV * 0.96) - Math.atan(view.camTanV));
  view.tYaw = clamp(view.tYaw, -view.yawMax, view.yawMax);
  view.tPitch = clamp(view.tPitch, -view.pitchMax, view.pitchMax);
  const scale = view.h * renderer.getPixelRatio() / (2 * view.camTanV);
  for (const w of [current, incoming]) if (w && w.fx) w.fx.material.uniforms.uScale.value = scale;
}

function resize() {
  view.w = innerWidth; view.h = innerHeight;
  renderer.setSize(view.w, view.h, false);
  camera.aspect = view.w / view.h;
  fitCamera(incoming || current);
}
addEventListener('resize', resize);

/* 拖动环顾 */
let dragging = false, lastX = 0, lastY = 0, pinchD = 0, interacted = false;
function markInteract() {
  if (!interacted) { interacted = true; setTimeout(() => $('hint').classList.add('out'), 1500); }
  stopTour();
}
canvas.addEventListener('pointerdown', (e) => {
  dragging = true; lastX = e.clientX; lastY = e.clientY; canvas.setPointerCapture(e.pointerId); markInteract();
});
canvas.addEventListener('pointermove', (e) => {
  view.px = (e.clientX / view.w) * 2 - 1;
  view.py = (e.clientY / view.h) * 2 - 1;
  if (!dragging || e.pointerType === 'touch' && pinchD) return;
  const k = 2 * view.camTanV / view.h * 1.1;
  view.tYaw = clamp(view.tYaw + (e.clientX - lastX) * k, -view.yawMax, view.yawMax);
  view.tPitch = clamp(view.tPitch + (e.clientY - lastY) * k, -view.pitchMax, view.pitchMax);
  lastX = e.clientX; lastY = e.clientY;
});
const endDrag = () => { dragging = false; };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('pointerleave', () => { view.px = 0; view.py = 0; });

/* 滚轮 / 双指：向前走 */
function addDolly(delta) {
  const cfg = (incoming || current)?.cfg; if (!cfg) return;
  view.tUserDolly = clamp(view.tUserDolly + delta * cfg.near, -0.02 * cfg.near, 0.42 * cfg.near);
}
canvas.addEventListener('wheel', (e) => { e.preventDefault(); markInteract(); addDolly(-e.deltaY * 0.0012); }, { passive: false });
canvas.addEventListener('touchstart', (e) => {
  if (e.touches.length === 2) pinchD = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
}, { passive: true });
canvas.addEventListener('touchmove', (e) => {
  if (e.touches.length !== 2 || !pinchD) return;
  const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
  addDolly((d - pinchD) * 0.003); pinchD = d;
}, { passive: true });
canvas.addEventListener('touchend', (e) => { if (e.touches.length < 2) pinchD = 0; });

/* 陀螺仪 */
function onOrient(e) {
  if (e.gamma == null) return;
  view.gx = clamp(e.gamma / 30, -1, 1);
  view.gy = clamp((e.beta - 50) / 30, -1, 1);
}
async function enableGyro() {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
      if (await DeviceOrientationEvent.requestPermission() !== 'granted') return;
    }
    addEventListener('deviceorientation', onOrient);
  } catch (_) { /* ignore */ }
}

addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') { stopTour(); go(idx + 1); }
  else if (e.key === 'ArrowLeft') { stopTour(); go(idx - 1); }
  else if (e.key === 'ArrowUp' || e.key === 'w') { markInteract(); addDolly(0.08); }
  else if (e.key === 'ArrowDown' || e.key === 's') { markInteract(); addDolly(-0.08); }
  else if (e.key === 'Escape') $('contact').hidden = true;
});

/* ---------------------------- 场景切换 ---------------------------- */
let current = null, incoming = null, idx = 0, vIdx = 0, busy = false;

function animate(dur, fn) {
  return new Promise((res) => {
    const t0 = performance.now();
    const step = (now) => {
      const t = clamp((now - t0) / dur, 0, 1);
      fn(ease(t), t);
      t < 1 ? requestAnimationFrame(step) : res();
    };
    requestAnimationFrame(step);
  });
}

async function go(i, v) {
  if (busy) return;
  i = (i + SCENES.length) % SCENES.length;
  const cfg = SCENES[i];
  if (v == null) v = (cfg.wideVariant != null && innerWidth > innerHeight) ? cfg.wideVariant : 0;
  const variant = cfg.variants[v];
  busy = true;
  setCaption(i, v, true);
  const [color, depth] = await getPair(variant.img);
  const old = current;
  if (old) {
    // 向前“走进去”同时淡出
    const startD = view.transDolly;
    await animate(850, (t) => { old.setOpacity(1 - t); view.transDolly = startD + t * old.cfg.near * 0.45; });
    old.dispose();
  }
  const w = new World(cfg, variant, color, depth);
  scene.add(w.group);
  current = w; idx = i; vIdx = v;
  view.tYaw = view.yaw = 0; view.tPitch = view.pitch = (cfg.pitch || 0);
  view.tUserDolly = view.userDolly = 0; view.transDolly = -cfg.near * 0.06;
  fitCamera(w);
  setCaption(i, v, false);
  setMood(variant.mood);
  await animate(1000, (t) => { w.setOpacity(t); view.transDolly = -cfg.near * 0.06 * (1 - t); });
  busy = false;
}

async function switchVariant(v) {
  if (busy || v === vIdx || !current) return;
  busy = true;
  const cfg = current.cfg, variant = cfg.variants[v];
  const [color, depth] = await getPair(variant.img);
  const old = current;
  const w = new World(cfg, variant, color, depth);
  incoming = w;
  old.setOrder(1); w.setOrder(5);
  old.mat.depthWrite = false; w.mat.depthWrite = false;
  scene.add(w.group);
  fitCamera(w);
  await animate(1100, (t) => { w.setOpacity(t); if (old.fx) old.fx.material.uniforms.opacity.value = 1 - t; });
  old.dispose();
  w.mat.depthWrite = true; w.setOrder(1);
  current = w; incoming = null; vIdx = v;
  setCaption(idx, v, false);
  setMood(variant.mood);
  busy = false;
}

/* ---------------------------- UI ---------------------------- */
function setCaption(i, v, out) {
  const cap = $('caption');
  if (out) { cap.classList.add('out'); return; }
  const s = SCENES[i];
  $('capIndex').textContent = `${String(i + 1).padStart(2, '0')} / ${String(SCENES.length).padStart(2, '0')}`;
  $('capTitle').textContent = s.name;
  $('capSub').textContent = s.sub;
  $('capDesc').textContent = s.desc;
  const vb = $('variants');
  vb.innerHTML = '';
  if (s.variants.length > 1) s.variants.forEach((va, k) => {
    const b = document.createElement('button');
    b.className = 'chip' + (k === v ? ' on' : '');
    b.textContent = va.label;
    b.onclick = () => { stopTour(); switchVariant(k); };
    vb.appendChild(b);
  });
  document.querySelectorAll('.thumb').forEach((t, k) => t.classList.toggle('active', k === i));
  document.querySelector('.thumb.active')?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  cap.classList.remove('out');
}

function buildStrip() {
  const strip = $('strip');
  SCENES.forEach((s, k) => {
    const b = document.createElement('button');
    b.className = 'thumb';
    b.innerHTML = `<img src="img/${s.variants[0].img}.jpg" alt="${s.name}" loading="lazy"><span>${s.name}</span>`;
    b.onclick = () => { stopTour(); if (k !== idx) go(k); };
    strip.appendChild(b);
  });
}
$('prevBtn').onclick = () => { stopTour(); go(idx - 1); };
$('nextBtn').onclick = () => { stopTour(); go(idx + 1); };
$('contactBtn').onclick = () => { $('contact').hidden = false; };
$('closeContact').onclick = () => { $('contact').hidden = true; };
$('contact').onclick = (e) => { if (e.target.id === 'contact') $('contact').hidden = true; };

/* 自动导览 */
let tourTimer = null;
function startTour() {
  $('tourBtn').classList.add('on'); $('tourBtn').textContent = '❚❚ 导览中';
  tourTimer = setInterval(() => go(idx + 1), 9000);
}
function stopTour() {
  if (!tourTimer) return;
  clearInterval(tourTimer); tourTimer = null;
  $('tourBtn').classList.remove('on'); $('tourBtn').textContent = '▶ 自动导览';
}
$('tourBtn').onclick = () => tourTimer ? stopTour() : startTour();

/* ---------------------------- 环境音（WebAudio 合成） ---------------------------- */
const audio = { ctx: null, on: false, mood: 'day', master: null, wind: null, timer: null };
function initAudio() {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  audio.ctx = ctx;
  audio.master = ctx.createGain(); audio.master.gain.value = 0; audio.master.connect(ctx.destination);
  // 棕噪声 -> 风声 / 溪流
  const len = ctx.sampleRate * 4, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600;
  audio.wind = ctx.createGain(); audio.wind.gain.value = 0.35;
  src.connect(lp).connect(audio.wind).connect(audio.master); src.start();
  audio.timer = setInterval(tickAudio, 700);
}
function chirp(f0, f1, t, dur, vol) {
  const ctx = audio.ctx, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.3); g.gain.linearRampToValueAtTime(0, t + dur);
  o.connect(g).connect(audio.master); o.start(t); o.stop(t + dur + 0.02);
}
function tickAudio() {
  if (!audio.on) return;
  const t = audio.ctx.currentTime, m = audio.mood;
  if ((m === 'day' || m === 'dusk') && Math.random() < (m === 'day' ? 0.45 : 0.2)) {   // 鸟鸣
    const base = 2200 + Math.random() * 1800, n = 2 + (Math.random() * 4 | 0);
    for (let k = 0; k < n; k++) chirp(base, base * (1.3 + Math.random() * 0.4), t + k * 0.11, 0.08, 0.05);
  }
  if (m === 'night' || m === 'dusk') {                                                    // 虫鸣
    for (let k = 0; k < 3; k++) chirp(4300, 4500, t + k * 0.06 + Math.random() * 0.05, 0.035, 0.018);
  }
}
function setMood(mood) {
  audio.mood = mood || 'day';
  if (audio.wind) audio.wind.gain.setTargetAtTime(mood === 'snow' ? 0.8 : mood === 'indoor' ? 0.12 : 0.35, audio.ctx.currentTime, 0.8);
}
$('soundBtn').onclick = () => {
  if (!audio.ctx) initAudio();
  audio.ctx.resume();
  audio.on = !audio.on;
  audio.master.gain.setTargetAtTime(audio.on ? 0.6 : 0, audio.ctx.currentTime, 0.4);
  $('soundBtn').classList.toggle('on', audio.on);
  setMood(audio.mood);
};

/* ---------------------------- 渲染循环 ---------------------------- */
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  const w = incoming || current;
  if (w) {
    const n = w.cfg.near;
    const k = 1 - Math.exp(-dt * 4);
    view.yaw = lerp(view.yaw, view.tYaw, k);
    view.pitch = lerp(view.pitch, view.tPitch, k);
    view.ox = lerp(view.ox, view.px + view.gx, k * 0.6);
    view.oy = lerp(view.oy, view.py + view.gy, k * 0.6);
    view.userDolly = lerp(view.userDolly, view.tUserDolly, k);
    // 空闲时的轻微“呼吸”漂移，营造身临其境感
    const driftX = Math.sin(t * 0.17) * 0.5 + Math.sin(t * 0.07) * 0.5;
    const driftY = Math.cos(t * 0.13) * 0.5;
    const ampX = n * 0.075, ampY = n * 0.045;
    const x = clamp(-view.ox * ampX + driftX * n * 0.025, -ampX * 1.3, ampX * 1.3);
    const y = clamp(view.oy * ampY + driftY * n * 0.015, -ampY * 1.3, ampY * 1.3);
    const dolly = n * 0.07 + Math.sin(t * 0.09) * n * 0.05 + view.userDolly + view.transDolly;
    camera.position.set(x, y, -dolly);
    camera.rotation.set(view.pitch - view.oy * 0.012, view.yaw - view.ox * 0.02, 0);
    for (const ww of [current, incoming]) if (ww && ww.fx) ww.fx.material.uniforms.uTime.value = t;
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

/* ---------------------------- 启动 ---------------------------- */
buildStrip();
resize();
requestAnimationFrame(frame);
Promise.all(allImgs.map(getPair)).then(() => {
  $('loaderTip').textContent = '准备好了';
  $('enterBtn').hidden = false;
}).catch((e) => { $('loaderTip').textContent = '加载失败：请通过本地服务器打开（见 README）'; console.error(e); });

$('enterBtn').onclick = () => {
  enableGyro();
  $('loader').classList.add('done');
  go(0);
  setTimeout(() => { if (!interacted) $('hint').classList.add('out'); }, 9000);
};
if (new URLSearchParams(location.search).has('auto')) {   // 调试 / 截图用：?auto&scene=3
  const s = +new URLSearchParams(location.search).get('scene') || 0;
  Promise.all(allImgs.map(getPair)).then(() => { $('loader').classList.add('done'); go(s); });
}
