/**
 * 小游戏 Canvas 2D 渲染上下文的最小结构化类型。
 *
 * minigame-api-typings 中 Canvas.getContext() 的返回值是 any，
 * 这里只声明当前引擎实际使用的 2D 能力；后续需要更多能力时在此扩展。
 */
export interface RenderGradient {
  addColorStop(offset: number, color: string): void;
}

export type RenderFillStyle = string | RenderGradient;

export interface RenderContext {
  fillStyle: RenderFillStyle;
  strokeStyle: RenderFillStyle;
  lineWidth: number;
  lineCap: 'butt' | 'round' | 'square';
  globalAlpha: number;
  font: string;
  textAlign: 'left' | 'center' | 'right';
  textBaseline: 'top' | 'middle' | 'bottom' | 'alphabetic' | 'hanging' | 'ideographic';

  save(): void;
  restore(): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;

  createLinearGradient(x0: number, y0: number, x1: number, y1: number): RenderGradient;
  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number,
  ): RenderGradient;
  fillRect(x: number, y: number, width: number, height: number): void;

  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(
    x: number,
    y: number,
    radius: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean,
  ): void;
  fill(): void;
  stroke(): void;

  fillText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
}
