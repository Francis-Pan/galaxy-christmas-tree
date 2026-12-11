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
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !isMobile, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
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

const _lookV = new THREE.Vector3();
const _rightV = new THREE.Vector3();

// 横屏时把主体推到画面右侧，给左侧祝福文案留出位置
function landscapeShift() {
  // 横屏时把树挪到画面右侧，左侧留给祝福语；偏移按当前视野宽度换算，保证不随窗口大小漂移
  const landscape = innerWidth > innerHeight * 1.15 && innerHeight <= 980;
  if (!landscape) return 0;
  const ratio = innerWidth / innerHeight;
  const widen = clamp((ratio - 1.15) / 0.65, 0, 1);          // 越宽偏移越多
  const halfH = Math.tan((camera.fov * Math.PI) / 360) * (orbit.radius || 21.5);
  const halfW = halfH * (camera.aspect || ratio);
  return halfW * (0.20 + 0.20 * widen);
}

function applyCamera() {
  // phi 越大视角越平：接近 1.55 时视线同步下移，可以平视树身与地面
  const drop = clamp((orbit.phi - 0.80) / 0.76, 0, 1);
  const lookY = TARGET.y - drop * 5.0;
  const sp = Math.sin(orbit.phi);
  const r = orbit.radius + drop * 2.0;
  _lookV.set(TARGET.x, lookY, TARGET.z);
  camera.position.set(
    TARGET.x + r * sp * Math.sin(orbit.theta),
    lookY + r * Math.cos(orbit.phi),
    TARGET.z + r * sp * Math.cos(orbit.theta)
  );

  const shift = landscapeShift();
  if (shift > 0.001) {
    _rightV.set(camera.position.z - _lookV.z, 0, -camera.position.x + _lookV.x).normalize();
    _lookV.addScaledVector(_rightV, -shift);
    camera.position.addScaledVector(_rightV, -shift);
  }
  camera.lookAt(_lookV);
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
  const TIERS = 8.5;                                 // 枝叶层数：沿高度做裙摆起伏，轮廓更像真实冷杉
  for (let i = 0; i < treeCount; i++, p++) {
    let t = Math.pow(Math.random(), 0.82);           // 底部略密
    const y = TREE.bottom + t * TREE.height;
    const tier = Math.cos(t * TIERS * Math.PI * 2);
    const radiusMax = TREE.baseRadius * Math.pow(1 - t, 0.93) * (1 + 0.068 * tier);

    // 84% 严格贴螺旋线（形成清晰的灯带轮廓），其余填入锥体内部增加体积感
    const onSpiral = Math.random() < 0.84;
    const ang = onSpiral
      ? t * TREE.turns * Math.PI * 2 + (Math.random() - 0.5) * 0.30
      : Math.random() * Math.PI * 2;
    const r = onSpiral
      ? radiusMax * (0.955 + Math.random() * 0.075)
      : radiusMax * (0.34 + 0.60 * Math.pow(Math.random(), 0.72)); // 内部填充更靠表层，像伸出的枝条

    // 每层边缘的枝尖：略微外挑并轻微下垂
    const isTip = Math.random() < 0.06;
    const rr = isTip ? radiusMax * (1.005 + Math.random() * 0.05) : r;
    const droop = isTip ? -(0.10 + Math.random() * 0.14) : 0;

    aTree[p * 3] = Math.cos(ang) * rr;
    aTree[p * 3 + 1] = y + droop + (Math.random() - 0.5) * 0.10;
    aTree[p * 3 + 2] = Math.sin(ang) * rr;

    const shade = sampleStops(theme.stops, t);
    const tipFade = t > 0.84 ? Math.max(0.12, 1.0 - ((t - 0.84) / 0.16) * 0.88) : 1.0;  // 树尖让位给顶星
    const isBulb = onSpiral && !isTip && Math.random() < 0.030;                          // 灯带上的灯泡
    const isGem = !isBulb && Math.random() < 0.05;                                       // 装饰球
    const dim = (onSpiral ? 1.0 : 0.50) * tipFade * (isBulb ? 1.25 : 1.0);
    const c = isBulb ? theme.star : isGem ? theme.accent : shade;
    aColor[p * 3] = Math.min(c[0] * dim, 1);
    aColor[p * 3 + 1] = Math.min(c[1] * dim, 1);
    aColor[p * 3 + 2] = Math.min(c[2] * dim, 1);
    aSize[p] = isBulb
      ? 3.4 + Math.random() * 2.4
      : isGem ? 2.6 + Math.random() * 2.0
              : (onSpiral ? 0.88 + Math.random() * 1.00 : 0.36 + Math.random() * 0.42);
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
  float span = 38.0;
  float y = mod(aBase.y - uTime * aSpeed, span);

  // 风：缓慢横移 + 每片自己的摆动，形成斜飘的雪
  float wind = uTime * 0.75;
  float wx = mod(aBase.x + wind + sin(uTime * 0.55 + aPhase * 6.28) * 1.6 + 26.0, 52.0) - 26.0;
  float wz = mod(aBase.z + wind * 0.32 + cos(uTime * 0.42 + aPhase * 5.13) * 1.5 + 26.0, 52.0) - 26.0;

  vec3 p = vec3(wx, y - 2.0, wz);

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;

  gl_PointSize = max(aSize * uSizeScale * uPixelRatio * (58.0 / max(-mv.z, 1.0)), 1.2);
  // 近处更实、远处更淡，且自身有轻微明暗呼吸
  float near = clamp(1.0 - (-mv.z - 6.0) / 42.0, 0.22, 1.0);
  vAlpha = (0.34 + 0.42 * aPhase) * near * (0.62 + 0.38 * sin(uTime * 0.9 + aPhase * 12.0));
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
  buildGround(theme);
  buildTrunk(theme);
}

/* --- 地面雪光：平视视角时能看到树根落在雪地上 --- */
let groundMesh = null;
let trunkPoints = null;

function buildGround(theme) {
  if (groundMesh) {
    scene.remove(groundMesh);
    groundMesh.geometry.dispose();
    groundMesh.material.dispose();
  }
  const tex = makeGlowTexture();
  const geo = new THREE.CircleGeometry(15.5, 64);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color: new THREE.Color(
      Math.min(theme.ring[0] * 0.85 + 0.10, 1),
      Math.min(theme.ring[1] * 0.85 + 0.08, 1),
      Math.min(theme.ring[2] * 0.85 + 0.12, 1)
    ),
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  groundMesh = new THREE.Mesh(geo, mat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.y = 0.015;
  scene.add(groundMesh);
}

/* --- 树干：暖色粒子柱，补上树根层次 --- */
function buildTrunk(theme) {
  if (trunkPoints) {
    scene.remove(trunkPoints);
    trunkPoints.geometry.dispose();
    trunkPoints.material.dispose();
  }
  const n = isMobile ? 240 : 460;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const t = Math.pow(Math.random(), 0.65);
    const ang = Math.random() * Math.PI * 2;
    const rr = 0.46 * (1 - t * 0.22) * (0.72 + Math.random() * 0.34);
    pos[i * 3] = Math.cos(ang) * rr;
    pos[i * 3 + 1] = 0.02 + t * 1.85;
    pos[i * 3 + 2] = Math.sin(ang) * rr;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    map: makeGlowTexture(),
    color: new THREE.Color(
      Math.min(0.55 + theme.ring[0] * 0.25, 1),
      0.34 + theme.ring[1] * 0.18,
      Math.min(0.22 + theme.ring[2] * 0.25, 1)
    ),
    size: 0.34,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false
  });
  trunkPoints = new THREE.Points(geo, mat);
  trunkPoints.frustumCulled = false;
  scene.add(trunkPoints);
}

/* ---------------------------- 4.6 流星 ---------------------------- */
const meteors = [];
let meteorReady = false;

function makeStreakTexture() {
  const w = 512;
  const h = 40;
  const cvs = document.createElement('canvas');
  cvs.width = w;
  cvs.height = h;
  const g = cvs.getContext('2d');
  // 纵向中间亮、上下衰减
  const gv = g.createLinearGradient(0, 0, 0, h);
  gv.addColorStop(0.0, 'rgba(255,255,255,0)');
  gv.addColorStop(0.5, 'rgba(255,255,255,1)');
  gv.addColorStop(1.0, 'rgba(255,255,255,0)');
  g.fillStyle = gv;
  g.fillRect(0, 0, w, h);
  // 横向：尾（左）淡 → 头（右）亮
  g.globalCompositeOperation = 'destination-in';
  const gh = g.createLinearGradient(0, 0, w, 0);
  gh.addColorStop(0.00, 'rgba(255,255,255,0)');
  gh.addColorStop(0.45, 'rgba(255,255,255,0.20)');
  gh.addColorStop(0.86, 'rgba(255,255,255,1)');
  gh.addColorStop(1.00, 'rgba(255,255,255,0.35)');
  g.fillStyle = gh;
  g.fillRect(0, 0, w, h);
  return new THREE.CanvasTexture(cvs);
}

function buildMeteors() {
  const streakTex = makeStreakTexture();
  const headTex = makeGlowTexture();
  for (let i = 0; i < 3; i++) {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.translate(-0.5, 0, 0);          // 原点放到右端（头部），尾部向左延伸
    const mat = new THREE.MeshBasicMaterial({
      map: streakTex,
      transparent: true,
      opacity: 0,
      color: 0xffffff,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);

    const head = new THREE.Sprite(new THREE.SpriteMaterial({
      map: headTex,
      transparent: true,
      opacity: 0,
      color: 0xffffff,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false
    }));
    head.visible = false;
    head.scale.setScalar(2.4);
    scene.add(head);

    meteors.push({
      mesh, head,
      active: false,
      t: 0,
      dur: 1.4,
      delay: 1.8 + i * 3.4,
      speed: 70,
      len: 22,
      start: new THREE.Vector3(),
      dir: new THREE.Vector3()
    });
  }
  meteorReady = true;
}

const _mCamDir = new THREE.Vector3();
const _mRight = new THREE.Vector3();
const _mUp = new THREE.Vector3();

function meteorBasis() {
  camera.getWorldDirection(_mCamDir);
  _mRight.crossVectors(_mCamDir, camera.up).normalize();
  _mUp.crossVectors(_mRight, _mCamDir).normalize();
}

function spawnMeteor(m) {
  meteorBasis();
  m.start.copy(camera.position)
    .addScaledVector(_mCamDir, 54)
    .addScaledVector(_mRight, (Math.random() * 2 - 1) * 34)
    .addScaledVector(_mUp, 8 + Math.random() * 20);

  const sign = Math.random() < 0.5 ? -1 : 1;
  m.dir.copy(_mRight).multiplyScalar(sign * (0.72 + Math.random() * 0.22))
    .addScaledVector(_mUp, -(0.48 + Math.random() * 0.34))
    .normalize();

  m.speed = 44 + Math.random() * 30;
  m.len = 14 + Math.random() * 13;
  m.dur = 1.15 + Math.random() * 0.85;
  m.t = 0;
  m.active = true;
  m.mesh.visible = true;
  m.head.visible = true;
}

function updateMeteors(dt) {
  if (!meteorReady) return;
  let basisDone = false;
  for (const m of meteors) {
    if (!m.active) {
      m.delay -= dt;
      if (m.delay <= 0) { spawnMeteor(m); basisDone = false; }
      else continue;
    }
    if (!m.active) continue;

    m.t += dt;
    const p = m.t / m.dur;
    if (p >= 1) {
      m.active = false;
      m.mesh.visible = false;
      m.head.visible = false;
      m.delay = 3.0 + Math.random() * 8.5;
      continue;
    }

    const dist = m.speed * m.t;
    const fade = Math.sin(p * Math.PI);

    if (!basisDone) { meteorBasis(); basisDone = true; }

    m.head.position.copy(m.start).addScaledVector(m.dir, dist);
    m.head.material.opacity = fade * 1.0;
    m.head.scale.setScalar(2.6 + 2.2 * fade);

    m.mesh.position.copy(m.head.position);
    m.mesh.quaternion.copy(camera.quaternion);
    const sx = m.dir.dot(_mRight);
    const sy = m.dir.dot(_mUp);
    m.mesh.rotateZ(Math.atan2(sy, sx));
    m.mesh.scale.set(m.len * (0.55 + 0.45 * fade), 1.5 + 1.1 * fade, 1);
    m.mesh.material.opacity = fade * 0.95;
  }
}

/* ---------------------------- 4.7 照片挂件 ---------------------------- */
const PHOTO_KEY = 'gct.photos';
const PHOTO_MAX = 8;
let photos = [];
let ornamentGroup = null;
const ornamentItems = [];
const _ornLook = new THREE.Vector3();

function loadPhotos() {
  try {
    const raw = localStorage.getItem(PHOTO_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((v) => typeof v === 'string').slice(0, PHOTO_MAX) : [];
  } catch (err) {
    return [];
  }
}

function savePhotos() {
  try {
    localStorage.setItem(PHOTO_KEY, JSON.stringify(photos));
    return true;
  } catch (err) {
    toast('照片太多，浏览器存储已满，请删掉几张再试');
    return false;
  }
}

function makePolaroidTexture(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const W = 420;
      const H = 530;
      const pad = 22;
      const imgH = 420;
      const cv = document.createElement('canvas');
      cv.width = W;
      cv.height = H;
      const g = cv.getContext('2d');
      const bg = g.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#fdfaf5');
      bg.addColorStop(1, '#ece1d6');
      g.fillStyle = bg;
      g.fillRect(0, 0, W, H);

      const iw = img.naturalWidth || 1;
      const ih = img.naturalHeight || 1;
      const sc = Math.max((W - pad * 2) / iw, imgH / ih);
      const dw = iw * sc;
      const dh = ih * sc;
      g.save();
      g.beginPath();
      g.rect(pad, pad, W - pad * 2, imgH);
      g.clip();
      g.drawImage(img, pad + (W - pad * 2 - dw) / 2, pad + (imgH - dh) / 2, dw, dh);
      g.restore();

      g.fillStyle = 'rgba(126, 98, 122, 0.55)';
      g.font = '22px -apple-system, "PingFang SC", sans-serif';
      g.textAlign = 'center';
      g.fillText('Merry Christmas', W / 2, H - 34);
      resolve(new THREE.CanvasTexture(cv));
    };
    img.onerror = () => reject(new Error('图片解码失败'));
    img.src = src;
  });
}

function clearOrnaments() {
  for (const it of ornamentItems) {
    if (it.mesh.geometry) it.mesh.geometry.dispose();
    if (it.mesh.material) {
      if (it.mesh.material.map) it.mesh.material.map.dispose();
      it.mesh.material.dispose();
    }
    if (it.halo) {
      it.halo.material.dispose();
    }
  }
  ornamentItems.length = 0;
  if (ornamentGroup) {
    scene.remove(ornamentGroup);
    ornamentGroup = null;
  }
}

async function buildOrnaments() {
  clearOrnaments();
  if (!photos.length) return;
  ornamentGroup = new THREE.Group();
  scene.add(ornamentGroup);

  const theme = THEMES[themeKey];
  const glowTex = makeGlowTexture();
  const lineMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.18,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false
  });

  const n = photos.length;
  for (let i = 0; i < n; i++) {
    let tex;
    try {
      tex = await makePolaroidTexture(photos[i]);
    } catch (err) {
      continue;
    }
    const t = n === 1 ? 0.42 : 0.13 + (i / Math.max(n - 1, 1)) * 0.67;
    const y = TREE.bottom + t * TREE.height;
    const radiusMax = TREE.baseRadius * Math.pow(1 - t, 0.93);
    const ang = 0.85 + i * ((Math.PI * 2) / Math.max(n, 3)) * 1.06;
    const r = radiusMax * 1.10 + 0.6;

    const size = clamp(1.42 - t * 0.52, 0.86, 1.5);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size * 1.26),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
    );
    mesh.position.set(Math.cos(ang) * r, y, Math.sin(ang) * r);
    mesh.frustumCulled = false;

    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex,
      color: new THREE.Color(theme.accent[0], theme.accent[1], theme.accent[2]),
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false
    }));
    halo.position.copy(mesh.position);
    halo.scale.setScalar(size * 2.6);
    halo.frustumCulled = false;

    const ax = Math.cos(ang) * Math.max(0.25, radiusMax * 0.45);
    const az = Math.sin(ang) * Math.max(0.25, radiusMax * 0.45);
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(ax, y + size * 1.0, az),
      new THREE.Vector3(mesh.position.x, mesh.position.y + size * 0.63, mesh.position.z)
    ]);
    const line = new THREE.Line(lineGeo, lineMat);

    ornamentGroup.add(mesh);
    ornamentGroup.add(halo);
    ornamentGroup.add(line);
    ornamentItems.push({ mesh, halo, baseY: y, phase: Math.random() * Math.PI * 2 });
  }
}

function updateOrnaments() {
  if (!ornamentItems.length) return;
  for (const it of ornamentItems) {
    // 只绕 Y 轴朝向相机，保持挂在树上的纵向观感
    _ornLook.set(camera.position.x, it.mesh.position.y, camera.position.z);
    it.mesh.lookAt(_ornLook);
    it.mesh.rotateZ(Math.sin(time * 1.05 + it.phase) * 0.045);
    const bob = Math.sin(time * 0.9 + it.phase) * 0.055;
    it.mesh.position.y = it.baseY + bob;
    it.halo.position.y = it.mesh.position.y;
  }
}

function readImageFile(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 720;
        const sc = Math.min(1, max / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.naturalWidth * sc));
        cv.height = Math.max(1, Math.round(img.naturalHeight * sc));
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        resolve(cv.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('decode'));
      img.src = fr.result;
    };
    fr.onerror = () => reject(new Error('read'));
    fr.readAsDataURL(file);
  });
}

function buildSnow(theme) {
  const count = isMobile ? 760 : 1300;
  const geo = new THREE.BufferGeometry();
  const base = new Float32Array(count * 3);
  const speed = new Float32Array(count);
  const phase = new Float32Array(count);
  const size = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    // 一半雪片落在树附近（近景更密），另一半铺满全场
    const near = i % 2 === 0;
    const spreadXZ = near ? 26 : 52;
    base[i * 3] = (Math.random() - 0.5) * spreadXZ;
    base[i * 3 + 1] = Math.random() * 38;
    base[i * 3 + 2] = (Math.random() - 0.5) * spreadXZ;
    speed[i] = 0.75 + Math.random() * 1.7;
    phase[i] = Math.random();
    // 少量"近景大雪片"打起视觉节奏，其余为细雪
    if (i % 17 === 0) size[i] = 3.0 + Math.random() * 1.8;
    else size[i] = 0.8 + Math.random() * 1.9;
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
      uSizeScale: { value: isMobile ? 1.05 : 1.3 },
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
  orbit.phi = clamp(orbit.phi - dy * 0.0042, -0.24, 1.56); // 放开到接近平视地面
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
const TRACKS = [
  {
    name: 'Jingle Bells',
    beat: 0.235,
    melody: [
      ['E4', 1], ['E4', 1], ['E4', 2], ['E4', 1], ['E4', 1], ['E4', 2],
      ['E4', 1], ['G4', 1], ['C4', 1.5], ['D4', 0.5], ['E4', 4],
      ['F4', 1], ['F4', 1], ['F4', 1.5], ['F4', 0.5], ['F4', 1], ['E4', 1], ['E4', 1], ['E4', 0.5], ['E4', 0.5],
      ['E4', 1], ['D4', 1], ['D4', 1], ['E4', 1], ['D4', 2], ['G4', 2],
      ['E4', 1], ['E4', 1], ['E4', 2], ['E4', 1], ['E4', 1], ['E4', 2],
      ['E4', 1], ['G4', 1], ['C4', 1.5], ['D4', 0.5], ['E4', 4],
      ['F4', 1], ['F4', 1], ['F4', 1.5], ['F4', 0.5], ['F4', 1], ['E4', 1], ['E4', 1], ['E4', 0.5], ['E4', 0.5],
      ['G4', 1], ['G4', 1], ['F4', 1], ['D4', 1], ['C4', 4]
    ],
    bass: [
      ['C3', 4], ['C3', 4], ['C3', 4], ['G3', 4],
      ['C3', 4], ['C3', 4], ['G3', 4], ['C3', 4],
      ['C3', 4], ['C3', 4], ['G3', 4], ['C3', 4]
    ]
  },
  {
    name: 'We Wish You a Merry Christmas',
    beat: 0.255,
    melody: [
      ['G4', 1], ['C5', 2], ['C5', 1], ['C5', 2], ['D5', 1], ['C5', 1], ['B4', 1], ['A4', 2], ['A4', 1],
      ['D5', 2], ['D5', 1], ['D5', 1], ['E5', 2], ['D5', 1], ['C5', 1], ['B4', 1], ['G4', 2], ['G4', 1],
      ['G4', 1], ['C5', 2], ['C5', 1], ['C5', 2], ['D5', 1], ['C5', 1], ['B4', 1], ['A4', 2], ['A4', 1],
      ['D5', 2], ['D5', 1], ['D5', 1], ['E5', 2], ['D5', 1], ['C5', 1], ['B4', 1], ['G4', 2], ['G4', 1],
      ['C5', 2], ['C5', 1], ['B4', 2], ['B4', 1], ['A4', 2], ['A4', 1],
      ['G4', 1], ['A4', 1], ['B4', 1], ['C5', 3],
      ['G4', 1], ['C5', 2], ['C5', 1], ['C5', 2], ['D5', 1], ['C5', 1], ['B4', 1], ['A4', 2], ['A4', 1],
      ['D5', 2], ['D5', 1], ['D5', 1], ['E5', 2], ['D5', 1], ['C5', 1], ['B4', 1], ['G4', 2], ['G4', 1],
      ['C5', 3], ['E5', 3], ['C5', 2], ['B4', 1], ['A4', 1], ['G4', 1], ['C5', 2], ['B4', 1], ['A4', 1], ['G4', 4]
    ],
    bass: [
      ['C3', 6], ['C3', 6], ['G3', 6], ['C3', 6],
      ['C3', 6], ['C3', 6], ['G3', 6], ['C3', 6],
      ['F3', 6], ['G3', 6], ['C3', 6], ['G3', 6],
      ['C3', 6], ['C3', 6], ['F3', 4], ['G3', 4], ['C3', 6]
    ]
  },
  {
    name: 'Silent Night',
    beat: 0.33,
    melody: [
      ['G4', 3], ['A4', 1], ['G4', 2], ['E4', 3], ['G4', 3], ['A4', 1], ['G4', 2], ['E4', 3],
      ['D5', 3], ['D5', 2], ['B4', 3], ['C5', 4],
      ['C5', 3], ['G4', 2], ['A4', 1], ['A4', 2], ['C5', 1], ['B4', 2], ['A4', 3],
      ['G4', 3], ['A4', 1], ['G4', 2], ['E4', 3],
      ['A4', 3], ['A4', 2], ['C5', 1], ['B4', 2], ['A4', 3], ['G4', 3], ['A4', 1], ['G4', 2], ['E4', 3],
      ['D5', 3], ['D5', 2], ['F5', 1], ['D5', 2], ['B4', 3], ['C5', 3], ['E5', 2], ['C5', 1],
      ['G4', 3], ['E4', 2], ['G4', 1], ['G4', 5]
    ],
    bass: [
      ['G3', 9], ['C3', 9], ['G3', 9], ['C3', 9],
      ['F3', 9], ['C3', 9], ['G3', 9], ['C3', 9],
      ['G3', 9], ['C3', 9], ['G3', 9], ['C3', 12]
    ]
  },
  {
    name: 'Deck the Halls',
    beat: 0.245,
    melody: [
      ['G4', 1], ['F4', 1], ['G4', 1], ['A4', 1], ['G4', 1], ['F4', 1], ['E4', 1], ['D4', 2],
      ['D4', 1], ['E4', 1], ['F4', 1], ['G4', 1], ['A4', 1], ['B4', 1], ['A4', 2],
      ['A4', 1], ['B4', 1], ['C5', 1], ['D5', 1], ['C5', 1], ['B4', 1], ['A4', 1], ['G4', 2],
      ['D5', 1], ['D5', 1], ['C5', 1], ['B4', 1], ['A4', 1], ['G4', 1], ['A4', 1], ['G4', 2], ['G4', 2],
      ['G4', 1], ['F4', 1], ['G4', 1], ['A4', 1], ['G4', 1], ['F4', 1], ['E4', 1], ['D4', 2],
      ['D4', 1], ['E4', 1], ['F4', 1], ['G4', 1], ['A4', 1], ['B4', 1], ['A4', 2],
      ['A4', 1], ['B4', 1], ['C5', 1], ['D5', 1], ['C5', 1], ['B4', 1], ['A4', 1], ['G4', 2],
      ['D5', 1], ['D5', 1], ['C5', 1], ['B4', 1], ['A4', 1], ['G4', 1], ['A4', 1], ['G4', 4]
    ],
    bass: [
      ['G3', 5], ['C3', 4], ['D3', 4], ['G3', 5],
      ['G3', 5], ['C3', 4], ['D3', 4], ['G3', 5]
    ]
  }
];

const AudioEngine = (() => {
  let ctx = null;
  let master = null;
  let session = null;
  let playing = false;
  let stopped = false;
  let loopTimer = null;
  let idx = 0;

  const F = {
    C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.00, A4: 440.00, B4: 493.88,
    C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.00, B5: 987.77,
    C3: 130.81, E3: 164.81, G3: 196.00, F3: 174.61, D3: 146.83
  };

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

  // 每次播放/切歌都换一条独立通道，切歌时旧旋律快速淡出，不会糊在一起
  function newSession() {
    if (!ctx) return null;
    if (session) {
      const old = session;
      try {
        old.gain.cancelScheduledValues(ctx.currentTime);
        old.gain.setValueAtTime(old.gain.value, ctx.currentTime);
        old.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.3);
      } catch (err) { /* 忽略 */ }
      setTimeout(() => { try { old.disconnect(); } catch (err) { /* 忽略 */ } }, 900);
    }
    session = ctx.createGain();
    session.gain.value = 1;
    session.connect(master);
    return session;
  }

  function bell(at, freq, dur, vol) {
    const out = session || master;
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
    gain.connect(out);
    osc.start(at);
    osc2.start(at);
    osc.stop(at + Math.max(dur * 2.1, 0.3));
    osc2.stop(at + Math.max(dur * 2.1, 0.3));
  }

  function pad(at, freq, dur, vol) {
    const out = session || master;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(vol, at + 0.25);
    gain.gain.linearRampToValueAtTime(0.0001, at + dur);
    osc.connect(gain);
    gain.connect(out);
    osc.start(at);
    osc.stop(at + dur + 0.05);
  }

  function scheduleOnce() {
    if (!ctx || stopped) return;
    const track = TRACKS[idx];
    const t0 = ctx.currentTime + 0.12;

    let t = t0;
    for (const [note, len] of track.melody) {
      const dur = len * track.beat;
      bell(t, F[note] || 440, dur, 0.19);
      t += dur;
    }
    const melodyEnd = t;

    let bt = t0;
    if (track.bass) {
      for (const [note, len] of track.bass) {
        const dur = len * track.beat;
        pad(bt, F[note] || 130, dur * 1.05, 0.085);
        bt += dur;
      }
    }

    const total = Math.max(melodyEnd, bt) - ctx.currentTime;
    loopTimer = setTimeout(scheduleOnce, Math.max(total + 0.9, 5) * 1000);
  }

  function restart() {
    clearTimeout(loopTimer);
    if (!ctx || !playing) return;
    newSession();
    scheduleOnce();
  }

  return {
    get playing() { return playing; },
    get title() { return TRACKS[idx].name; },
    get index() { return idx; },
    get total() { return TRACKS.length; },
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
      newSession();
      scheduleOnce();
      return true;
    },
    next() {
      idx = (idx + 1) % TRACKS.length;
      restart();
      return TRACKS[idx].name;
    },
    ping() {
      if (!ensureCtx()) return;
      if (ctx.state === 'suspended') ctx.resume();
      const out = session || master;
      const g = ctx.createGain();
      g.gain.value = 1;
      g.connect(out);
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

  updateMeteors(dt);
  updateOrnaments();

  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

/* ---------------------------- 10.9 提示 / 面板 / 海报 ---------------------------- */
let toastTimer = null;
function toast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2000);
}

function openSheet(id) {
  document.querySelectorAll('.sheet.show').forEach((el) => { if (el.id !== id) el.classList.remove('show'); });
  document.getElementById(id)?.classList.add('show');
}

function closeSheet(id) {
  document.getElementById(id)?.classList.remove('show');
}

function wrapCanvasText(ctx, text, maxWidth) {
  const out = [];
  const paragraphs = String(text).split('\n');
  for (const para of paragraphs) {
    if (!para) { out.push(''); continue; }
    let line = '';
    for (const ch of para) {
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line) {
        out.push(line);
        line = ch;
      } else {
        line = test;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

function buildPoster() {
  const W = 1080;
  const H = 1440;
  const theme = THEMES[themeKey];

  renderer.render(scene, camera);
  const src = renderer.domElement;

  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');

  g.fillStyle = '#05030a';
  g.fillRect(0, 0, W, H);

  const sw = src.width || 1;
  const sh = src.height || 1;
  const sc = Math.max(W / sw, H / sh);
  g.drawImage(src, (W - sw * sc) / 2, (H - sh * sc) / 2, sw * sc, sh * sc);

  // 顶部/底部渐变 + 暗角
  const topGrad = g.createLinearGradient(0, 0, 0, H * 0.42);
  topGrad.addColorStop(0, 'rgba(4,2,10,0.72)');
  topGrad.addColorStop(1, 'rgba(4,2,10,0)');
  g.fillStyle = topGrad;
  g.fillRect(0, 0, W, H * 0.42);

  const botGrad = g.createLinearGradient(0, H * 0.55, 0, H);
  botGrad.addColorStop(0, 'rgba(4,2,10,0)');
  botGrad.addColorStop(1, 'rgba(4,2,10,0.86)');
  g.fillStyle = botGrad;
  g.fillRect(0, H * 0.55, W, H * 0.45);

  const vg = g.createRadialGradient(W / 2, H * 0.44, H * 0.20, W / 2, H * 0.44, H * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.52)');
  g.fillStyle = vg;
  g.fillRect(0, 0, W, H);

  // 顶部小字
  g.textAlign = 'center';
  g.fillStyle = 'rgba(255,255,255,0.62)';
  g.font = '600 28px -apple-system, "PingFang SC", "Helvetica Neue", sans-serif';
  g.fillText('GALAXY  CHRISTMAS  TREE', W / 2, 108);

  // 祝福语
  const gr = document.getElementById('greeting');
  const text = ((gr?.textContent || '') || 'Merry Christmas').trim();
  g.font = '700 78px -apple-system, "PingFang SC", "Helvetica Neue", sans-serif';
  const lines = wrapCanvasText(g, text, W - 200).slice(0, 4);
  const lineH = 100;
  let y = H - 250 - (lines.length - 1) * lineH;
  g.shadowColor = 'rgba(255,170,220,0.9)';
  g.shadowBlur = 42;
  g.fillStyle = '#ffffff';
  for (const ln of lines) {
    g.fillText(ln, W / 2, y);
    y += lineH;
  }
  g.shadowBlur = 0;

  // 底部标识
  const d = new Date();
  const stamp = d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + String(d.getDate()).padStart(2, '0');
  g.font = '500 26px -apple-system, "PingFang SC", "Helvetica Neue", sans-serif';
  g.fillStyle = 'rgba(255,255,255,0.72)';
  g.fillText('DIY 星河圣诞树 · ' + stamp + ' · ' + theme.label, W / 2, H - 118);
  g.font = '400 22px -apple-system, "PingFang SC", "Helvetica Neue", sans-serif';
  g.fillStyle = 'rgba(255,255,255,0.38)';
  g.fillText('francis-pan.github.io/galaxy-christmas-tree', W / 2, H - 70);

  return cv;
}

function exportPoster() {
  toast('正在生成海报…');
  setTimeout(() => {
    let cv;
    try {
      cv = buildPoster();
    } catch (err) {
      toast('海报生成失败，请重试');
      return;
    }
    const fileName = 'galaxy-christmas-tree-poster-' + Date.now() + '.png';
    cv.toBlob((blob) => {
      if (!blob) { toast('海报生成失败，请重试'); return; }
      const file = new File([blob], fileName, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: '星河圣诞树', text: '我的 DIY 星河圣诞树' })
          .then(() => toast('海报已发出'))
          .catch(() => downloadBlob(blob, fileName));
        return;
      }
      downloadBlob(blob, fileName);
      toast('海报已保存，可在相册/下载中查看');
    }, 'image/png', 0.95);
  }, 60);
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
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
  const btnTrack = document.getElementById('btn-track');
  const syncTrack = () => {
    if (!btnTrack) return;
    const total = AudioEngine.total || TRACKS.length;
    const idx = (AudioEngine.index || 0) + 1;
    btnTrack.textContent = '曲目 ' + idx + '/' + total;
    btnTrack.title = '当前：' + (AudioEngine.title || TRACKS[0].name) + '（N 切换）';
  };
  btnMusic.addEventListener('click', () => {
    const on = AudioEngine.toggle();
    btnMusic.classList.toggle('active', on);
    btnMusic.textContent = on ? '音乐开' : '音乐';
    syncTrack();
    if (on) toast('正在播放：' + AudioEngine.title);
  });
  btnTrack?.addEventListener('click', () => {
    const name = AudioEngine.next();
    syncTrack();
    toast('已切到：' + name);
  });
  syncTrack();

  /* 祝福编辑面板 */
  const btnGreeting = document.getElementById('btn-greeting');
  const sheetGreeting = document.getElementById('sheet-greeting');
  const greetingInput = document.getElementById('greeting-input');
  const presetRow = document.getElementById('preset-row');
  const GREETING_PRESETS = ['Merry Christmas', '圣诞快乐', '愿星河长明', '平安喜乐 · 得偿所愿', 'Happy New Year', '愿你被世界温柔以待'];

  const applyGreeting = (text) => {
    const val = (text || '').trim() || 'Merry Christmas';
    greeting.textContent = val;
    try { localStorage.setItem('gct.greeting', val); } catch (err) {}
  };

  btnGreeting?.addEventListener('click', () => {
    greetingInput.value = greeting.textContent.trim() || 'Merry Christmas';
    openSheet('sheet-greeting');
    setTimeout(() => greetingInput.focus(), 120);
  });
  document.getElementById('greeting-cancel')?.addEventListener('click', () => closeSheet('sheet-greeting'));
  document.getElementById('greeting-save')?.addEventListener('click', () => {
    applyGreeting(greetingInput.value);
    closeSheet('sheet-greeting');
    toast('祝福已更新');
  });
  greetingInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      applyGreeting(greetingInput.value);
      closeSheet('sheet-greeting');
      toast('祝福已更新');
    }
  });
  if (presetRow) {
    GREETING_PRESETS.forEach((p) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'preset-chip';
      chip.textContent = p;
      chip.addEventListener('click', () => { greetingInput.value = p; });
      presetRow.appendChild(chip);
    });
  }

  /* 照片挂件面板 */
  const btnPhoto = document.getElementById('btn-photo');
  const btnPoster = document.getElementById('btn-poster');
  const sheetPhoto = document.getElementById('sheet-photo');
  const photoGrid = document.getElementById('photo-grid');
  const photoEmpty = document.getElementById('photo-empty');
  const photoInput = document.getElementById('photo-input');

  const renderPhotoGrid = () => {
    if (!photoGrid) return;
    photoGrid.innerHTML = '';
    photos.forEach((src, i) => {
      const cell = document.createElement('div');
      cell.className = 'photo-cell';
      const img = document.createElement('img');
      img.src = src;
      img.alt = '照片挂件 ' + (i + 1);
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'photo-del';
      del.textContent = '×';
      del.title = '移除这张照片';
      del.addEventListener('click', () => {
        photos.splice(i, 1);
        savePhotos();
        renderPhotoGrid();
        buildOrnaments().catch(() => {});
      });
      cell.appendChild(img);
      cell.appendChild(del);
      photoGrid.appendChild(cell);
    });
    if (photoEmpty) photoEmpty.classList.toggle('hidden', photos.length > 0);
  };

  btnPhoto?.addEventListener('click', () => {
    renderPhotoGrid();
    openSheet('sheet-photo');
  });
  document.getElementById('photo-close')?.addEventListener('click', () => closeSheet('sheet-photo'));
  document.getElementById('photo-add')?.addEventListener('click', () => photoInput?.click());
  document.getElementById('photo-clear')?.addEventListener('click', () => {
    if (!photos.length) return;
    photos = [];
    savePhotos();
    renderPhotoGrid();
    buildOrnaments().catch(() => {});
    toast('照片挂件已清空');
  });
  photoInput?.addEventListener('change', async () => {
    const files = Array.from(photoInput.files || []);
    photoInput.value = '';
    if (!files.length) return;
    let added = 0;
    let failed = 0;
    for (const f of files) {
      if (photos.length >= PHOTO_MAX) { toast('最多 ' + PHOTO_MAX + ' 张，多的请先删掉'); break; }
      try {
        const data = await readImageFile(f);
        photos.push(data);
        added++;
      } catch (err) {
        failed++;
      }
    }
    if (added) {
      savePhotos();
      renderPhotoGrid();
      buildOrnaments().catch(() => {});
      closeSheet('sheet-photo');
      toast('已添加 ' + added + ' 张照片挂件');
    }
    if (failed) toast(failed + ' 张照片无法读取（HEIC 等格式请先转成 JPG）');
  });

  /* 海报 */
  btnPoster?.addEventListener('click', exportPoster);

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
    else if (k === 'n') { btnTrack?.click(); }
    else if (k === 'p') { exportPoster(); }
  });

  /* 点击面板遮罩关闭 */
  document.querySelectorAll('.sheet').forEach((el) => {
    el.addEventListener('click', (e) => { if (e.target === el) el.classList.remove('show'); });
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') document.querySelectorAll('.sheet.show').forEach((el) => el.classList.remove('show'));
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
  buildMeteors();
  photos = loadPhotos();
  onResize();
  applyCamera();
  setupUI();
  buildOrnaments().catch(() => {});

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
