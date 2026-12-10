/* =========================================================================
 * 星河圣诞树 · Galaxy Christmas Tree (原创实现)
 * 技术栈：Three.js (WebGL2) + 自定义 GLSL 粒子着色器 + 加色混合伪 bloom
 * 无任何外部 CDN 依赖，纯静态单页，可直接托管 GitHub Pages
 * ========================================================================= */

import * as THREE from './three.module.min.js';

/* ---------------------------- 0. 环境与参数 ---------------------------- */
const params = new URLSearchParams(location.search);
const coarse = matchMedia('(pointer:coarse)').matches;
const modeParam = params.get('mode');                 // ?mode=webgl 强制桌面档 / ?mode=2d 强制移动档
const isMobile = modeParam === 'webgl'
  ? false
  : modeParam === '2d'
    ? true
    : (coarse || Math.min(innerWidth, innerHeight) < 650);

const QUALITY = {
  low:    { count: isMobile ? 16000 : 28000,  scale: 0.88, dprCap: 1.4 },
  medium: { count: isMobile ? 30000 : 54000,  scale: 1.00, dprCap: 1.8 },
  high:   { count: isMobile ? 46000 : 94000,  scale: 1.12, dprCap: 2.0 }
};
let qualityKey = Object.prototype.hasOwnProperty.call(QUALITY, params.get('q')) ? params.get('q') : 'medium';

/* ---------------------------- 1. 主题配色 ---------------------------- */
const hex = (h) => {
  const n = parseInt(h.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

const THEMES = {
  rose: {
    label: '粉金',
    bg: 0x060409,
    stops: [
      [0.00, hex('#ff9f4a')],
      [0.28, hex('#ffd489')],
      [0.55, hex('#ffe9c2')],
      [0.78, hex('#ffb6dd')],
      [1.00, hex('#fff4ff')]
    ],
    accent: hex('#ff5fae'),
    ring: hex('#ffd9a0'),
    star: hex('#fff6d0'),
    snow: hex('#ffdfef'),
    dot: '#ffb6dd'
  },
  ice: {
    label: '冰蓝',
    bg: 0x03060f,
    stops: [
      [0.00, hex('#57b8ff')],
      [0.30, hex('#9adcff')],
      [0.60, hex('#d9f4ff')],
      [0.82, hex('#bfe0ff')],
      [1.00, hex('#ffffff')]
    ],
    accent: hex('#4ea8ff'),
    ring: hex('#9fe4ff'),
    star: hex('#eaf8ff'),
    snow: hex('#d6efff'),
    dot: '#9adcff'
  },
  aurora: {
    label: '极光',
    bg: 0x03090b,
    stops: [
      [0.00, hex('#5ef0c0')],
      [0.30, hex('#9bf7d4')],
      [0.58, hex('#d9fff0')],
      [0.80, hex('#ffe9a6')],
      [1.00, hex('#f4ffff')]
    ],
    accent: hex('#39e6b0'),
    ring: hex('#a8ffe0'),
    star: hex('#e9fff6'),
    snow: hex('#d9fff2'),
    dot: '#9bf7d4'
  },
  violet: {
    label: '玫瑰紫',
    bg: 0x08040e,
    stops: [
      [0.00, hex('#a76bff')],
      [0.30, hex('#cf9cff')],
      [0.58, hex('#eecdff')],
      [0.80, hex('#ffb9e2')],
      [1.00, hex('#fff4ff')]
    ],
    accent: hex('#c266ff'),
    ring: hex('#e0b8ff'),
    star: hex('#fff0ff'),
    snow: hex('#f0dcff'),
    dot: '#cf9cff'
  }
};
let themeKey = Object.prototype.hasOwnProperty.call(THEMES, params.get('theme')) ? params.get('theme') : 'rose';

/* ---------------------------- 2. 渲染器与场景 ---------------------------- */
const canvas = document.getElementById('scene');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !isMobile, alpha: false, powerPreference: 'high-performance' });
} catch (err) {
  document.getElementById('fallback')?.classList.remove('hidden');
  throw err;
}
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // 直接按 sRGB 值输出，配色所见即所得
renderer.setClearColor(THEMES[themeKey].bg, 1);

const scene = new THREE.Scene();
scene.fog = null;

const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.1, 400);

/* ---------------------------- 3. 相机轨道控制（自写，不引 addons） ---------------------------- */
const TARGET = new THREE.Vector3(0, 7.1, 0);
const orbit = {
  theta: 0.72,
  phi: 0.24,
  radius: isMobile ? 30 : 28,
  radiusWanted: isMobile ? 23.5 : 21.5,
  thetaWanted: 0.72,
  autoSpin: true
};

function applyCamera() {
  const sp = Math.sin(orbit.phi);
  camera.position.set(
    TARGET.x + orbit.radius * sp * Math.sin(orbit.theta),
    TARGET.y + orbit.radius * Math.cos(orbit.phi),
    TARGET.z + orbit.radius * sp * Math.cos(orbit.theta)
  );
  camera.lookAt(TARGET);
}

/* ---------------------------- 4. 树体几何（程序化生成） ---------------------------- */
const TREE = {
  height: 13.2,
  baseRadius: 4.75,
  bottom: 0.15,
  turns: 7.4
};

const RINGS = [
  { r: 5.55, y: 1.45, tiltX: 0.055, tiltZ: -0.045, weight: 0.42 },
  { r: 3.95, y: 5.15, tiltX: -0.050, tiltZ: 0.070, weight: 0.34 },
  { r: 2.45, y: 8.70, tiltX: 0.045, tiltZ: -0.040, weight: 0.24 }
];

function sampleStops(stops, t) {
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, c0] = stops[i - 1];
      const [t1, c1] = stops[i];
      const k = Math.min(1, Math.max(0, (t - t0) / Math.max(t1 - t0, 1e-6)));
      return [c0[0] + (c1[0] - c0[0]) * k, c0[1] + (c1[1] - c0[1]) * k, c0[2] + (c1[2] - c0[2]) * k];
    }
  }
  return stops[stops.length - 1][1];
}

function buildAttributes(count, theme) {
  const aTree = new Float32Array(count * 3);
  const aNebula = new Float32Array(count * 3);
  const aBirth = new Float32Array(count * 3);
  const aColor = new Float32Array(count * 3);
  const aSize = new Float32Array(count);
  const aPhase = new Float32Array(count);

  const treeCount = Math.floor(count * 0.855);
  const ringCount = Math.floor(count * 0.105);
  const dustCount = count - treeCount - ringCount;

  let p = 0;

  /* --- 树体：螺旋锥面（主）+ 内部稀疏填充（辅） --- */
  for (let i = 0; i < treeCount; i++, p++) {
    let t = Math.pow(Math.random(), 0.82);           // 底部略密
    const y = TREE.bottom + t * TREE.height;
    const radiusMax = TREE.baseRadius * Math.pow(1 - t, 0.93);

    // 78% 严格贴螺旋线（形成清晰的灯带轮廓），其余填入锥体内部增加体积感
    const onSpiral = Math.random() < 0.84;
    const ang = onSpiral
      ? t * TREE.turns * Math.PI * 2 + (Math.random() - 0.5) * 0.30
      : Math.random() * Math.PI * 2;
    const r = onSpiral
      ? radiusMax * (0.955 + Math.random() * 0.075)
      : radiusMax * (0.30 + Math.random() * 0.62);

    aTree[p * 3] = Math.cos(ang) * r;
    aTree[p * 3 + 1] = y + (Math.random() - 0.5) * 0.10;
    aTree[p * 3 + 2] = Math.sin(ang) * r;

    const shade = sampleStops(theme.stops, t);
    const tipFade = t > 0.84 ? Math.max(0.12, 1.0 - ((t - 0.84) / 0.16) * 0.88) : 1.0;  // 树尖让位给顶星
    const dim = (onSpiral ? 1.0 : 0.48) * tipFade;    // 内部填充粒子压暗，避免糊成一团
    const isGem = onSpiral && Math.random() < 0.05;
    const c = isGem ? theme.accent : shade;
    aColor[p * 3] = c[0] * dim;
    aColor[p * 3 + 1] = c[1] * dim;
    aColor[p * 3 + 2] = c[2] * dim;
    aSize[p] = isGem ? 2.8 + Math.random() * 2.2 : (onSpiral ? 0.90 + Math.random() * 1.05 : 0.38 + Math.random() * 0.40);
  }

  /* --- 三道光环（同一粒子系统内，用目标位置区分） --- */
  let ringLeft = ringCount;
  for (let ri = 0; ri < RINGS.length; ri++) {
    const ring = RINGS[ri];
    const n = ri === RINGS.length - 1 ? ringLeft : Math.floor(ringCount * ring.weight);
    ringLeft -= n;
    const cosX = Math.cos(ring.tiltX), sinX = Math.sin(ring.tiltX);
    const cosZ = Math.cos(ring.tiltZ), sinZ = Math.sin(ring.tiltZ);
    for (let i = 0; i < n; i++, p++) {
      const a = Math.random() * Math.PI * 2;
      const rr = ring.r * (0.985 + Math.random() * 0.03);
      let x = Math.cos(a) * rr;
      let y = (Math.random() - 0.5) * 0.10;
      let z = Math.sin(a) * rr;
      // 绕 Z 轴倾斜
      let x1 = x * cosZ - y * sinZ;
      let y1 = x * sinZ + y * cosZ;
      // 绕 X 轴倾斜
      let y2 = y1 * cosX - z * sinX;
      let z2 = y1 * sinX + z * cosX;
      aTree[p * 3] = x1;
      aTree[p * 3 + 1] = y2 + ring.y;
      aTree[p * 3 + 2] = z2;

      const c = Math.random() < 0.30 ? theme.accent : theme.ring;
      aColor[p * 3] = c[0];
      aColor[p * 3 + 1] = c[1];
      aColor[p * 3 + 2] = c[2];
      aSize[p] = 0.9 + Math.random() * 1.6;
    }
  }

  /* --- 顶部星尘：树尖上方的光柱 --- */
  for (let i = 0; i < dustCount; i++, p++) {
    const t = 0.92 + Math.random() * 0.08;
    const y = TREE.bottom + TREE.height * (1 + Math.random() * 0.16);
    const spread = 0.32 + (y - TREE.bottom - TREE.height) * 0.55;
    const a = Math.random() * Math.PI * 2;
    const rr = Math.random() * spread;
    aTree[p * 3] = Math.cos(a) * rr;
    aTree[p * 3 + 1] = y;
    aTree[p * 3 + 2] = Math.sin(a) * rr;

    const c = Math.random() < 0.5 ? theme.star : theme.accent;
    aColor[p * 3] = c[0];
    aColor[p * 3 + 1] = c[1];
    aColor[p * 3 + 2] = c[2];
    aSize[p] = 1.4 + Math.random() * 2.2 * (1 - (y - TREE.bottom - TREE.height) * 2.2);
    if (aSize[p] < 0.6) aSize[p] = 0.6;
  }

  /* --- 星云状态目标位置：带旋臂的扁平星盘 --- */
  for (let i = 0; i < count; i++) {
    const arm = Math.floor(Math.random() * 3);
    const rr = 4.5 + Math.pow(Math.random(), 0.62) * 13.5;
    const a = (Math.random() - 0.5) * 0.95 + arm * (Math.PI * 2 / 3) + rr * 0.42;
    const flatten = 1 - rr / 24;
    aNebula[i * 3] = Math.cos(a) * rr * (0.92 + Math.random() * 0.16);
    aNebula[i * 3 + 1] = (Math.random() - 0.5) * 11 * Math.max(0.22, flatten) + 7.5;
    aNebula[i * 3 + 2] = Math.sin(a) * rr * (0.92 + Math.random() * 0.16);
  }

  /* --- 开场起点：远处球壳 --- */
  for (let i = 0; i < count; i++) {
    const u = Math.random() * 2 - 1;
    const phi = Math.acos(u);
    const theta = Math.random() * Math.PI * 2;
    const rad = 34 + Math.random() * 22;
    aBirth[i * 3] = Math.sin(phi) * Math.cos(theta) * rad;
    aBirth[i * 3 + 1] = Math.cos(phi) * rad * 0.7 + 7.5;
    aBirth[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * rad;
  }

  for (let i = 0; i < count; i++) aPhase[i] = Math.random();

  return { aTree, aNebula, aBirth, aColor, aSize, aPhase };
}

/* ---------------------------- 5. 着色器 ---------------------------- */
const PARTICLE_VERT = `
attribute vec3 aTree;
attribute vec3 aNebula;
attribute vec3 aBirth;
attribute vec3 aColor;
attribute float aSize;
attribute float aPhase;

uniform float uTime;
uniform float uGrow;
uniform float uNebula;
uniform float uPixelRatio;
uniform float uSizeScale;
uniform float uPointScale;
uniform float uAlphaScale;

varying vec3 vColor;
varying float vAlpha;

void main() {
  vec3 p = mix(aBirth, aTree, uGrow);
  p = mix(p, aNebula, uNebula);

  float wobble = 0.22 + uNebula * 1.65;
  p += vec3(
    sin(uTime * 0.85 + aPhase * 6.2831),
    cos(uTime * 0.72 + aPhase * 4.7124),
    sin(uTime * 0.63 + aPhase * 3.1416)
  ) * wobble * (0.35 + aPhase * 0.9);

  // 树体极轻微的呼吸，避免完全静止
  p.xz *= 1.0 + 0.010 * sin(uTime * 1.1 + p.y * 0.55) * (1.0 - uNebula);

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;

  float twinkle = 0.70 + 0.30 * sin(uTime * (1.3 + aPhase * 2.6) + aPhase * 42.0);
  float size = aSize * uSizeScale * uPointScale * uPixelRatio * (58.0 / max(-mv.z, 1.0));

  // 体积感：朝向相机的一侧更亮，背面粒子压暗，让锥体轮廓立起来
  vec3 toCam = normalize(cameraPosition - p);
  vec3 outward = normalize(vec3(p.x, 0.0001, p.z));
  float facing = dot(outward, toCam);

  gl_PointSize = max(size, 1.0);
  vColor = aColor;
  vAlpha = twinkle * uAlphaScale
         * smoothstep(0.0, 0.22, uGrow - aPhase * 0.12)
         * mix(0.52, 1.0, smoothstep(-0.80, 0.75, facing));
}
`;

const PARTICLE_FRAG = `
varying vec3 vColor;
varying float vAlpha;

void main() {
  vec2 q = gl_PointCoord - 0.5;
  float d = length(q) * 2.0;
  if (d > 1.0) discard;

  float core = pow(max(0.0, 1.0 - d), 6.0);
  float halo = pow(max(0.0, 1.0 - d), 1.7) * 0.28;
  float a = (core + halo) * vAlpha;
  if (a < 0.0015) discard;

  gl_FragColor = vec4(vColor * (1.0 + core * 1.05), a);
}
`;

const SNOW_VERT = `
attribute vec3 aBase;
attribute float aSpeed;
attribute float aPhase;
attribute float aSize;

uniform float uTime;
uniform float uPixelRatio;
uniform float uSizeScale;

varying float vAlpha;

void main() {
  float span = 34.0;
  float y = mod(aBase.y - uTime * aSpeed, span);
  vec3 p = vec3(
    aBase.x + sin(uTime * 0.45 + aPhase * 6.28) * 0.9,
    y - 2.0,
    aBase.z + cos(uTime * 0.38 + aPhase * 5.13) * 0.9
  );

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;

  gl_PointSize = max(aSize * uSizeScale * uPixelRatio * (46.0 / max(-mv.z, 1.0)), 1.0);
  vAlpha = (0.30 + 0.45 * aPhase) * (0.55 + 0.45 * sin(uTime * 0.9 + aPhase * 12.0));
}
`;

const SNOW_FRAG = `
varying float vAlpha;
uniform vec3 uColor;

void main() {
  vec2 q = gl_PointCoord - 0.5;
  float d = length(q) * 2.0;
  if (d > 1.0) discard;
  float a = pow(max(0.0, 1.0 - d), 2.4) * vAlpha;
  if (a < 0.002) discard;
  gl_FragColor = vec4(uColor, a);
}
`;

const SKY_VERT = `
attribute float aSize;
attribute float aPhase;
uniform float uTime;
uniform float uPixelRatio;

varying float vAlpha;

void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = max(aSize * uPixelRatio * 2.2, 1.0);
  vAlpha = 0.35 + 0.65 * pow(abs(sin(uTime * 0.35 + aPhase * 25.0)), 3.0);
}
`;

const SKY_FRAG = `
varying float vAlpha;
uniform vec3 uColor;

void main() {
  vec2 q = gl_PointCoord - 0.5;
  float d = length(q) * 2.0;
  if (d > 1.0) discard;
  gl_FragColor = vec4(uColor, pow(max(0.0, 1.0 - d), 3.0) * vAlpha * 0.85);
}
`;

const BURST_VERT = `
attribute vec3 aDir;
attribute float aSpeed;
attribute float aSize;
attribute float aPhase;

uniform float uTime;
uniform vec3 uOrigin;
uniform float uProgress;
uniform float uPixelRatio;
uniform float uActive;
uniform vec3 uColorA;
uniform vec3 uColorB;

varying vec3 vColor;
varying float vAlpha;

void main() {
  float life = clamp(uProgress, 0.0, 1.0);
  float ease = 1.0 - pow(1.0 - life, 2.6);
  vec3 p = uOrigin + aDir * aSpeed * ease * 8.4;
  p.y -= ease * ease * 1.9;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;

  gl_PointSize = max(aSize * uPixelRatio * (62.0 / max(-mv.z, 1.0)) * (1.0 - life * 0.45), 1.0);
  vColor = mix(uColorA, uColorB, aPhase);
  vAlpha = uActive * pow(1.0 - life, 1.25);
}
`;

const BURST_FRAG = PARTICLE_FRAG;

/* ---------------------------- 6. 场景对象构建 ---------------------------- */
let treePoints = null, glowPoints = null, treeGeo = null, treeMat = null, glowMat = null;
let snowPoints = null, snowMat = null, skyPoints = null, skyMat = null;
let starSprite = null, starHalo = null, ambientSprite = null;
let burstPoints = null, burstMat = null;

function buildTree(themeKeyIn, qualityKeyIn) {
  const theme = THEMES[themeKeyIn];
  const quality = QUALITY[qualityKeyIn];
  const count = quality.count;

  if (treeGeo) treeGeo.dispose();
  if (treeMat) treeMat.dispose();
  if (glowMat) glowMat.dispose();

  const attrs = buildAttributes(count, theme);
  treeGeo = new THREE.BufferGeometry();
  treeGeo.setAttribute('position', new THREE.BufferAttribute(attrs.aTree.slice(), 3));
  treeGeo.setAttribute('aTree', new THREE.BufferAttribute(attrs.aTree, 3));
  treeGeo.setAttribute('aNebula', new THREE.BufferAttribute(attrs.aNebula, 3));
  treeGeo.setAttribute('aBirth', new THREE.BufferAttribute(attrs.aBirth, 3));
  treeGeo.setAttribute('aColor', new THREE.BufferAttribute(attrs.aColor, 3));
  treeGeo.setAttribute('aSize', new THREE.BufferAttribute(attrs.aSize, 1));
  treeGeo.setAttribute('aPhase', new THREE.BufferAttribute(attrs.aPhase, 1));
  treeGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 7, 0), 90);

  const baseUniforms = () => ({
    uTime: { value: time },
    uGrow: { value: growProgress },
    uNebula: { value: nebulaMix },
    uPixelRatio: { value: renderer.getPixelRatio() },
    uSizeScale: { value: quality.scale }
  });

  treeMat = new THREE.ShaderMaterial({
    uniforms: Object.assign(baseUniforms(), {
      uPointScale: { value: 1.12 },
      uAlphaScale: { value: 1.35 }
    }),
    vertexShader: PARTICLE_VERT,
    fragmentShader: PARTICLE_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending
  });

  glowMat = new THREE.ShaderMaterial({
    uniforms: Object.assign(baseUniforms(), {
      uPointScale: { value: 4.6 },
      uAlphaScale: { value: 0.06 }
    }),
    vertexShader: PARTICLE_VERT,
    fragmentShader: PARTICLE_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending
  });

  if (treePoints) scene.remove(treePoints);
  if (glowPoints) scene.remove(glowPoints);

  treePoints = new THREE.Points(treeGeo, treeMat);
  treePoints.frustumCulled = false;
  glowPoints = new THREE.Points(treeGeo, glowMat);
  glowPoints.frustumCulled = false;

  scene.add(glowPoints);
  scene.add(treePoints);

  renderer.setClearColor(theme.bg, 1);
  document.documentElement.style.setProperty('--theme-dot', theme.dot);

  if (snowMat) snowMat.uniforms.uColor.value.setRGB(theme.snow[0], theme.snow[1], theme.snow[2]);
  if (skyMat) skyMat.uniforms.uColor.value.setRGB(theme.star[0], theme.star[1], theme.star[2]);
  if (starSprite) starSprite.material.color.setRGB(theme.star[0], theme.star[1], theme.star[2]);
  if (starHalo) starHalo.material.color.setRGB(theme.accent[0], theme.accent[1], theme.accent[2]);
  if (ambientSprite) ambientSprite.material.color.setRGB(theme.accent[0], theme.accent[1], theme.accent[2]);
  if (burstMat) {
    burstMat.uniforms.uColorA.value.setRGB(theme.star[0], theme.star[1], theme.star[2]);
    burstMat.uniforms.uColorB.value.setRGB(theme.accent[0], theme.accent[1], theme.accent[2]);
  }
}

function buildSnow(theme) {
  const count = isMobile ? 520 : 900;
  const geo = new THREE.BufferGeometry();
  const base = new Float32Array(count * 3);
  const speed = new Float32Array(count);
  const phase = new Float32Array(count);
  const size = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    base[i * 3] = (Math.random() - 0.5) * 46;
    base[i * 3 + 1] = Math.random() * 34;
    base[i * 3 + 2] = (Math.random() - 0.5) * 46;
    speed[i] = 0.6 + Math.random() * 1.5;
    phase[i] = Math.random();
    size[i] = 0.7 + Math.random() * 1.9;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(base.slice(), 3));
  geo.setAttribute('aBase', new THREE.BufferAttribute(base, 3));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 12, 0), 80);

  snowMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: renderer.getPixelRatio() },
      uSizeScale: { value: isMobile ? 1.0 : 1.15 },
      uColor: { value: new THREE.Color(theme.snow[0], theme.snow[1], theme.snow[2]) }
    },
    vertexShader: SNOW_VERT,
    fragmentShader: SNOW_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending
  });
  snowPoints = new THREE.Points(geo, snowMat);
  snowPoints.frustumCulled = false;
  scene.add(snowPoints);
}

function buildSky(theme) {
  const count = isMobile ? 1400 : 2600;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const phase = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const u = Math.random() * 2 - 1;
    const phi = Math.acos(u);
    const theta = Math.random() * Math.PI * 2;
    const rad = 95 + Math.random() * 60;
    pos[i * 3] = Math.sin(phi) * Math.cos(theta) * rad;
    pos[i * 3 + 1] = Math.cos(phi) * rad * 0.85 + 12;
    pos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * rad;
    size[i] = 0.5 + Math.random() * 1.6;
    phase[i] = Math.random();
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 300);

  skyMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: renderer.getPixelRatio() },
      uColor: { value: new THREE.Color(theme.star[0], theme.star[1], theme.star[2]) }
    },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending
  });
  skyPoints = new THREE.Points(geo, skyMat);
  skyPoints.frustumCulled = false;
  scene.add(skyPoints);
}

function makeStarTexture() {
  const s = 512;
  const cvs = document.createElement('canvas');
  cvs.width = cvs.height = s;
  const g = cvs.getContext('2d');
  const cx = s / 2, cy = s / 2;

  // 外侧柔光（很淡，只负责"光的气氛"）
  const rg = g.createRadialGradient(cx, cy, 0, cx, cy, s * 0.5);
  rg.addColorStop(0.00, 'rgba(255,236,190,0.10)');
  rg.addColorStop(0.18, 'rgba(255,224,170,0.04)');
  rg.addColorStop(0.45, 'rgba(255,214,160,0.012)');
  rg.addColorStop(1.00, 'rgba(255,200,150,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, s, s);

  // 一根极细的十字星芒（用低透明度避免糊成实心团）
  g.globalCompositeOperation = 'lighter';
  for (let k = 0; k < 2; k++) {
    g.save();
    g.translate(cx, cy);
    g.rotate(k * Math.PI / 2);
    const lg = g.createLinearGradient(-s * 0.48, 0, s * 0.48, 0);
    lg.addColorStop(0.00, 'rgba(255,240,205,0)');
    lg.addColorStop(0.35, 'rgba(255,246,222,0.14)');
    lg.addColorStop(0.50, 'rgba(255,252,240,0.32)');
    lg.addColorStop(0.65, 'rgba(255,246,222,0.14)');
    lg.addColorStop(1.00, 'rgba(255,240,205,0)');
    g.fillStyle = lg;
    g.fillRect(-s * 0.48, -s * 0.0025, s * 0.96, s * 0.005);
    g.restore();
  }

  // 真正的五角星轮廓：外径 R，内径 0.42R，带柔和外发光
  const R = s * 0.255;
  const r = R * 0.31;
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = (i % 2 === 0) ? R : r;
    const ang = -Math.PI / 2 + i * Math.PI / 5;
    const x = cx + Math.cos(ang) * rad;
    const y = cy + Math.sin(ang) * rad;
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.closePath();
  g.shadowColor = 'rgba(255,238,196,0.95)';
  g.shadowBlur = s * 0.038;
  g.fillStyle = 'rgba(255,250,232,1)';
  g.fill();
  g.shadowBlur = 0;

  // 星心热核
  const core = g.createRadialGradient(cx, cy, 0, cx, cy, s * 0.075);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(0.5, 'rgba(255,252,235,0.85)');
  core.addColorStop(1, 'rgba(255,244,205,0)');
  g.fillStyle = core;
  g.beginPath();
  g.arc(cx, cy, s * 0.075, 0, Math.PI * 2);
  g.fill();

  return new THREE.CanvasTexture(cvs);
}

function makeGlowTexture() {
  const s = 256;
  const cvs = document.createElement('canvas');
  cvs.width = cvs.height = s;
  const g = cvs.getContext('2d');
  const rg = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  rg.addColorStop(0.0, 'rgba(255,255,255,0.55)');
  rg.addColorStop(0.3, 'rgba(255,255,255,0.22)');
  rg.addColorStop(0.65, 'rgba(255,255,255,0.06)');
  rg.addColorStop(1.0, 'rgba(255,255,255,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, s, s);
  return new THREE.CanvasTexture(cvs);
}

function buildStar(theme) {
  const tex = makeStarTexture();
  const halo = makeGlowTexture();
  const y = TREE.bottom + TREE.height + 1.9;

  starHalo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: halo,
    color: new THREE.Color(theme.accent[0], theme.accent[1], theme.accent[2]),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    opacity: 0.20
  }));
  starHalo.position.set(0, y, 0);
  starHalo.scale.setScalar(5.6);
  scene.add(starHalo);

  starSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex,
    color: new THREE.Color(Math.min(theme.star[0] * 1.35, 1), Math.min(theme.star[1] * 1.35, 1), Math.min(theme.star[2] * 1.30, 1)),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    opacity: 1.0
  }));
  starSprite.position.set(0, y, 0);
  starSprite.scale.setScalar(5.0);
  scene.add(starSprite);
}

function buildAmbient(theme) {
  const tex = makeGlowTexture();
  ambientSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex,
    color: new THREE.Color(theme.accent[0], theme.accent[1], theme.accent[2]),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    opacity: 0.085
  }));
  ambientSprite.position.set(0, 8.5, -58);
  ambientSprite.scale.set(150, 110, 1);
  scene.add(ambientSprite);
}

function buildBurst(theme) {
  const count = isMobile ? 480 : 950;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const dir = new Float32Array(count * 3);
  const speed = new Float32Array(count);
  const size = new Float32Array(count);
  const phase = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const u = Math.random() * 2 - 1;
    const phi = Math.acos(u);
    const theta = Math.random() * Math.PI * 2;
    dir[i * 3] = Math.sin(phi) * Math.cos(theta);
    dir[i * 3 + 1] = Math.cos(phi) * 0.85 + 0.22;
    dir[i * 3 + 2] = Math.sin(phi) * Math.sin(theta);
    speed[i] = 0.35 + Math.pow(Math.random(), 0.6) * 1.25;
    size[i] = 2.2 + Math.random() * 4.2;
    phase[i] = Math.random();
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 7, 0), 120);

  burstMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOrigin: { value: new THREE.Vector3(0, 7, 0) },
      uProgress: { value: 1 },
      uPixelRatio: { value: renderer.getPixelRatio() },
      uActive: { value: 0 },
      uColorA: { value: new THREE.Color(theme.star[0], theme.star[1], theme.star[2]) },
      uColorB: { value: new THREE.Color(theme.accent[0], theme.accent[1], theme.accent[2]) }
    },
    vertexShader: BURST_VERT,
    fragmentShader: BURST_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending
  });
  burstPoints = new THREE.Points(geo, burstMat);
  burstPoints.frustumCulled = false;
  scene.add(burstPoints);
}

/* ---------------------------- 7. 动画状态 ---------------------------- */
let time = 0;
let growProgress = 0;
let nebulaMix = 0;
let nebulaTarget = 0;
let burstProgress = 1;
let burstActive = 0;
const introStart = performance.now();
const INTRO_MS = 2900;
let introDone = false;

function easeOutCubic(x) { return 1 - Math.pow(1 - x, 3); }
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

/* ---------------------------- 8. 交互 ---------------------------- */
const pointers = new Map();
let dragging = false;
let lastX = 0, lastY = 0;
let downX = 0, downY = 0, downTime = 0;
let pinchStartDist = 0;
let pinchStartRadius = 0;

function pointerDist() {
  const pts = [...pointers.values()];
  if (pts.length < 2) return 0;
  return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
}

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture?.(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) {
    dragging = true;
    lastX = e.clientX; lastY = e.clientY;
    downX = e.clientX; downY = e.clientY; downTime = performance.now();
  } else if (pointers.size === 2) {
    pinchStartDist = pointerDist();
    pinchStartRadius = orbit.radius;
  }
});

canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (pointers.size === 2) {
    const d = pointerDist();
    if (pinchStartDist > 0) {
      orbit.radiusWanted = clamp(pinchStartRadius * (pinchStartDist / Math.max(d, 1)), 13, 62);
    }
    return;
  }

  if (!dragging) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX; lastY = e.clientY;
  orbit.thetaWanted -= dx * 0.0052;
  orbit.phi = clamp(orbit.phi - dy * 0.0042, -0.32, 1.02);
});

function endPointer(e) {
  const wasSingle = pointers.size === 1;
  pointers.delete(e.pointerId);
  if (wasSingle) {
    const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
    const dt = performance.now() - downTime;
    if (moved < 7 && dt < 380) fireBurst(e.clientX, e.clientY);
  }
  if (pointers.size === 0) dragging = false;
  if (pointers.size < 2) pinchStartDist = 0;
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  orbit.radiusWanted = clamp(orbit.radiusWanted * (1 + e.deltaY * 0.0011), 13, 62);
}, { passive: false });

function fireBurst(clientX, clientY) {
  const ndc = new THREE.Vector3(
    (clientX / innerWidth) * 2 - 1,
    -(clientY / innerHeight) * 2 + 1,
    0.5
  ).unproject(camera);
  const dir = ndc.sub(camera.position).normalize();
  const origin = camera.position.clone().add(dir.multiplyScalar(Math.min(orbit.radius * 0.62, 16)));
  burstMat.uniforms.uOrigin.value.copy(origin);
  burstMat.uniforms.uProgress.value = 0;
  burstMat.uniforms.uActive.value = 1;
  burstProgress = 0;
  burstActive = 1;
  playChime();
}

window.addEventListener('resize', onResize);
function onResize() {
  const w = innerWidth, h = innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, QUALITY[qualityKey].dprCap));
  renderer.setSize(w, h, false);
  const pr = renderer.getPixelRatio();
  if (treeMat) treeMat.uniforms.uPixelRatio.value = pr;
  if (glowMat) glowMat.uniforms.uPixelRatio.value = pr;
  if (snowMat) snowMat.uniforms.uPixelRatio.value = pr;
  if (skyMat) skyMat.uniforms.uPixelRatio.value = pr;
  if (burstMat) burstMat.uniforms.uPixelRatio.value = pr;
}

/* ---------------------------- 9. 音乐（Web Audio 合成，无版权音频文件） ---------------------------- */
const AudioEngine = (() => {
  let ctx = null;
  let master = null;
  let playing = false;
  let stopped = false;
  let loopTimer = null;

  const F = {
    C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.00, A4: 440.00, B4: 493.88,
    C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.00, B5: 987.77,
    C3: 130.81, E3: 164.81, G3: 196.00, F3: 174.61, D3: 146.83
  };

  // Jingle Bells（1857，公有领域）。数值单位为 0.5 拍
  const MELODY = [
    ['E4', 1], ['E4', 1], ['E4', 2], ['E4', 1], ['E4', 1], ['E4', 2],
    ['E4', 1], ['G4', 1], ['C4', 1.5], ['D4', 0.5], ['E4', 4],
    ['F4', 1], ['F4', 1], ['F4', 1.5], ['F4', 0.5], ['F4', 1], ['E4', 1], ['E4', 1], ['E4', 0.5], ['E4', 0.5],
    ['E4', 1], ['D4', 1], ['D4', 1], ['E4', 1], ['D4', 2], ['G4', 2],
    ['E4', 1], ['E4', 1], ['E4', 2], ['E4', 1], ['E4', 1], ['E4', 2],
    ['E4', 1], ['G4', 1], ['C4', 1.5], ['D4', 0.5], ['E4', 4],
    ['F4', 1], ['F4', 1], ['F4', 1.5], ['F4', 0.5], ['F4', 1], ['E4', 1], ['E4', 1], ['E4', 0.5], ['E4', 0.5],
    ['G4', 1], ['G4', 1], ['F4', 1], ['D4', 1], ['C4', 4]
  ];

  // 低音铺底：每 4 个单位一个和弦根音
  const BASS = [
    ['C3', 4], ['C3', 4], ['C3', 4], ['G3', 4],
    ['C3', 4], ['C3', 4], ['G3', 4], ['C3', 4],
    ['C3', 4], ['C3', 4], ['G3', 4], ['C3', 4]
  ];

  const BEAT = 0.235; // 一个单位时长（秒）

  function ensureCtx() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.0;
    master.connect(ctx.destination);
    return ctx;
  }

  function bell(at, freq, dur, vol) {
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    osc2.type = 'sine';
    osc2.frequency.value = freq * 2.01;
    const g2 = ctx.createGain();
    g2.gain.value = 0.28;

    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(vol, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(dur * 1.9, 0.22));

    osc.connect(gain);
    osc2.connect(g2);
    g2.connect(gain);
    gain.connect(master);
    osc.start(at);
    osc2.start(at);
    osc.stop(at + Math.max(dur * 2.1, 0.3));
    osc2.stop(at + Math.max(dur * 2.1, 0.3));
  }

  function pad(at, freq, dur, vol) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(vol, at + 0.25);
    gain.gain.linearRampToValueAtTime(0.0001, at + dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(at);
    osc.stop(at + dur + 0.05);
  }

  function scheduleOnce() {
    if (!ctx || stopped) return;
    const t0 = ctx.currentTime + 0.12;

    let t = t0;
    for (const [note, len] of MELODY) {
      const dur = len * BEAT;
      bell(t, F[note] || 440, dur, 0.19);
      t += dur;
    }
    const melodyEnd = t;

    let bt = t0;
    for (const [note, len] of BASS) {
      const dur = len * BEAT;
      pad(bt, F[note] || 130, dur * 1.05, 0.085);
      bt += dur;
    }

    const total = Math.max(melodyEnd, bt) - ctx.currentTime;
    loopTimer = setTimeout(scheduleOnce, Math.max(total, 4) * 1000);
  }

  return {
    get playing() { return playing; },
    toggle() {
      if (!ensureCtx()) return false;
      if (ctx.state === 'suspended') ctx.resume();
      if (playing) {
        playing = false;
        stopped = true;
        clearTimeout(loopTimer);
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.4);
        return false;
      }
      playing = true;
      stopped = false;
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.linearRampToValueAtTime(0.55, ctx.currentTime + 0.8);
      scheduleOnce();
      return true;
    },
    ping() {
      if (!ensureCtx()) return;
      if (ctx.state === 'suspended') ctx.resume();
      bell(ctx.currentTime + 0.01, F.E5, 0.4, 0.10);
    }
  };
})();

let lastPingAt = 0;
function playChime() {
  const now = performance.now();
  if (now - lastPingAt < 130) return;
  lastPingAt = now;
  if (AudioEngine.playing) AudioEngine.ping();
}

/* ---------------------------- 10. 主循环 ---------------------------- */
let lastFrame = performance.now();

function tick(now) {
  const dt = Math.min((now - lastFrame) / 1000, 0.05);
  lastFrame = now;
  time += dt;

  // 开场汇聚
  const introT = clamp((now - introStart) / INTRO_MS, 0, 1);
  if (introT > 0.55) { growProgress = easeOutCubic(clamp((introT - 0.55) / 0.45, 0, 1)); }
  else growProgress = easeOutCubic(clamp(introT / 0.55, 0, 1) * 0.72);

  if (!introDone && introT >= 0.92) {
    introDone = true;
    document.body.classList.add('ready');
    document.getElementById('intro')?.classList.add('hidden');
  }

  // 相机缓动
  if (orbit.autoSpin && !dragging && pointers.size === 0) orbit.thetaWanted += dt * 0.115;
  orbit.theta += (orbit.thetaWanted - orbit.theta) * Math.min(dt * 6.5, 1);
  orbit.radius += (orbit.radiusWanted - orbit.radius) * Math.min(dt * 3.2, 1);

  // 开场时相机推进
  const camPush = 1 - easeOutCubic(introT);
  const savedRadius = orbit.radius;
  orbit.radius = savedRadius + camPush * 10;
  applyCamera();
  orbit.radius = savedRadius;

  // 星云过渡
  nebulaMix += (nebulaTarget - nebulaMix) * Math.min(dt * 1.9, 1);

  const pr = renderer.getPixelRatio();
  if (treeMat) {
    treeMat.uniforms.uTime.value = time;
    treeMat.uniforms.uGrow.value = growProgress;
    treeMat.uniforms.uNebula.value = nebulaMix;
    treeMat.uniforms.uPixelRatio.value = pr;
  }
  if (glowMat) {
    glowMat.uniforms.uTime.value = time;
    glowMat.uniforms.uGrow.value = growProgress;
    glowMat.uniforms.uNebula.value = nebulaMix;
    glowMat.uniforms.uPixelRatio.value = pr;
  }
  if (snowMat) { snowMat.uniforms.uTime.value = time; snowMat.uniforms.uPixelRatio.value = pr; }
  if (skyMat) { skyMat.uniforms.uTime.value = time; skyMat.uniforms.uPixelRatio.value = pr; }

  if (burstActive > 0) {
    burstProgress = Math.min(burstProgress + dt / 2.1, 1);
    burstMat.uniforms.uProgress.value = burstProgress;
    if (burstProgress >= 1) { burstActive = 0; burstMat.uniforms.uActive.value = 0; }
  }

  // 顶星脉动
  if (starSprite) {
    const pulse = 1 + Math.sin(time * 1.6) * 0.07;
    starSprite.scale.setScalar(5.0 * pulse * (0.3 + growProgress * 0.7));
    starSprite.material.opacity = 1.0 * clamp(growProgress * 1.2, 0, 1);
  }
  if (starHalo) {
    const pulse = 1 + Math.sin(time * 1.05 + 1.2) * 0.10;
    starHalo.scale.setScalar(5.6 * pulse * (0.35 + growProgress * 0.65));
    starHalo.material.opacity = 0.20 * clamp(growProgress * 1.2, 0, 1);
  }

  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

/* ---------------------------- 11. UI 绑定 ---------------------------- */
function setupUI() {
  const btnPause = document.getElementById('btn-pause');
  const btnNebula = document.getElementById('btn-nebula');
  const btnMusic = document.getElementById('btn-music');
  const btnShot = document.getElementById('btn-shot');
  const btnFull = document.getElementById('btn-full');
  const btnReset = document.getElementById('btn-reset');
  const btnHide = document.getElementById('btn-hide');
  const btnShow = document.getElementById('btn-show');
  const selectQuality = document.getElementById('select-quality');
  const themeGroup = document.getElementById('theme-group');
  const greeting = document.getElementById('greeting');
  const toolbar = document.getElementById('toolbar');

  /* 暂停 / 旋转 */
  const syncPause = () => {
    btnPause.textContent = orbit.autoSpin ? '暂停' : '旋转';
    btnPause.classList.toggle('active', !orbit.autoSpin);
  };
  btnPause.addEventListener('click', () => { orbit.autoSpin = !orbit.autoSpin; syncPause(); });
  syncPause();

  /* 星云 */
  const syncNebula = () => {
    btnNebula.classList.toggle('active', nebulaTarget > 0.5);
    btnNebula.textContent = nebulaTarget > 0.5 ? '聚成树' : '星云散开';
  };
  btnNebula.addEventListener('click', () => { nebulaTarget = nebulaTarget > 0.5 ? 0 : 1; syncNebula(); });
  syncNebula();

  /* 主题 */
  Object.entries(THEMES).forEach(([key, theme]) => {
    const dot = document.createElement('button');
    dot.className = 'theme-dot';
    dot.type = 'button';
    dot.title = theme.label;
    dot.setAttribute('aria-label', '主题：' + theme.label);
    dot.style.background = theme.dot;
    dot.dataset.theme = key;
    if (key === themeKey) dot.classList.add('active');
    dot.addEventListener('click', () => {
      themeKey = key;
      themeGroup.querySelectorAll('.theme-dot').forEach((el) => el.classList.toggle('active', el.dataset.theme === key));
      buildTree(themeKey, qualityKey);
      // 切换主题时轻微重置生长，形成"重新点亮"的观感
      growProgress = 0.55;
      const restore = () => { if (growProgress < 1) { growProgress = Math.min(1, growProgress + 0.06); requestAnimationFrame(restore); } };
      requestAnimationFrame(restore);
    });
    themeGroup.appendChild(dot);
  });

  /* 画质 */
  selectQuality.value = qualityKey;
  selectQuality.addEventListener('change', () => {
    qualityKey = selectQuality.value;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, QUALITY[qualityKey].dprCap));
    onResize();
    buildTree(themeKey, qualityKey);
  });

  /* 音乐 */
  btnMusic.addEventListener('click', () => {
    const on = AudioEngine.toggle();
    btnMusic.classList.toggle('active', on);
    btnMusic.textContent = on ? '音乐开' : '音乐';
  });

  /* 截图 */
  btnShot.addEventListener('click', () => {
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = 'galaxy-christmas-tree-' + Date.now() + '.png';
    a.click();
  });

  /* 全屏 */
  btnFull.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  });

  /* 重置 */
  btnReset.addEventListener('click', () => {
    orbit.thetaWanted = 0.72;
    orbit.phi = 0.24;
    orbit.radiusWanted = isMobile ? 23.5 : 21.5;
  });

  /* 收起 / 展开工具栏 */
  btnHide?.addEventListener('click', () => {
    toolbar.classList.add('collapsed');
    btnShow.classList.remove('hidden');
  });
  btnShow?.addEventListener('click', () => {
    toolbar.classList.remove('collapsed');
    btnShow.classList.add('hidden');
  });

  /* 祝福语可编辑 */
  const stored = localStorage.getItem('gct.greeting');
  if (stored) greeting.textContent = stored;
  greeting.addEventListener('click', () => {
    if (greeting.isContentEditable) return;
    greeting.contentEditable = 'true';
    greeting.focus();
    const range = document.createRange();
    range.selectNodeContents(greeting);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  });
  greeting.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); greeting.blur(); }
    if (e.key === 'Escape') { greeting.blur(); }
  });
  greeting.addEventListener('blur', () => {
    greeting.contentEditable = 'false';
    const text = greeting.textContent.trim() || 'Merry Christmas';
    greeting.textContent = text;
    localStorage.setItem('gct.greeting', text);
  });

  /* 快捷键 */
  window.addEventListener('keydown', (e) => {
    if (greeting.isContentEditable) return;
    const k = e.key.toLowerCase();
    if (e.code === 'Space') { e.preventDefault(); orbit.autoSpin = !orbit.autoSpin; syncPause(); }
    else if (k === 'x') { nebulaTarget = nebulaTarget > 0.5 ? 0 : 1; syncNebula(); }
    else if (k === 'r') { btnReset.click(); }
    else if (k === 'f') { btnFull.click(); }
    else if (k === 'h') { toolbar.classList.contains('collapsed') ? btnShow.click() : btnHide.click(); }
    else if (k === 'm') { btnMusic.click(); }
  });

  /* 触屏时隐藏键盘提示 */
  if (coarse) document.getElementById('hint')?.classList.add('touch');
}

/* ---------------------------- 12. 启动 ---------------------------- */
function boot() {
  const theme = THEMES[themeKey];
  buildSky(theme);
  buildSnow(theme);
  buildStar(theme);
  buildAmbient(theme);
  buildBurst(theme);
  buildTree(themeKey, qualityKey);
  onResize();
  applyCamera();
  setupUI();

  // 预置一次开场进度
  growProgress = 0;
  requestAnimationFrame(tick);

  // 若用户长时间无交互，intro 遮罩兜底移除
  setTimeout(() => {
    document.getElementById('intro')?.classList.add('hidden');
    document.body.classList.add('ready');
  }, 3600);
}

boot();
