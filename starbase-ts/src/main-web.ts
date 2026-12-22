import { WebPlatform } from './platform/WebPlatform';
import { TESTING_ECONOMY, testingEconomyBadge } from './config/economy';

const canvas = document.getElementById('game') as HTMLCanvasElement | null;
if (!canvas) throw new Error('Canvas #game not found');
const platform = new WebPlatform(canvas);
const ctx = platform.ctx;

function drawBoot(): void {
  const w = 1080;
  const h = platform.safe.logicalHeight;
  const s = platform.scale;
  ctx.setTransform(s, 0, 0, s, 0, 0);
  ctx.fillStyle = '#07111F';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(71,209,255,0.08)';
  ctx.lineWidth = 2;
  for (let x = 0; x < w; x += 90) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += 90) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
    ctx.stroke();
  }
  ctx.fillStyle = '#F2B84B';
  ctx.font = '700 68px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.fillText('星港轨道计划', 60, platform.safe.top + 130);
  ctx.fillStyle = '#47D1FF';
  ctx.font = '600 28px "SF Mono",Menlo,monospace';
  ctx.fillText('PROJECT STARBASE · CANVAS 2D CORE ONLINE', 60, platform.safe.top + 188);
  ctx.fillStyle = '#9FB7D0';
  ctx.font = '400 30px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.fillText(testingEconomyBadge(TESTING_ECONOMY), 60, platform.safe.top + 246);
}

platform.onResize(drawBoot);
drawBoot();
