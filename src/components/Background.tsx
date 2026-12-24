import { useEffect, useRef } from 'react';
import { getDesignArea, subscribeDesign } from '../lib/design';
import { player } from '../lib/player';

/* The living light field: one canvas, one loop. It breathes with the track's
   energy (WebAudio analyser, with a synthetic fallback), moves with scroll and
   tilt, pauses when the tab is hidden and lowers quality on slow devices.
   It is aria-hidden and never the LCP element. */

const TAU = Math.PI * 2;

function hexAlpha(hex: string, alpha: number): string {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

export function Background() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const area = getDesignArea();
    let dark = area.resolved.mode === 'dark';
    const pal = {
      bg0: '',
      bg1: '',
      bg2: '',
      orb: ['', '', '', ''],
      core: '',
      ring: '',
      ribbon: '',
      dust: '',
      blend: 'source-over' as GlobalCompositeOperation,
      orbAlpha: 0.4,
    };
    const applyTheme = () => {
      const resolved = area.resolved;
      dark = resolved.mode === 'dark';
      pal.bg0 = resolved.bg;
      pal.bg1 = resolved.surface;
      pal.bg2 = resolved.bg;
      pal.orb = [resolved.aura[0], resolved.aura[1], resolved.aura[2], resolved.aura[3]];
      pal.core = resolved.accent3;
      pal.ring = resolved.accent3;
      pal.ribbon = resolved.accent2;
      pal.dust = resolved.aura[2];
      pal.blend = dark ? 'screen' : 'source-over';
      pal.orbAlpha = dark ? 0.4 : 0.26;
    };
    applyTheme();
    let still = !area.motionOn();

    const hw = navigator.hardwareConcurrency || 4;
    const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory || 4;
    const narrow = Math.min(window.innerWidth, window.innerHeight) <= 480;
    let tier = hw <= 4 || mem <= 3 || narrow ? 1 : 0;
    if (still) tier = 3;
    let maxTier = still ? 3 : 2;

    const cfgFor = (t: number) => ({
      dprCap: t === 0 ? 1.5 : t === 1 ? 1 : 0.75,
      blobs: t === 0 ? 4 : t === 1 ? 3 : 2,
      ribbons: t === 0 ? 3 : t === 1 ? 2 : 1,
      dust: t === 0 ? 44 : t === 1 ? 22 : 8,
      ripples: t === 0,
    });

    let w = window.innerWidth;
    let h = window.innerHeight;
    let cfg = cfgFor(tier);
    let dpr = 1;

    function resize() {
      w = window.innerWidth;
      h = window.innerHeight;
      cfg = cfgFor(tier);
      dpr = Math.min(window.devicePixelRatio || 1, cfg.dprCap);
      canvas!.width = Math.max(1, Math.round(w * dpr));
      canvas!.height = Math.max(1, Math.round(h * dpr));
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      canvas!.dataset.quality = ['high', 'medium', 'low', 'still'][tier];
    }
    resize();

    /* deterministic dust motes */
    const rand = (() => {
      let s = 987654321;
      return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
      };
    })();
    const dust = Array.from({ length: 44 }, () => ({ x: rand(), y: rand(), sp: 0.4 + rand() * 1.3, ph: rand() * TAU, sz: 0.8 + rand() * 1.8 }));

    const blobs = dark
      ? [
          { ax: 0.22, ay: 0.2, rx: 0.1, ry: 0.08, sx: 0.11, sy: 0.09, ph: 0.3, r: 0.52, c: 0, e: 'bass' },
          { ax: 0.82, ay: 0.3, rx: 0.08, ry: 0.12, sx: 0.08, sy: 0.12, ph: 2.1, r: 0.46, c: 1, e: 'mid' },
          { ax: 0.68, ay: 0.86, rx: 0.12, ry: 0.07, sx: 0.07, sy: 0.1, ph: 4.2, r: 0.56, c: 2, e: 'high' },
          { ax: 0.12, ay: 0.82, rx: 0.07, ry: 0.08, sx: 0.1, sy: 0.07, ph: 5.4, r: 0.4, c: 1, e: 'level' },
        ]
      : [
          { ax: 0.2, ay: 0.22, rx: 0.1, ry: 0.08, sx: 0.1, sy: 0.08, ph: 0.4, r: 0.5, c: 0, e: 'bass' },
          { ax: 0.84, ay: 0.26, rx: 0.08, ry: 0.1, sx: 0.08, sy: 0.11, ph: 2.3, r: 0.46, c: 1, e: 'mid' },
          { ax: 0.72, ay: 0.88, rx: 0.1, ry: 0.07, sx: 0.07, sy: 0.09, ph: 4.1, r: 0.5, c: 2, e: 'high' },
          { ax: 0.14, ay: 0.84, rx: 0.07, ry: 0.08, sx: 0.09, sy: 0.08, ph: 5.2, r: 0.4, c: 1, e: 'level' },
        ];

    const ribbonDefs = [
      { y: 0.56, amp: 0.07, f: 0.006, sp: 0.34, ph: 0.2, lw: 1.6 },
      { y: 0.68, amp: 0.05, f: 0.009, sp: -0.26, ph: 2.4, lw: 1.1 },
      { y: 0.42, amp: 0.045, f: 0.005, sp: 0.2, ph: 4.4, lw: 0.9 },
    ];

    let t = still ? 14.2 : 0;
    let last = performance.now();
    let raf = 0;
    let visible = !document.hidden;
    let scrollTarget = window.scrollY || 0;
    let scrollSmooth = scrollTarget;
    let px = 0;
    let py = 0;
    let tx = 0;
    let ty = 0;
    let beatPulse = 0;
    let lastVersion = player.getSnapshot().trackVersion;
    let frameAcc = 0;
    let frameCount = 0;
    let droppedTierRecently = 0;
    const ripples: Array<{ r: number; a: number }> = [];

    const onScroll = () => {
      scrollTarget = window.scrollY || 0;
    };
    const onPointer = (e: PointerEvent) => {
      tx = (e.clientX / w - 0.5) * 2;
      ty = (e.clientY / h - 0.5) * 2;
    };
    const onOrient = (e: DeviceOrientationEvent) => {
      if (typeof e.gamma === 'number' && typeof e.beta === 'number') {
        tx = Math.max(-1, Math.min(1, e.gamma / 30));
        ty = Math.max(-1, Math.min(1, (e.beta - 45) / 40));
      }
    };
    const onVisibility = () => {
      visible = !document.hidden;
      if (visible && !still) {
        last = performance.now();
        if (!raf) raf = requestAnimationFrame(frame);
      } else if (!visible && raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };
    const onResize = () => {
      resize();
      if (still) draw(0);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pointermove', onPointer, { passive: true });
    window.addEventListener('touchmove', onPointer as EventListener, { passive: true });
    window.addEventListener('deviceorientation', onOrient);
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);

    function draw(dt: number) {
      const c = ctx!;
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;

      /* 1. base field */
      const bg = c.createLinearGradient(0, 0, w * 0.25, h);
      bg.addColorStop(0, pal.bg1);
      bg.addColorStop(0.52, pal.bg0);
      bg.addColorStop(1, pal.bg2);
      c.fillStyle = bg;
      c.fillRect(0, 0, w, h);

      const energy = player.sampleEnergy(t);
      const scrollNorm = scrollSmooth / Math.max(1, h * 1.4);
      if (energy.beat > 0.86 && cfg.ripples) {
        if (ripples.length < 4) ripples.push({ r: 0.5, a: 0.5 });
        beatPulse = 1;
      }
      const level = energy.level;

      /* 2. aurora blobs */
      c.globalCompositeOperation = pal.blend;
      for (let i = 0; i < cfg.blobs && i < blobs.length; i++) {
        const b = blobs[i];
        const e = energy[b.e as 'bass' | 'mid' | 'high' | 'level'];
        const bx = (b.ax + Math.sin(t * b.sx + b.ph) * b.rx) * w + px * (i + 1) * 16;
        const by = (b.ay + Math.cos(t * b.sy + b.ph * 1.3) * b.ry) * h + py * (i + 1) * 12 - scrollNorm * (i + 1) * 26;
        const radius = Math.max(w, h) * b.r * (0.86 + 0.22 * e + 0.05 * Math.sin(t * 0.3 + i));
        const alpha = pal.orbAlpha * (0.5 + 0.5 * e);
        const col = pal.orb[b.c];
        const g = c.createRadialGradient(bx, by, 0, bx, by, radius);
        g.addColorStop(0, hexAlpha(col, alpha));
        g.addColorStop(0.45, hexAlpha(col, alpha * 0.42));
        g.addColorStop(1, hexAlpha(col, 0));
        c.fillStyle = g;
        c.beginPath();
        c.arc(bx, by, radius, 0, TAU);
        c.fill();
      }

      /* 3. flowing ribbons */
      c.globalCompositeOperation = dark ? 'screen' : 'source-over';
      for (let r = 0; r < cfg.ribbons && r < ribbonDefs.length; r++) {
        const rb = ribbonDefs[r];
        const yBase = rb.y * h - scrollNorm * 40 * (r + 1);
        const amp = rb.amp * h * (0.42 + 0.9 * energy.mid);
        const grad = c.createLinearGradient(0, 0, w, 0);
        const a = dark ? 0.3 + 0.25 * energy.mid : 0.2 + 0.14 * energy.mid;
        grad.addColorStop(0, hexAlpha(pal.ribbon, 0));
        grad.addColorStop(0.28, hexAlpha(pal.ribbon, a));
        grad.addColorStop(0.7, hexAlpha(pal.ribbon, a * 0.8));
        grad.addColorStop(1, hexAlpha(pal.ribbon, 0));
        c.strokeStyle = grad;
        c.lineWidth = rb.lw + energy.mid * 1.4;
        c.lineCap = 'round';
        c.beginPath();
        const step = w < 500 ? 26 : 34;
        for (let x = -step; x <= w + step; x += step) {
          const y =
            yBase +
            Math.sin(x * rb.f + t * rb.sp + rb.ph) * amp +
            Math.sin(x * rb.f * 2.3 - t * rb.sp * 0.7 + rb.ph * 1.7) * amp * 0.34 +
            px * 8 * (r + 1);
          if (x === -step) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
        c.stroke();
      }

      /* 4. the orb: a breathing lens of light */
      const cx = w * 0.5 + px * 20;
      const cy = h * 0.3 + py * 14 - scrollNorm * 70;
      const orbR = Math.min(w * 0.25, 150) * (1 + 0.055 * energy.bass + 0.03 * beatPulse + 0.015 * Math.sin(t * 0.8));
      c.globalCompositeOperation = pal.blend;
      const halo = c.createRadialGradient(cx, cy, orbR * 0.4, cx, cy, orbR * 2.9);
      halo.addColorStop(0, hexAlpha(pal.orb[0], (dark ? 0.42 : 0.34) * (0.65 + 0.55 * level)));
      halo.addColorStop(0.5, hexAlpha(pal.orb[1], (dark ? 0.16 : 0.14) * (0.6 + 0.5 * level)));
      halo.addColorStop(1, hexAlpha(pal.orb[1], 0));
      c.fillStyle = halo;
      c.beginPath();
      c.arc(cx, cy, orbR * 2.9, 0, TAU);
      c.fill();

      c.globalCompositeOperation = 'source-over';
      const body = c.createRadialGradient(cx - orbR * 0.34, cy - orbR * 0.38, orbR * 0.05, cx, cy, orbR);
      if (dark) {
        body.addColorStop(0, hexAlpha(pal.core, 0.92));
        body.addColorStop(0.28, hexAlpha(pal.orb[0], 0.9));
        body.addColorStop(0.68, hexAlpha(pal.orb[1], 0.72));
        body.addColorStop(1, hexAlpha(pal.bg0, 0.25));
      } else {
        body.addColorStop(0, hexAlpha(pal.core, 0.92));
        body.addColorStop(0.35, hexAlpha(pal.orb[0], 0.85));
        body.addColorStop(0.78, hexAlpha(pal.orb[1], 0.6));
        body.addColorStop(1, hexAlpha(pal.orb[2], 0.25));
      }
      c.fillStyle = body;
      c.beginPath();
      c.arc(cx, cy, orbR, 0, TAU);
      c.fill();

      /* thin glass ring around the orb */
      c.strokeStyle = hexAlpha(pal.ring, dark ? 0.42 : 0.5);
      c.lineWidth = 1.2;
      c.beginPath();
      c.arc(cx, cy, orbR * 1.18, 0, TAU);
      c.stroke();
      c.beginPath();
      c.ellipse(cx, cy, orbR * 1.72, orbR * 0.44, -0.42 + 0.07 * Math.sin(t * 0.32), 0, TAU);
      c.strokeStyle = hexAlpha(pal.ring, dark ? 0.5 : 0.44);
      c.lineWidth = 1.3;
      c.stroke();

      /* specular spark */
      const spark = c.createRadialGradient(cx - orbR * 0.38, cy - orbR * 0.42, 0, cx - orbR * 0.38, cy - orbR * 0.42, orbR * 0.3);
      spark.addColorStop(0, hexAlpha('#ffffff', dark ? 0.85 : 0.75));
      spark.addColorStop(1, hexAlpha('#ffffff', 0));
      c.fillStyle = spark;
      c.beginPath();
      c.arc(cx - orbR * 0.38, cy - orbR * 0.42, orbR * 0.3, 0, TAU);
      c.fill();

      /* ripples on beats */
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.r += dt * 0.55;
        rp.a -= dt * 0.34;
        if (rp.a <= 0.02) {
          ripples.splice(i, 1);
          continue;
        }
        c.strokeStyle = hexAlpha(pal.ring, rp.a * (dark ? 0.7 : 0.5));
        c.lineWidth = 1.2;
        c.beginPath();
        c.arc(cx, cy, orbR * 1.12 + rp.r * orbR, 0, TAU);
        c.stroke();
      }

      /* 5. dust motes */
      c.globalCompositeOperation = dark ? 'screen' : 'source-over';
      for (let i = 0; i < cfg.dust && i < dust.length; i++) {
        const p = dust[i];
        const dx = ((p.x + Math.sin(t * p.sp * 0.12 + p.ph) * 0.03 + t * 0.004 * p.sp) % 1) * w + px * 10;
        const dy = (((p.y - t * 0.008 * p.sp + scrollNorm * 0.04) % 1) + 1) % 1 * h + py * 8;
        const a = (dark ? 0.2 + 0.55 * energy.high : 0.35 + 0.3 * energy.high) * (0.55 + 0.45 * Math.sin(t * 1.4 + p.ph));
        c.fillStyle = hexAlpha(pal.dust, a);
        c.beginPath();
        c.arc(dx, dy, p.sz * (0.8 + 0.5 * energy.high), 0, TAU);
        c.fill();
      }

      /* 6. soft vignette so glass has depth to bend */
      c.globalCompositeOperation = 'source-over';
      const vg = c.createRadialGradient(w * 0.5, h * 0.28, Math.min(w, h) * 0.2, w * 0.5, h * 0.5, Math.max(w, h) * 0.85);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, dark ? 'rgba(0,0,0,0.34)' : 'rgba(20,40,60,0.07)');
      c.fillStyle = vg;
      c.fillRect(0, 0, w, h);
    }

    function frame(now: number) {
      raf = 0;
      if (!visible) return;
      const dtRaw = (now - last) / 1000;
      last = now;
      const dt = Math.min(0.05, Math.max(0.001, dtRaw));
      t += dt;
      scrollSmooth += (scrollTarget - scrollSmooth) * 0.08;
      px += (tx - px) * 0.045;
      py += (ty - py) * 0.045;
      beatPulse *= 0.93;

      const snap = player.getSnapshot();
      if (snap.trackVersion !== lastVersion) {
        lastVersion = snap.trackVersion;
        beatPulse = 1;
        player.burstEnergy();
      }

      draw(dt);

      /* 7. auto quality: drop a tier when frames run slow */
      if (tier < maxTier) {
        frameAcc += dtRaw;
        frameCount++;
        if (frameCount >= 45) {
          const avg = frameAcc / frameCount;
          frameAcc = 0;
          frameCount = 0;
          if (avg > 0.031 && now - droppedTierRecently > 2500) {
            tier += 1;
            droppedTierRecently = now;
            resize();
            canvas!.dataset.autoDropped = 'true';
            if (tier >= 3) {
              draw(0);
              return;
            }
          }
        }
      }
      raf = requestAnimationFrame(frame);
    }

    if (still) {
      draw(0);
      canvas.dataset.quality = 'still';
    } else {
      raf = requestAnimationFrame(frame);
    }

    /* Theme and motion changes update this canvas in place: no teardown, no
       fresh listeners, no lost frame budget while controls are tapped. */
    const unsubscribeDesign = subscribeDesign(() => {
      applyTheme();
      const nextStill = !area.motionOn();
      if (nextStill === still) return;
      still = nextStill;
      maxTier = still ? 3 : 2;
      tier = still ? 3 : hw <= 4 || mem <= 3 || narrow ? 1 : 0;
      resize();
      if (still) {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        draw(0);
        canvas.dataset.quality = 'still';
      } else if (visible && !raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    });

    return () => {
      unsubscribeDesign();
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('touchmove', onPointer as EventListener);
      window.removeEventListener('deviceorientation', onOrient);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return <canvas ref={canvasRef} className="bg-canvas" aria-hidden="true" data-testid="bg-canvas" />;
}
