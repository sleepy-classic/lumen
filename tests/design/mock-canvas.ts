/**
 * Recording 2D context for canvas share-card tests. It mimics the small
 * subset of CanvasRenderingContext2D that share.ts uses and keeps every text
 * call and fill colour so tests can assert bounds, fonts and palette use.
 */

export interface TextCall {
  text: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  align: CanvasTextAlign;
  baseline: CanvasTextBaseline;
  font: string;
  fill: string;
}

export interface MockGradient {
  kind: 'linear' | 'radial';
  stops: Array<{ offset: number; color: string }>;
  addColorStop(offset: number, color: string): void;
}

interface State {
  font: string;
  fillStyle: string | MockGradient;
  strokeStyle: string | MockGradient;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  globalAlpha: number;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetY: number;
  shadowOffsetX: number;
}

export type MockContext = ReturnType<typeof createMockContext>;

function isGradient(value: unknown): value is MockGradient {
  return Boolean(value && typeof value === 'object' && 'stops' in (value as object));
}

export function createMockContext() {
  const ops: string[] = [];
  const texts: TextCall[] = [];
  const gradients: MockGradient[] = [];
  const usedColors: string[] = [];
  let saveDepth = 0;
  let maxSaveDepth = 0;

  const state: State = {
    font: '16px sans-serif',
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    textAlign: 'start',
    textBaseline: 'alphabetic',
    shadowColor: 'rgba(0,0,0,0)',
    shadowBlur: 0,
    shadowOffsetY: 0,
    shadowOffsetX: 0,
  };
  const stack: State[] = [];

  const noteColor = (value: string | MockGradient) => {
    if (typeof value === 'string') usedColors.push(value);
    else if (isGradient(value)) value.stops.forEach((s) => usedColors.push(s.color));
  };

  const gradient = (kind: 'linear' | 'radial') => {
    const g: MockGradient = {
      kind,
      stops: [],
      addColorStop(offset: number, color: string) {
        g.stops.push({ offset, color });
      },
    };
    gradients.push(g);
    ops.push(`create${kind === 'linear' ? 'Linear' : 'Radial'}Gradient`);
    return g;
  };

  const fontSize = () => {
    const match = /(\d+(?:\.\d+)?)px/.exec(state.font);
    return match ? Number(match[1]) : 16;
  };

  const ctx = {
    get font() { return state.font; },
    set font(v: string) { state.font = v; },
    get fillStyle() { return state.fillStyle; },
    set fillStyle(v: string | MockGradient) { state.fillStyle = v; },
    get strokeStyle() { return state.strokeStyle; },
    set strokeStyle(v: string | MockGradient) { state.strokeStyle = v; },
    get lineWidth() { return state.lineWidth; },
    set lineWidth(v: number) { state.lineWidth = v; },
    get lineCap() { return state.lineCap; },
    set lineCap(v: CanvasLineCap) { state.lineCap = v; },
    get lineJoin() { return state.lineJoin; },
    set lineJoin(v: CanvasLineJoin) { state.lineJoin = v; },
    get globalAlpha() { return state.globalAlpha; },
    set globalAlpha(v: number) { state.globalAlpha = v; },
    get textAlign() { return state.textAlign; },
    set textAlign(v: CanvasTextAlign) { state.textAlign = v; },
    get textBaseline() { return state.textBaseline; },
    set textBaseline(v: CanvasTextBaseline) { state.textBaseline = v; },
    get shadowColor() { return state.shadowColor; },
    set shadowColor(v: string) { state.shadowColor = v; },
    get shadowBlur() { return state.shadowBlur; },
    set shadowBlur(v: number) { state.shadowBlur = v; },
    get shadowOffsetY() { return state.shadowOffsetY; },
    set shadowOffsetY(v: number) { state.shadowOffsetY = v; },
    get shadowOffsetX() { return state.shadowOffsetX; },
    set shadowOffsetX(v: number) { state.shadowOffsetX = v; },

    save() { stack.push({ ...state }); saveDepth += 1; maxSaveDepth = Math.max(maxSaveDepth, saveDepth); ops.push('save'); },
    restore() { const prev = stack.pop(); if (prev) Object.assign(state, prev); saveDepth -= 1; ops.push('restore'); },
    beginPath() { ops.push('beginPath'); },
    closePath() { ops.push('closePath'); },
    moveTo() { ops.push('moveTo'); },
    lineTo() { ops.push('lineTo'); },
    arc() { ops.push('arc'); },
    arcTo() { ops.push('arcTo'); },
    quadraticCurveTo() { ops.push('quadraticCurveTo'); },
    ellipse() { ops.push('ellipse'); },
    rect() { ops.push('rect'); },
    fill() { noteColor(state.fillStyle); ops.push('fill'); },
    stroke() { noteColor(state.strokeStyle); ops.push('stroke'); },
    clip() { ops.push('clip'); },
    fillRect() { noteColor(state.fillStyle); ops.push('fillRect'); },
    clearRect() { ops.push('clearRect'); },
    translate() { ops.push('translate'); },
    rotate() { ops.push('rotate'); },
    scale() { ops.push('scale'); },
    createLinearGradient() { return gradient('linear'); },
    createRadialGradient() { return gradient('radial'); },
    measureText(text: string) {
      return { width: text.length * fontSize() * 0.5 };
    },
    fillText(text: string, x: number, y: number) {
      const fs = fontSize();
      const width = text.length * fs * 0.5;
      if (typeof state.fillStyle === 'string') usedColors.push(state.fillStyle);
      texts.push({
        text,
        x,
        y,
        width,
        fontSize: fs,
        align: state.textAlign,
        baseline: state.textBaseline,
        font: state.font,
        fill: typeof state.fillStyle === 'string' ? state.fillStyle : 'gradient',
      });
      ops.push('fillText');
    },
  };

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    raw: ctx,
    ops,
    texts,
    gradients,
    usedColors,
    get saveDepth() { return saveDepth; },
    get maxSaveDepth() { return maxSaveDepth; },
  };
}

/** Horizontal and vertical box of a recorded text draw, with ascender room. */
export function textBox(call: TextCall): { left: number; right: number; top: number; bottom: number } {
  const left = call.align === 'center' ? call.x - call.width / 2 : call.align === 'right' || call.align === 'end' ? call.x - call.width : call.x;
  const right = left + call.width;
  let top: number;
  let bottom: number;
  if (call.baseline === 'middle') {
    top = call.y - call.fontSize / 2;
    bottom = call.y + call.fontSize / 2;
  } else if (call.baseline === 'top') {
    top = call.y;
    bottom = call.y + call.fontSize;
  } else {
    top = call.y - call.fontSize;
    bottom = call.y + call.fontSize * 0.25;
  }
  return { left, right, top, bottom };
}
