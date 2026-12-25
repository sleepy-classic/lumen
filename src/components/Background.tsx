import { useEffect, useRef } from 'react';
import { getDesignArea, subscribeDesign } from '../lib/design';
import { player } from '../lib/player';

/* Lumen Prism backdrop. One canvas, one loop. A fragment shader draws a
   raymarched-by-proxy glass scene: bent refraction through four rounded glass
   forms, chromatic dispersion, Fresnel rim light, moving volume beams and
   drifting dust. Colours follow the current artwork palette, energy follows
   the player analyser, scroll and tilt move depth layers, and quality drops
   automatically on slow frames. It pauses when hidden and never blocks LCP. */

const VERT = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uPointer;
uniform float uScroll;
uniform vec4 uEnergy;
uniform float uPulse;
uniform vec3 uPalA;
uniform vec3 uPalB;
uniform vec3 uPalC;
uniform vec3 uPalD;
uniform vec3 uBg;
uniform float uLight;
uniform float uQuality;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

/* Layered backdrop: ink/paper wash, four parallax light pools, two volumetric
   cone beams, caustic ripples and (on higher tiers) drifting dust motes. */
vec3 backdrop(vec2 p, float t, float aspect) {
  float en = uEnergy.x + uPulse * 0.35;
  vec3 col = mix(uBg, uBg + uPalB * 0.10 + vec3(0.012), smoothstep(-0.55, 0.55, p.y));
  col += uPalA * 0.05 * smoothstep(0.28, 0.9, p.y + 0.15 * sin(p.x * 4.0 + t * 0.2));

  vec2 c1 = vec2(-aspect * 0.42 + 0.06 * sin(t * 0.17), 0.22 + 0.07 * cos(t * 0.13));
  vec2 c2 = vec2( aspect * 0.40 + 0.07 * cos(t * 0.11), 0.58 + 0.06 * sin(t * 0.19));
  vec2 c3 = vec2( aspect * 0.22 + 0.09 * sin(t * 0.09 + 2.0), -0.22 + 0.06 * cos(t * 0.14));
  vec2 c4 = vec2(-aspect * 0.30 + 0.07 * cos(t * 0.12 + 4.0), -0.32 + 0.06 * sin(t * 0.16));
  float g1 = exp(-dot(p - c1, p - c1) * 5.0);
  float g2 = exp(-dot(p - c2, p - c2) * 4.2);
  float g3 = exp(-dot(p - c3, p - c3) * 7.0);
  float g4 = exp(-dot(p - c4, p - c4) * 8.0);
  float glow = mix(0.36, 0.15, uLight);
  col += uPalA * g1 * glow * (0.75 + en * 0.75);
  col += uPalB * g2 * glow * (0.68 + en * 0.8);
  col += uPalC * g3 * glow * (0.50 + uEnergy.w * 0.7);
  col += uPalD * g4 * glow * (0.40 + en * 0.5);

  vec2 src = vec2(aspect * 0.5, -0.62);
  vec2 d = p - src;
  float r = length(d);
  float ang = atan(d.x, -d.y);
  float sweep = 0.26 * sin(t * 0.12) + 0.08 * sin(t * 0.27);
  float b1 = pow(max(0.0, cos((ang - sweep) * 9.0)), 16.0);
  float b2 = pow(max(0.0, cos((ang + 0.32 - sweep * 0.6) * 6.0 + 1.3)), 22.0);
  float beamFall = exp(-r * 1.45);
  col += mix(uPalC, uPalA, 0.45) * b1 * beamFall * mix(0.52, 0.17, uLight) * (0.7 + uEnergy.z * 0.9 + uPulse * 0.6);
  col += uPalB * b2 * beamFall * mix(0.46, 0.13, uLight) * (0.6 + uEnergy.y * 0.8);

  float rip = sin(p.x * 22.0 + p.y * 10.0 + t * 0.9 + sin(p.y * 9.0 - t * 0.5) * 2.0);
  float rip2 = sin(p.y * 26.0 - p.x * 6.0 - t * 0.7);
  col += (uPalB * 0.6 + uPalC * 0.4) * 0.018 * smoothstep(0.2, 1.0, rip * rip2) * (0.5 + en);

  if (uQuality < 1.5) {
    vec2 gp = p * 34.0;
    vec2 id = floor(gp);
    float h = hash21(id);
    if (h > 0.955) {
      vec2 o = fract(gp) - 0.5;
      float tw = 0.5 + 0.5 * sin(t * 1.6 + h * 41.0);
      col += mix(uPalC, vec3(1.0), 0.55) * smoothstep(0.18, 0.0, length(o + vec2(sin(t + h * 10.0) * 0.12, cos(t * 0.7 + h * 8.0) * 0.12))) * tw * mix(0.65, 0.24, uLight);
    }
  }
  return col;
}

/* One glass form: rounded box SDF -> domed surface normal, bent backdrop
   refraction with chromatic split, environment reflection, Fresnel rim,
   hard specular glint, bright refractive rim and a soft caustic outside. */
vec4 glassForm(vec2 p, vec2 c, vec2 hs, float rad, float ang, float aspect, float t, float seed) {
  vec2 q = rot(-ang) * (p - c);
  float d = sdRoundBox(q, hs, rad);

  vec3 caust = (uPalA * 0.6 + uPalC * 0.4) * exp(-max(sdRoundBox(rot(-ang) * (p - c - vec2(0.02, 0.035)), hs * 0.94, rad), 0.0) * 16.0)
              * 0.11 * mix(1.0, 0.3, uLight);

  if (d > 0.02) return vec4(caust, 0.0);

  float e = 0.002;
  float dx = sdRoundBox(rot(-ang) * (p + vec2(e, 0.0) - c), hs, rad) - sdRoundBox(rot(-ang) * (p - vec2(e, 0.0) - c), hs, rad);
  float dy = sdRoundBox(rot(-ang) * (p + vec2(0.0, e) - c), hs, rad) - sdRoundBox(rot(-ang) * (p - vec2(0.0, e) - c), hs, rad);
  vec2 g = normalize(vec2(dx, dy) + 1e-6);
  float inside = clamp(-d, 0.0, 1.0);
  float dome = min(hs.x, hs.y) * 0.9;
  float curve = clamp(inside / max(dome, 0.03), 0.0, 1.0);
  float z = sqrt(max(0.04, 1.0 - (1.0 - curve) * (1.0 - curve)));
  vec3 n = normalize(vec3(g * (1.0 - curve * 0.58), 0.30 + z));
  vec3 view = normalize(vec3(-p * 0.25, 1.0));
  float ndv = clamp(dot(n, view), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 3.0);
  float en = uEnergy.x;

  vec2 bend = n.xy * (0.075 + 0.035 * smoothstep(0.2, 0.9, en)) / (0.62 + hs.y * 2.0);
  vec3 refr;
  if (uQuality < 0.5) {
    refr.r = backdrop(p + bend * 1.12, t, aspect).r;
    refr.g = backdrop(p + bend * 1.00, t, aspect).g;
    refr.b = backdrop(p + bend * 0.88, t, aspect).b;
  } else {
    refr = backdrop(p + bend, t, aspect);
    refr.r = min(1.5, refr.r * 1.035);
    refr.b = min(1.5, refr.b * 0.965);
  }

  vec3 bodyTint = mix(uPalB, uPalC, 0.35 + 0.25 * sin(t * 0.2 + seed * 6.0));
  refr = mix(refr, refr * (0.72 + bodyTint * 0.55), 0.42);
  refr += bodyTint * (0.06 + 0.05 * curve) * mix(1.0, 0.5, uLight);

  vec3 refl = reflect(-view, n);
  vec3 env = mix(uPalB * 0.8, mix(uPalC, vec3(1.0), 0.25), smoothstep(-0.55, 0.65, refl.y));
  env = mix(env, uPalA, smoothstep(0.1, 0.8, refl.x) * 0.4);
  float envAmt = fres * mix(0.95, 0.40, uLight);
  vec3 col = refr + env * envAmt;

  float spec = pow(max(dot(refl, normalize(vec3(-0.42, -0.72, 0.68))), 0.0), 64.0);
  float spec2 = pow(max(dot(refl, normalize(vec3(0.5, 0.55, 0.6))), 0.0), 22.0);
  col += vec3(1.0) * spec * (0.85 + uPulse * 0.5 + uEnergy.z * 0.35);
  col += mix(uPalC, vec3(1.0), 0.5) * spec2 * mix(0.40, 0.22, uLight);

  float rim = smoothstep(0.055, 0.0, -d);
  col += mix(vec3(1.0), uPalC, 0.35) * rim * rim * (0.42 + fres * 0.5) * mix(0.9, 0.5, uLight);
  // chromatic fringe at grazing angles
  col += fres * 0.20 * mix(uPalA, uPalB, smoothstep(-0.4, 0.4, q.x / max(hs.x, 0.01)));

  float band = smoothstep(0.0, 0.010, d) * smoothstep(0.024, 0.008, d);
  col += vec3(1.0) * band * 0.34 * mix(0.8, 0.5, uLight);
  float mask = smoothstep(0.018, -0.004, d);
  col += caust;
  return vec4(col, mask);
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 p = (frag - 0.5 * uRes) / uRes.y;
  float aspect = uRes.x / uRes.y;
  float t = uTime;
  float scroll = uScroll;
  vec2 ptr = uPointer;
  float en = uEnergy.x;
  float pulse = uPulse;

  vec3 col = backdrop(p, t, aspect);

  // halo ring behind the orb
  vec2 orbC = vec2(aspect * 0.36 + sin(t * 0.16) * 0.025 + ptr.x * 0.035, -0.27 - cos(t * 0.2) * 0.035 + scroll * 0.20 + ptr.y * 0.02);
  vec2 hq = p - orbC;
  float ringD = abs(length(hq) - 0.185);
  float ring = smoothstep(0.016, 0.0, ringD) * (0.5 + 0.25 * sin(t * 0.5 + atan(hq.y, hq.x) * 2.0));
  col += mix(uPalC, vec3(1.0), 0.35) * ring * mix(0.42, 0.20, uLight) * (0.7 + en * 0.5);

  // form 1: tall prism pillow, lower-left
  vec2 c1 = vec2(-aspect * 0.38 + sin(t * 0.21) * 0.025 + ptr.x * 0.075, 0.28 - scroll * 0.32 + cos(t * 0.17) * 0.03 + ptr.y * 0.05);
  vec4 g1 = glassForm(p, c1, vec2(0.135, 0.36 + 0.025 * sin(t * 0.33 + en)), 0.13, -0.42 + 0.06 * sin(t * 0.11), aspect, t, 0.2);
  col = mix(col, g1.rgb, g1.a);

  // form 2: glass orb, upper-right, nearest layer
  float orbR = 0.115 + 0.012 * en;
  vec4 g2 = glassForm(p, orbC, vec2(orbR), orbR, 0.3 * sin(t * 0.1), aspect, t, 1.7);
  col = mix(col, g2.rgb, g2.a);

  // form 3: small horizontal lens, lower-right
  vec2 c3 = vec2(aspect * 0.32 + cos(t * 0.15) * 0.03 + ptr.x * 0.11, 0.38 + scroll * 0.16 + sin(t * 0.19) * 0.035 + ptr.y * 0.08);
  vec4 g3 = glassForm(p, c3, vec2(0.175, 0.075), 0.07, 0.38 + 0.08 * cos(t * 0.13), aspect, t, 2.6);
  col = mix(col, g3.rgb, g3.a);

  if (uQuality < 0.5) {
    vec2 c4 = vec2(-aspect * 0.26 + sin(t * 0.24 + 1.2) * 0.03 + ptr.x * 0.13, -0.36 + scroll * 0.28 + cos(t * 0.18) * 0.03 + ptr.y * 0.09);
    vec4 g4 = glassForm(p, c4, vec2(0.042), 0.042, 0.0, aspect, t, 4.1);
    col = mix(col, g4.rgb, g4.a);
  }

  // final grade: readable under UI, soft vignette, fine grain, soft shoulder
  float soft = smoothstep(1.25, 0.35, abs(p.y));
  col *= mix(0.86 + 0.14 * soft, 1.02, uLight);
  vec2 vg = p / vec2(aspect * 0.62, 0.68);
  float vig = smoothstep(1.25, 0.28, length(vg));
  col *= mix(0.68, 0.90, uLight) + mix(0.32, 0.10, uLight) * vig;
  float grain = hash21(frag + fract(t) * vec2(7.0, 13.0)) - 0.5;
  col += grain * mix(0.020, 0.010, uLight);
  col = col / (1.0 + col * mix(0.26, 0.10, uLight));
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

type Vec3 = [number, number, number];

function hexRgb(hex: string): Vec3 {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  if (Number.isNaN(n)) return [0.5, 0.5, 0.5];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function mixRgb(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function saturate(c: Vec3, amount: number): Vec3 {
  const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  return [l + (c[0] - l) * amount, l + (c[1] - l) * amount, l + (c[2] - l) * amount].map((v) => Math.max(0, Math.min(1, v))) as Vec3;
}

export function Background() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const area = getDesignArea();
    let dark = area.resolved.mode === 'dark';
    let still = !area.motionOn();
    let disposed = false;

    const hw = navigator.hardwareConcurrency || 4;
    const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory || 4;
    const narrow = Math.min(window.innerWidth, window.innerHeight) <= 480;
    let baseTier = hw <= 4 || mem <= 3 || narrow ? 1 : 0;
    let tier = still ? 3 : baseTier;
    const quality = () => [1, 0.58, 0.25, 0][tier] ?? 0;
    let software = false;
    let singleShot = false;
    const dprCap = () => (software && !still ? 0.36 : tier === 0 ? 1.4 : tier === 1 ? 1.05 : 0.8);
    const tierName = () => ['high', 'medium', 'low', 'still'][tier];

    let w = window.innerWidth;
    let h = window.innerHeight;
    let dpr = 1;

    const makeTarget = () => {
      const r = area.resolved;
      const snap = player.getSnapshot();
      const pal = snap.palette;
      let a = hexRgb(r.aura[0]);
      let b = hexRgb(r.aura[1]);
      let c = hexRgb(r.aura[2]);
      let d = hexRgb(r.aura[3]);
      if (pal) {
        const pa = saturate([pal.accent.r / 255, pal.accent.g / 255, pal.accent.b / 255], 1.15);
        const pv0 = saturate([(pal.visualizer[0]?.r ?? pal.base.r) / 255, (pal.visualizer[0]?.g ?? pal.base.g) / 255, (pal.visualizer[0]?.b ?? pal.base.b) / 255], 1.12);
        const pv1 = saturate([(pal.visualizer[1]?.r ?? pal.accent.r) / 255, (pal.visualizer[1]?.g ?? pal.accent.g) / 255, (pal.visualizer[1]?.b ?? pal.accent.b) / 255], 1.12);
        const pv2 = saturate([(pal.visualizer[2]?.r ?? pal.base.r) / 255, (pal.visualizer[2]?.g ?? pal.base.g) / 255, (pal.visualizer[2]?.b ?? pal.base.b) / 255], 1.12);
        a = mixRgb(a, pa, 0.58);
        b = mixRgb(b, pv1, 0.55);
        c = mixRgb(c, pv0, 0.58);
        d = mixRgb(d, pv2, 0.52);
      }
      return { a, b, c, d, bg: hexRgb(r.bg) };
    };
    let target = makeTarget();
    let cur = { a: [...target.a] as Vec3, b: [...target.b] as Vec3, c: [...target.c] as Vec3, d: [...target.d] as Vec3, bg: [...target.bg] as Vec3 };

    /* ---------------- WebGL path ---------------- */
    let gl: WebGLRenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    } catch {
      gl = null;
    }
    let uni: Record<string, WebGLUniformLocation | null> = {};
    let prog: WebGLProgram | null = null;
    if (gl) {
      const compile = (type: number, src: string) => {
        const sh = gl!.createShader(type);
        if (!sh) return null;
        gl!.shaderSource(sh, src);
        gl!.compileShader(sh);
        if (!gl!.getShaderParameter(sh, gl!.COMPILE_STATUS)) {
          gl!.deleteShader(sh);
          return null;
        }
        return sh;
      };
      const vs = compile(gl.VERTEX_SHADER, VERT);
      const fs = compile(gl.FRAGMENT_SHADER, FRAG);
      if (vs && fs) {
        prog = gl.createProgram();
        if (prog) {
          gl.attachShader(prog, vs);
          gl.attachShader(prog, fs);
          gl.linkProgram(prog);
          if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
            gl.deleteProgram(prog);
            prog = null;
          }
        }
      }
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      if (prog) {
        gl.useProgram(prog);
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        const loc = gl.getAttribLocation(prog, 'aPos');
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        for (const name of ['uRes', 'uTime', 'uPointer', 'uScroll', 'uEnergy', 'uPulse', 'uPalA', 'uPalB', 'uPalC', 'uPalD', 'uBg', 'uLight', 'uQuality']) {
          uni[name] = gl.getUniformLocation(prog, name);
        }
      } else {
        gl = null;
      }
    }

    /* Software rasterisers (SwiftShader, llvmpipe) get the same glass3d shader
       at low tier, but rendered as a single still frame at a small internal size
       and only redrawn on theme, resize or visibility changes. A software frame
       costs hundreds of ms of CPU, so a continuous loop would starve taps and
       theme switches. Lighter CSS blur is paired with this profile. */
    if (gl) {
      try {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
        if (/swiftshader|llvmpipe|software|basic render/i.test(name)) software = true;
      } catch {
        software = false;
      }
      if (software) {
        baseTier = 2;
        tier = still ? 3 : baseTier;
        singleShot = true;
        document.documentElement.dataset.perf = 'software';
      }
    }

    /* ---------------- 2D fallback (no WebGL) ---------------- */
    const ctx2d = gl ? null : canvas.getContext('2d', { alpha: false });

    function resize() {
      w = window.innerWidth;
      h = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, dprCap());
      canvas!.width = Math.max(1, Math.round(w * dpr));
      canvas!.height = Math.max(1, Math.round(h * dpr));
      if (gl) gl.viewport(0, 0, canvas!.width, canvas!.height);
      canvas!.dataset.quality = tierName();
    }
    resize();

    let t = still ? 14.2 : 0;
    let last = performance.now();
    let raf = 0;
    let visible = !document.hidden;
    let scrollTarget = (window.scrollY || 0) / Math.max(1, window.innerHeight);
    let scrollSmooth = scrollTarget;
    let px = 0, py = 0, tx = 0, ty = 0;
    let pulse = 0;
    let lastVersion = player.getSnapshot().trackVersion;
    let frameAcc = 0, frameCount = 0, droppedAt = 0;
    let lastDraw = 0;
    let pauseUntil = 0;
    let interactTimer = 0;
    let painted = false;

    const onScroll = () => {
      scrollTarget = (window.scrollY || 0) / Math.max(1, window.innerHeight);
    };
    /* Software profile: while a tap or key is being handled, pause the shader
       and drop CSS blur for a moment so the interaction paints immediately. */
    const onInteract = () => {
      if (!software) return;
      pauseUntil = performance.now() + 380;
      if (document.documentElement.dataset.interacting !== 'true') {
        document.documentElement.dataset.interacting = 'true';
      }
      window.clearTimeout(interactTimer);
      interactTimer = window.setTimeout(() => {
        delete document.documentElement.dataset.interacting;
        last = performance.now();
        lastDraw = 0;
      }, 420);
    };
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      tx = (e.clientX / w - 0.5) * 2;
      ty = (e.clientY / h - 0.5) * 2;
    };
    const onOrient = (e: DeviceOrientationEvent) => {
      if (typeof e.gamma === 'number' && typeof e.beta === 'number') {
        tx = Math.max(-1, Math.min(1, e.gamma / 32));
        ty = Math.max(-1, Math.min(1, (e.beta - 45) / 42));
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pointermove', onPointer, { passive: true });
    window.addEventListener('deviceorientation', onOrient);

    function draw2d() {
      if (!ctx2d) return;
      const c = ctx2d;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const bg = c.createLinearGradient(0, 0, w, h);
      const base = `rgb(${cur.bg.map((v) => Math.round(v * 255)).join(',')})`;
      bg.addColorStop(0, base);
      bg.addColorStop(1, base);
      c.fillStyle = bg;
      c.fillRect(0, 0, w, h);
      const cols = [cur.a, cur.b, cur.c, cur.d].map((v) => `rgb(${v.map((n) => Math.round(n * 255)).join(',')})`);
      c.globalCompositeOperation = dark ? 'screen' : 'source-over';
      const pools: Array<[number, number, number, number]> = [
        [0.14, 0.2, 0.55, 0],
        [0.88, 0.36, 0.5, 1],
        [0.72, 0.86, 0.48, 2],
        [0.1, 0.85, 0.4, 3],
      ];
      pools.forEach(([x, y, r, ci], i) => {
        const cx = x * w + px * (i + 1) * 16;
        const cy = y * h + py * (i + 1) * 12 - scrollSmooth * 30 * (i + 1);
        const rad = Math.max(w, h) * r * (0.85 + 0.18 * (i === 0 ? 0.4 : 0.2));
        const g = c.createRadialGradient(cx, cy, 0, cx, cy, rad);
        const alpha = dark ? 0.5 : 0.34;
        g.addColorStop(0, cols[ci]);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        c.globalAlpha = alpha;
        c.fillStyle = g;
        c.beginPath();
        c.arc(cx, cy, rad, 0, Math.PI * 2);
        c.fill();
      });
      c.globalAlpha = 1;
      // two glass discs
      const forms: Array<[number, number, number, number]> = [
        [w * 0.08 + px * 10, h * 0.6 - scrollSmooth * 40, Math.min(w, h) * 0.34, 0],
        [w * 0.86 + px * 14, h * 0.24 - scrollSmooth * 24, Math.min(w, h) * 0.22, 1],
      ];
      forms.forEach(([cx, cy, r, ci]) => {
        const g = c.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
        g.addColorStop(0, 'rgba(255,255,255,0.34)');
        g.addColorStop(0.45, `rgba(${cur[ci === 0 ? 'a' : 'b'].map((v) => Math.round(v * 255)).join(',')},0.25)`);
        g.addColorStop(1, 'rgba(255,255,255,0.06)');
        c.fillStyle = g;
        c.beginPath();
        c.ellipse(cx, cy, r * 0.55, r, -0.42, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = 'rgba(255,255,255,0.36)';
        c.lineWidth = 1.4;
        c.stroke();
      });
      canvas!.dataset.painted = 'true';
      painted = true;
    }

    function draw(now: number, dt: number) {
      const energy = player.sampleEnergy(t);
      const snap = player.getSnapshot();
      if (snap.trackVersion !== lastVersion) {
        lastVersion = snap.trackVersion;
        pulse = 1;
        player.burstEnergy();
        target = makeTarget();
      }
      if (still) pulse = 0;
      else pulse *= Math.pow(0.08, dt);

      const k = 1 - Math.pow(0.001, dt);
      for (const key of ['a', 'b', 'c', 'd', 'bg'] as const) {
        for (let i = 0; i < 3; i++) cur[key][i] += (target[key][i] - cur[key][i]) * k;
      }

      if (gl && prog) {
        gl.useProgram(prog);
        gl.uniform2f(uni.uRes, canvas!.width, canvas!.height);
        gl.uniform1f(uni.uTime, t);
        gl.uniform2f(uni.uPointer, px, py);
        gl.uniform1f(uni.uScroll, scrollSmooth);
        gl.uniform4f(uni.uEnergy, energy.level, energy.bass, energy.mid, energy.high);
        gl.uniform1f(uni.uPulse, Math.max(pulse, energy.beat * 0.65));
        gl.uniform3fv(uni.uPalA, cur.a);
        gl.uniform3fv(uni.uPalB, cur.b);
        gl.uniform3fv(uni.uPalC, cur.c);
        gl.uniform3fv(uni.uPalD, cur.d);
        gl.uniform3fv(uni.uBg, cur.bg);
        gl.uniform1f(uni.uLight, dark ? 0 : 1);
        gl.uniform1f(uni.uQuality, quality());
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        painted = true;
        canvas!.dataset.painted = 'true';
      } else {
        draw2d();
      }
      void now;
    }

    function frame(now: number) {
      raf = 0;
      if (!visible || disposed || still) return;
      if (!singleShot && software && now < pauseUntil) {
        raf = requestAnimationFrame(frame);
        return;
      }
      const minGap = software && !singleShot && gl ? 160 : tier === 2 && !singleShot ? 40 : 0;
      if (minGap && now - lastDraw < minGap) {
        raf = requestAnimationFrame(frame);
        return;
      }
      lastDraw = now;
      const dtRaw = (now - last) / 1000;
      last = now;
      const dt = Math.min(0.05, Math.max(0.001, dtRaw));
      t += dt;
      scrollSmooth += (scrollTarget - scrollSmooth) * (1 - Math.pow(0.004, dt));
      const pk = 1 - Math.pow(0.006, dt);
      px += (tx - px) * pk;
      py += (ty - py) * pk;
      draw(now, dt);

      /* auto quality: drop a tier when frames run slow */
      if (tier < 2 && now - droppedAt > 2800) {
        frameAcc += dtRaw;
        frameCount += 1;
        if (frameCount >= 48) {
          const avg = frameAcc / frameCount;
          frameAcc = 0;
          frameCount = 0;
          if (avg > 0.033) {
            tier += 1;
            droppedAt = now;
            resize();
            canvas!.dataset.autoDropped = 'true';
          }
        }
      }
      if (!singleShot) raf = requestAnimationFrame(frame);
    }

    if (software) {
      window.addEventListener('pointerdown', onInteract, true);
      window.addEventListener('keydown', onInteract, true);
      window.addEventListener('touchstart', onInteract, { capture: true, passive: true });
    }

    const start = () => {
      if (still || !visible || raf || disposed) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    window.addEventListener('load', () => onScroll(), { once: true });
    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };

    const onVisibility = () => {
      visible = !document.hidden;
      if (visible) {
        if (still) draw(performance.now(), 0);
        else start();
      } else stop();
    };
    document.addEventListener('visibilitychange', onVisibility);

    const onResize = () => {
      resize();
      if (still) {
        draw(performance.now(), 0);
        canvas.dataset.quality = 'still';
      } else if (singleShot) {
        start();
      }
    };
    window.addEventListener('resize', onResize);

    if (still) {
      draw(performance.now(), 0);
      canvas.dataset.quality = 'still';
    } else {
      start();
    }

    /* Theme changes update the shader in place: no teardown, no new context. */
    const unsubTheme = subscribeDesign(() => {
      const nextDark = area.resolved.mode === 'dark';
      const nextStill = !area.motionOn();
      target = makeTarget();
      /* The single software frame has no frames to ease over, so snap colours
         now: a light/dark switch or new theme must repaint in the new palette. */
      if (singleShot) {
        cur = { a: [...target.a] as Vec3, b: [...target.b] as Vec3, c: [...target.c] as Vec3, d: [...target.d] as Vec3, bg: [...target.bg] as Vec3 };
      }
      if (nextDark !== dark) {
        dark = nextDark;
        if (still) {
          cur = { a: [...target.a] as Vec3, b: [...target.b] as Vec3, c: [...target.c] as Vec3, d: [...target.d] as Vec3, bg: [...target.bg] as Vec3 };
        }
      }
      if (nextStill !== still) {
        still = nextStill;
        tier = still ? 3 : baseTier;
        resize();
        if (still) {
          stop();
          cur = { a: [...target.a] as Vec3, b: [...target.b] as Vec3, c: [...target.c] as Vec3, d: [...target.d] as Vec3, bg: [...target.bg] as Vec3 };
          draw(performance.now(), 0);
          canvas.dataset.quality = 'still';
        } else {
          canvas.dataset.quality = tierName();
          start();
        }
      } else if (!still) {
        start();
      }
    });

    return () => {
      disposed = true;
      unsubTheme();
      stop();
      window.clearTimeout(interactTimer);
      if (software) {
        window.removeEventListener('pointerdown', onInteract, true);
        window.removeEventListener('keydown', onInteract, true);
        window.removeEventListener('touchstart', onInteract, true);
      }
      delete document.documentElement.dataset.interacting;
      if (document.documentElement.dataset.perf === 'software') delete document.documentElement.dataset.perf;
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('deviceorientation', onOrient);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      if (prog && gl) {
        try {
          gl.deleteProgram(prog);
        } catch {
          /* context may already be gone */
        }
      }
      void painted;
    };
  }, []);

  return <canvas ref={canvasRef} className="bg-canvas" aria-hidden="true" data-testid="bg-canvas" data-renderer="glass3d" />;
}
