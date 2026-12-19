import { GAME_CONFIG } from '../config.ts';
import type { RenderContext } from '../core/render-context.ts';
import type { Frame, Scene } from '../core/scene.ts';
import type { Viewport } from '../core/viewport.ts';

interface Star {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly phase: number;
  readonly speed: number;
  readonly brightness: number;
  readonly color: string;
}

const STAR_COLORS = ['#e2e8f0', '#bae6fd', '#99f6e4', '#fde68a'] as const;

/** mulberry32：小而确定的伪随机数发生器，保证每次启动的星空布局一致。 */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function measureSpacedText(context: RenderContext, text: string, spacing: number): number {
  const characters = Array.from(text);
  let width = 0;
  for (const character of characters) {
    width += context.measureText(character).width;
  }
  return width + spacing * Math.max(0, characters.length - 1);
}

function drawSpacedText(
  context: RenderContext,
  text: string,
  centerX: number,
  centerY: number,
  spacing: number,
): void {
  const characters = Array.from(text);
  const totalWidth = measureSpacedText(context, text, spacing);
  let cursor = centerX - totalWidth / 2;
  for (const character of characters) {
    context.fillText(character, cursor, centerY);
    cursor += context.measureText(character).width + spacing;
  }
}

/**
 * 初始化阶段的占位场景：星空背景 + 轨道装饰 + 标题。
 *
 * 仅用于验证「启动入口 → 主循环 → 画布适配 → 渲染」链路；
 * 架构师给出正式开发内容后，可在 main.ts 中替换为正式场景。
 */
export class BootScene implements Scene {
  private elapsedSeconds = 0;
  private stars: Star[] = [];
  private starsWidth = 0;
  private starsHeight = 0;

  update(frame: Frame): void {
    this.elapsedSeconds = frame.elapsedSeconds;
  }

  render(context: RenderContext, viewport: Viewport): void {
    const { width, height } = viewport;
    const centerX = width / 2;
    const centerY = height * 0.43;
    this.ensureStars(width, height);

    context.save();
    this.renderBackdrop(context, width, height, centerX, centerY);
    this.renderStars(context, width, height);
    this.renderTitle(context, width, height, centerX, centerY);
    context.restore();
  }

  private renderBackdrop(
    context: RenderContext,
    width: number,
    height: number,
    centerX: number,
    centerY: number,
  ): void {
    const background = context.createLinearGradient(0, 0, 0, height);
    background.addColorStop(0, '#030712');
    background.addColorStop(0.55, '#071226');
    background.addColorStop(1, '#020617');
    context.globalAlpha = 1;
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);

    const halo = context.createRadialGradient(
      centerX,
      centerY,
      0,
      centerX,
      centerY,
      Math.max(width, height) * 0.6,
    );
    halo.addColorStop(0, 'rgba(45,212,191,0.18)');
    halo.addColorStop(0.45, 'rgba(56,189,248,0.08)');
    halo.addColorStop(1, 'rgba(2,6,23,0)');
    context.fillStyle = halo;
    context.fillRect(0, 0, width, height);
  }

  private renderStars(context: RenderContext, width: number, height: number): void {
    const seconds = this.elapsedSeconds;
    for (const star of this.stars) {
      const twinkle = 0.55 + 0.45 * Math.sin(seconds * star.speed + star.phase);
      context.globalAlpha = star.brightness * twinkle;
      context.fillStyle = star.color;
      context.beginPath();
      context.arc(star.x * width, star.y * height, star.radius, 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;
  }

  private renderTitle(
    context: RenderContext,
    width: number,
    height: number,
    centerX: number,
    centerY: number,
  ): void {
    const seconds = this.elapsedSeconds;
    const titleSize = Math.min(64, Math.max(30, width * 0.122));
    const spacing = titleSize * 0.16;
    const titleFont = `700 ${titleSize}px "Helvetica Neue", Arial, sans-serif`;

    context.font = titleFont;
    const titleWidth = measureSpacedText(context, GAME_CONFIG.name, spacing);
    const orbitRadius = Math.min(
      Math.max(titleWidth / 2 + 32, Math.min(width, height) * 0.34),
      width * 0.47,
    );

    this.renderOrbits(context, centerX, centerY, orbitRadius, titleSize, seconds);

    context.fillStyle = '#f8fafc';
    context.textAlign = 'left';
    context.textBaseline = 'middle';
    context.font = titleFont;
    drawSpacedText(context, GAME_CONFIG.name, centerX, centerY, spacing);

    const ruleY = centerY + titleSize * 0.95;
    context.strokeStyle = 'rgba(94,234,212,0.9)';
    context.lineWidth = 2;
    context.lineCap = 'round';
    context.beginPath();
    context.moveTo(centerX - 28, ruleY);
    context.lineTo(centerX + 28, ruleY);
    context.stroke();

    const subtitleSize = Math.max(13, Math.min(18, width * 0.036));
    context.fillStyle = '#cbd5e1';
    context.font = `500 ${subtitleSize}px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`;
    context.textAlign = 'center';
    context.fillText('工程骨架已就绪', centerX, centerY + titleSize * 1.52);

    const footerSize = Math.max(10, Math.min(12, width * 0.026));
    context.fillStyle = 'rgba(148,163,184,0.78)';
    context.font = `500 ${footerSize}px "Helvetica Neue", Arial, sans-serif`;
    context.fillText(
      `V${GAME_CONFIG.version} · AWAITING MISSION BRIEF`,
      centerX,
      height - Math.max(26, height * 0.055),
    );
  }

  private renderOrbits(
    context: RenderContext,
    centerX: number,
    centerY: number,
    radius: number,
    titleSize: number,
    seconds: number,
  ): void {
    const sweep = seconds * 0.12;
    const innerRadius = radius - Math.min(26, radius * 0.15);

    context.lineWidth = 1.2;
    context.lineCap = 'butt';
    context.strokeStyle = 'rgba(94,234,212,0.42)';
    context.beginPath();
    context.arc(centerX, centerY, radius, sweep, sweep + Math.PI * 1.15);
    context.stroke();

    context.strokeStyle = 'rgba(125,211,252,0.24)';
    context.beginPath();
    context.arc(centerX, centerY, innerRadius, sweep + 1.7, sweep + 1.7 + Math.PI * 0.78);
    context.stroke();

    const orbitAngle = seconds * 0.55;
    context.fillStyle = '#5eead4';
    context.beginPath();
    context.arc(
      centerX + Math.cos(orbitAngle) * radius,
      centerY + Math.sin(orbitAngle) * radius,
      Math.max(2.2, titleSize * 0.065),
      0,
      Math.PI * 2,
    );
    context.fill();

    const counterAngle = -orbitAngle * 0.6 + 0.8;
    context.fillStyle = 'rgba(186,230,253,0.85)';
    context.beginPath();
    context.arc(
      centerX + Math.cos(counterAngle) * innerRadius,
      centerY + Math.sin(counterAngle) * innerRadius,
      Math.max(1.5, titleSize * 0.04),
      0,
      Math.PI * 2,
    );
    context.fill();
  }

  private ensureStars(width: number, height: number): void {
    if (this.starsWidth === width && this.starsHeight === height && this.stars.length > 0) {
      return;
    }
    const random = createRandom(0x53544152);
    const count = Math.min(160, Math.max(56, Math.round((width * height) / 5200)));
    this.stars = Array.from({ length: count }, () => {
      const colorIndex = Math.floor(random() * STAR_COLORS.length);
      return {
        x: random(),
        y: random(),
        radius: 0.5 + random() * 1.25,
        phase: random() * Math.PI * 2,
        speed: 0.6 + random() * 1.8,
        brightness: 0.35 + random() * 0.65,
        color: STAR_COLORS[colorIndex] ?? '#e2e8f0',
      };
    });
    this.starsWidth = width;
    this.starsHeight = height;
  }
}
