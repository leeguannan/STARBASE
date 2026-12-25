import { hexA, type Ctx } from '../render/CanvasKit';

export type IconName =
  | 'home' | 'hangar' | 'missions' | 'orbit' | 'supplies'
  | 'cash' | 'science' | 'rep' | 'gear' | 'rocket' | 'contract' | 'station'
  | 'factory' | 'transport' | 'vab' | 'cryo' | 'asds' | 'pad2'
  | 'tech-propulsion' | 'tech-structure' | 'tech-automation' | 'tech-deepspace'
  | 'crew' | 'calendar' | 'chest' | 'boost' | 'clock' | 'offline' | 'lock' | 'check'
  | 'play' | 'close' | 'arrow-right' | 'medal' | 'warning' | 'radar' | 'shield' | 'flame'
  | 'satellite' | 'core' | 'solar' | 'lab' | 'refuel' | 'obs' | 'ttcd' | 'flight' | 'landing' | 'prestige'
  | 'star' | 'gift';

/**
 * 100% 程序化 Canvas 2D 矢量蓝图图标库。
 * 所有图标在 100×100 归一化坐标中绘制，再按 (cx,cy,size) 缩放；无任何位图或实心占位方块。
 */
export function drawIcon(ctx: Ctx, name: IconName, cx: number, cy: number, size: number, color: string, lw = 2.8): void {
  const s = size / 100;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(s, s);
  ctx.lineWidth = Math.max(1.2, lw / s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.fillStyle = hexA(color, 0.14);
  drawGlyph(ctx, name, color);
  ctx.restore();
}

function poly(ctx: Ctx, pts: number[][], close = true, fill = false): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  if (close) ctx.closePath();
  if (fill) ctx.fill();
  ctx.stroke();
}

function line(ctx: Ctx, x1: number, y1: number, x2: number, y2: number): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function circ(ctx: Ctx, x: number, y: number, r: number, fill = false): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (fill) ctx.fill();
  ctx.stroke();
}

function drawGlyph(ctx: Ctx, name: IconName, color: string): void {
  switch (name) {
    case 'home': {
      // 发射塔与火箭
      poly(ctx, [[18, 84], [18, 34], [42, 34], [42, 84]], false);
      line(ctx, 18, 48, 42, 48);
      line(ctx, 24, 34, 24, 18);
      line(ctx, 24, 18, 36, 18);
      line(ctx, 36, 18, 36, 26);
      poly(ctx, [[64, 12], [76, 28], [76, 62], [64, 78], [52, 62], [52, 28]]);
      circ(ctx, 64, 38, 5.5);
      poly(ctx, [[54, 62], [46, 76], [54, 72]]);
      poly(ctx, [[74, 62], [82, 76], [74, 72]]);
      poly(ctx, [[58, 80], [64, 94], [70, 80]], false);
      line(ctx, 12, 88, 90, 88);
      break;
    }
    case 'hangar': {
      // 机库内火箭 + 测量标尺
      poly(ctx, [[18, 88], [18, 46], [50, 18], [82, 46], [82, 88]]);
      poly(ctx, [[50, 34], [60, 52], [60, 76], [50, 84], [40, 76], [40, 52]]);
      circ(ctx, 50, 52, 4.2);
      poly(ctx, [[42, 70], [34, 80], [42, 78]], false);
      poly(ctx, [[58, 70], [66, 80], [58, 78]], false);
      line(ctx, 24, 88, 32, 88);
      line(ctx, 68, 88, 76, 88);
      break;
    }
    case 'missions': {
      // 任务板 + 勾选 + 火箭徽记
      poly(ctx, [[24, 20], [68, 20], [68, 82], [24, 82]]);
      poly(ctx, [[36, 14], [56, 14], [56, 26], [36, 26]]);
      line(ctx, 34, 42, 42, 50);
      line(ctx, 42, 50, 54, 36);
      line(ctx, 34, 64, 58, 64);
      line(ctx, 34, 74, 50, 74);
      poly(ctx, [[76, 34], [88, 58], [76, 82], [70, 70], [70, 46]]);
      circ(ctx, 79, 58, 3);
      break;
    }
    case 'orbit': {
      circ(ctx, 50, 48, 20);
      poly(ctx, [[26, 46], [18, 30], [30, 34]], false);
      poly(ctx, [[74, 46], [82, 30], [70, 34]], false);
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(50, 58, 44, 12, -0.32, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      circ(ctx, 84, 42, 4.5, true);
      line(ctx, 36, 82, 64, 82);
      break;
    }
    case 'supplies': {
      // 补给箱 + 星芒
      poly(ctx, [[20, 38], [50, 24], [80, 38], [80, 74], [50, 88], [20, 74]]);
      poly(ctx, [[20, 38], [50, 52], [80, 38]], false);
      line(ctx, 50, 52, 50, 88);
      line(ctx, 35, 31, 65, 45);
      poly(ctx, [[50, 58], [53, 66], [61, 69], [53, 72], [50, 80], [47, 72], [39, 69], [47, 66]], true, true);
      break;
    }
    case 'cash': {
      circ(ctx, 50, 50, 35);
      circ(ctx, 50, 50, 26);
      poly(ctx, [[50, 31], [56, 44], [70, 46], [59, 56], [62, 70], [50, 63], [38, 70], [41, 56], [30, 46], [44, 44]]);
      break;
    }
    case 'science': {
      // 原子轨道
      circ(ctx, 50, 50, 7, true);
      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.translate(50, 50);
        ctx.rotate((i * Math.PI) / 3);
        ctx.beginPath();
        ctx.ellipse(0, 0, 40, 15, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      circ(ctx, 78, 36, 3.5, true);
      break;
    }
    case 'rep': {
      poly(ctx, [[50, 12], [80, 24], [78, 56], [66, 76], [50, 90], [34, 76], [22, 56], [20, 24]]);
      poly(ctx, [[50, 30], [56, 44], [71, 46], [60, 56], [63, 71], [50, 64], [37, 71], [40, 56], [29, 46], [44, 44]]);
      break;
    }
    case 'gear': {
      circ(ctx, 50, 50, 13);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const x1 = 50 + Math.cos(a) * 22;
        const y1 = 50 + Math.sin(a) * 22;
        const x2 = 50 + Math.cos(a) * 34;
        const y2 = 50 + Math.sin(a) * 34;
        line(ctx, x1, y1, x2, y2);
        circ(ctx, x2, y2, 4.5, true);
      }
      circ(ctx, 50, 50, 28);
      break;
    }
    case 'rocket': {
      ctx.save();
      ctx.translate(50, 50);
      ctx.rotate(0.65);
      poly(ctx, [[0, -46], [17, -16], [17, 22], [0, 34], [-17, 22], [-17, -16]]);
      circ(ctx, 0, -10, 7);
      poly(ctx, [[-17, 12], [-31, 32], [-17, 28]], false);
      poly(ctx, [[17, 12], [31, 32], [17, 28]], false);
      poly(ctx, [[-8, 35], [-11, 48], [0, 40], [11, 48], [8, 35]], false);
      ctx.restore();
      break;
    }
    case 'contract': {
      poly(ctx, [[24, 14], [66, 14], [76, 24], [76, 88], [24, 88]]);
      poly(ctx, [[66, 14], [66, 26], [76, 26]], false);
      line(ctx, 34, 40, 66, 40);
      line(ctx, 34, 54, 66, 54);
      line(ctx, 34, 68, 52, 68);
      circ(ctx, 66, 72, 12, true);
      line(ctx, 60, 72, 64, 76);
      line(ctx, 64, 76, 72, 67);
      break;
    }
    case 'station': {
      // 模块化空间站
      ctx.save();
      ctx.translate(50, 50);
      ctx.rotate(-0.28);
      ctx.fillRect(-14, -9, 28, 18);
      ctx.strokeRect(-14, -9, 28, 18);
      ctx.fillRect(-66, -13, 42, 26);
      ctx.strokeRect(-66, -13, 42, 26);
      ctx.fillRect(24, -13, 42, 26);
      ctx.strokeRect(24, -13, 42, 26);
      for (let i = -58; i < -30; i += 12) line(ctx, i, -13, i, 13);
      for (let i = 32; i < 62; i += 12) line(ctx, i, -13, i, 13);
      line(ctx, -24, 0, -14, 0);
      line(ctx, 14, 0, 24, 0);
      circ(ctx, 0, -24, 8);
      line(ctx, 0, -16, 0, -9);
      ctx.restore();
      break;
    }
    case 'factory': {
      poly(ctx, [[12, 86], [12, 46], [32, 32], [32, 46], [52, 32], [52, 46], [72, 32], [72, 46], [88, 46], [88, 86]]);
      line(ctx, 26, 68, 42, 68);
      line(ctx, 26, 78, 42, 78);
      line(ctx, 60, 62, 60, 86);
      line(ctx, 60, 62, 66, 52);
      line(ctx, 78, 62, 78, 86);
      line(ctx, 78, 62, 84, 52);
      line(ctx, 8, 88, 92, 88);
      break;
    }
    case 'transport': {
      line(ctx, 10, 76, 90, 76);
      line(ctx, 10, 86, 90, 86);
      for (let i = 16; i < 86; i += 14) line(ctx, i, 76, i + 7, 86);
      poly(ctx, [[22, 62], [22, 30], [50, 20], [66, 30], [66, 62]]);
      circ(ctx, 36, 64, 8, true);
      circ(ctx, 58, 64, 8, true);
      line(ctx, 70, 38, 88, 38);
      line(ctx, 82, 32, 88, 38);
      line(ctx, 82, 44, 88, 38);
      break;
    }
    case 'vab': {
      poly(ctx, [[18, 88], [18, 34], [26, 34], [26, 24], [74, 24], [74, 34], [82, 34], [82, 88]]);
      poly(ctx, [[38, 88], [38, 52], [50, 40], [62, 52], [62, 88]]);
      line(ctx, 50, 40, 50, 88);
      poly(ctx, [[58, 30], [58, 16], [66, 16], [62, 22], [68, 22], [64, 28], [58, 28]], false);
      line(ctx, 10, 88, 90, 88);
      break;
    }
    case 'cryo': {
      circ(ctx, 38, 48, 24);
      line(ctx, 38, 24, 38, 72);
      ctx.beginPath();
      ctx.ellipse(38, 48, 11, 24, 0, 0, Math.PI * 2);
      ctx.stroke();
      poly(ctx, [[66, 26], [84, 26], [84, 72], [66, 72]], true);
      line(ctx, 66, 38, 84, 38);
      line(ctx, 66, 60, 84, 60);
      line(ctx, 75, 26, 75, 14);
      circ(ctx, 75, 11, 3.5, true);
      circ(ctx, 32, 84, 4, true);
      circ(ctx, 50, 90, 5, true);
      circ(ctx, 18, 78, 3.5, true);
      break;
    }
    case 'asds': {
      poly(ctx, [[10, 62], [26, 82], [80, 82], [90, 62]]);
      line(ctx, 8, 58, 92, 58);
      line(ctx, 20, 70, 56, 70);
      poly(ctx, [[40, 58], [40, 30], [56, 22], [68, 30], [68, 58]]);
      line(ctx, 54, 58, 54, 24);
      line(ctx, 26, 48, 34, 48);
      line(ctx, 26, 54, 34, 54);
      circ(ctx, 54, 46, 4.5);
      break;
    }
    case 'pad2': {
      // 2 号工位 + 测控雷达碟
      poly(ctx, [[14, 88], [14, 66], [48, 66], [48, 88]], false);
      line(ctx, 22, 78, 40, 78);
      circ(ctx, 74, 44, 22);
      line(ctx, 60, 58, 74, 44);
      line(ctx, 74, 44, 82, 22);
      line(ctx, 74, 44, 88, 60);
      line(ctx, 74, 66, 74, 80);
      line(ctx, 62, 82, 86, 82);
      circ(ctx, 82, 22, 4, true);
      break;
    }
    case 'tech-propulsion': {
      // 发动机喷管 + 尾焰
      poly(ctx, [[34, 18], [66, 18], [64, 42], [78, 62], [22, 62], [36, 42]]);
      line(ctx, 30, 28, 70, 28);
      poly(ctx, [[32, 26], [22, 30], [18, 42]], false);
      poly(ctx, [[68, 26], [78, 30], [82, 42]], false);
      poly(ctx, [[38, 70], [44, 82], [50, 92], [56, 82], [62, 70]], false);
      poly(ctx, [[46, 70], [50, 80], [54, 70]], false);
      break;
    }
    case 'tech-structure': {
      // 桁架与复合材料网格
      poly(ctx, [[18, 24], [82, 24], [82, 78], [18, 78]]);
      line(ctx, 18, 24, 50, 78);
      line(ctx, 50, 24, 18, 78);
      line(ctx, 82, 24, 50, 78);
      line(ctx, 50, 24, 82, 78);
      line(ctx, 50, 24, 50, 78);
      circ(ctx, 18, 24, 5, true);
      circ(ctx, 82, 24, 5, true);
      circ(ctx, 18, 78, 5, true);
      circ(ctx, 82, 78, 5, true);
      break;
    }
    case 'tech-automation': {
      // 机械臂 + 齿轮
      circ(ctx, 28, 72, 14);
      circ(ctx, 28, 72, 5, true);
      line(ctx, 38, 62, 60, 34);
      circ(ctx, 61, 32, 8, true);
      line(ctx, 66, 30, 86, 42);
      line(ctx, 86, 42, 80, 56);
      line(ctx, 78, 54, 88, 58);
      line(ctx, 80, 44, 90, 40);
      line(ctx, 14, 88, 48, 88);
      break;
    }
    case 'tech-deepspace': {
      // 行星轨道 + 深空探测器
      circ(ctx, 48, 54, 22);
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(48, 54, 42, 13, -0.35, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      circ(ctx, 80, 32, 5, true);
      line(ctx, 38, 40, 50, 32);
      line(ctx, 50, 32, 56, 46);
      line(ctx, 38, 40, 56, 46);
      line(ctx, 56, 46, 46, 66);
      line(ctx, 46, 66, 38, 40);
      break;
    }
    case 'crew': {
      circ(ctx, 50, 34, 16);
      ctx.beginPath();
      ctx.arc(50, 88, 34, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
      poly(ctx, [[42, 54], [50, 66], [58, 54]], false);
      line(ctx, 50, 66, 50, 80);
      break;
    }
    case 'calendar': {
      poly(ctx, [[18, 24], [82, 24], [82, 86], [18, 86]]);
      line(ctx, 18, 42, 82, 42);
      line(ctx, 32, 16, 32, 32);
      line(ctx, 68, 16, 68, 32);
      line(ctx, 34, 62, 44, 72);
      line(ctx, 44, 72, 64, 52);
      break;
    }
    case 'chest': {
      poly(ctx, [[16, 44], [26, 28], [74, 28], [84, 44], [84, 84], [16, 84]]);
      line(ctx, 16, 48, 84, 48);
      poly(ctx, [[42, 48], [42, 60], [58, 60], [58, 48]]);
      circ(ctx, 50, 54, 3.5, true);
      line(ctx, 26, 36, 74, 36);
      break;
    }
    case 'boost':
    case 'play': {
      poly(ctx, [[34, 16], [34, 84], [84, 50]]);
      line(ctx, 14, 24, 24, 24);
      line(ctx, 10, 42, 20, 42);
      line(ctx, 14, 60, 24, 60);
      break;
    }
    case 'clock':
    case 'offline': {
      circ(ctx, 50, 50, 36);
      line(ctx, 50, 50, 50, 26);
      line(ctx, 50, 50, 68, 60);
      circ(ctx, 50, 50, 4.5, true);
      line(ctx, 50, 10, 50, 16);
      line(ctx, 50, 84, 50, 90);
      break;
    }
    case 'lock': {
      poly(ctx, [[24, 46], [76, 46], [76, 88], [24, 88]]);
      ctx.beginPath();
      ctx.arc(50, 46, 19, Math.PI, Math.PI * 2);
      ctx.stroke();
      circ(ctx, 50, 64, 6, true);
      line(ctx, 50, 64, 50, 76);
      break;
    }
    case 'check': {
      poly(ctx, [[16, 52], [40, 76], [84, 26]], false);
      break;
    }
    case 'close': {
      line(ctx, 24, 24, 76, 76);
      line(ctx, 76, 24, 24, 76);
      break;
    }
    case 'arrow-right': {
      line(ctx, 16, 50, 82, 50);
      poly(ctx, [[56, 24], [82, 50], [56, 76]], false);
      break;
    }
    case 'medal': {
      poly(ctx, [[32, 10], [42, 36], [58, 36], [68, 10]], false);
      circ(ctx, 50, 60, 28);
      circ(ctx, 50, 60, 18);
      poly(ctx, [[50, 46], [54, 56], [65, 58], [57, 66], [59, 77], [50, 71], [41, 77], [43, 66], [35, 58], [46, 56]]);
      break;
    }
    case 'star': {
      poly(ctx, [[50, 10], [62, 38], [92, 41], [70, 61], [76, 90], [50, 76], [24, 90], [30, 61], [8, 41], [38, 38]]);
      break;
    }
    case 'gift': {
      poly(ctx, [[14, 42], [86, 42], [86, 60], [14, 60]]);
      poly(ctx, [[22, 60], [22, 88], [78, 88], [78, 60]]);
      line(ctx, 50, 42, 50, 88);
      poly(ctx, [[50, 42], [32, 18], [22, 28], [38, 42]], false);
      poly(ctx, [[50, 42], [68, 18], [78, 28], [62, 42]], false);
      break;
    }
    case 'warning': {
      poly(ctx, [[50, 14], [90, 82], [10, 82]]);
      line(ctx, 50, 38, 50, 60);
      circ(ctx, 50, 72, 3.5, true);
      break;
    }
    case 'radar': {
      circ(ctx, 50, 50, 36);
      circ(ctx, 50, 50, 23);
      circ(ctx, 50, 50, 10);
      line(ctx, 50, 50, 78, 30);
      circ(ctx, 68, 38, 4, true);
      line(ctx, 50, 8, 50, 14);
      line(ctx, 8, 50, 14, 50);
      break;
    }
    case 'shield': {
      poly(ctx, [[50, 12], [82, 24], [80, 56], [68, 76], [50, 90], [32, 76], [20, 56], [18, 24]]);
      poly(ctx, [[50, 28], [56, 42], [70, 44], [60, 54], [63, 68], [50, 62], [37, 68], [40, 54], [30, 44], [44, 42]]);
      break;
    }
    case 'flame': {
      poly(ctx, [[52, 8], [68, 32], [78, 50], [74, 70], [58, 86], [42, 88], [26, 74], [22, 54], [34, 36], [38, 56], [46, 40]]);
      poly(ctx, [[52, 48], [60, 62], [56, 76], [46, 78], [38, 66], [44, 56]], false);
      break;
    }
    case 'satellite': {
      ctx.save();
      ctx.translate(50, 50);
      ctx.rotate(0.45);
      poly(ctx, [[-14, -14], [14, -14], [14, 14], [-14, 14]]);
      poly(ctx, [[-14, 0], [-38, 0], [-38, -18], [-14, -18]]);
      poly(ctx, [[14, 0], [38, 0], [38, 18], [14, 18]]);
      ctx.beginPath();
      ctx.arc(0, 26, 15, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
      line(ctx, 0, 14, 0, 26);
      ctx.restore();
      break;
    }
    case 'core': {
      ctx.save();
      ctx.translate(50, 50);
      ctx.rotate(-0.35);
      poly(ctx, [[-36, -14], [-14, -14], [-14, 14], [-36, 14]]);
      poly(ctx, [[14, -14], [36, -14], [36, 14], [14, 14]]);
      ctx.fillRect(-14, -22, 28, 44);
      ctx.strokeRect(-14, -22, 28, 44);
      line(ctx, -14, 0, 14, 0);
      ctx.restore();
      break;
    }
    case 'solar': {
      ctx.save();
      ctx.translate(50, 50);
      ctx.rotate(-0.2);
      ctx.fillRect(-42, -22, 34, 44);
      ctx.strokeRect(-42, -22, 34, 44);
      ctx.fillRect(8, -22, 34, 44);
      ctx.strokeRect(8, -22, 34, 44);
      line(ctx, -8, 0, 8, 0);
      for (let y = -8; y <= 12; y += 12) {
        line(ctx, -42, y, -8, y);
        line(ctx, 8, y, 42, y);
      }
      ctx.restore();
      break;
    }
    case 'lab': {
      poly(ctx, [[34, 16], [66, 16], [66, 28], [54, 28], [54, 42], [82, 78], [82, 86], [18, 86], [18, 78], [46, 42], [46, 28], [34, 28]]);
      line(ctx, 30, 70, 70, 70);
      circ(ctx, 42, 62, 4, true);
      circ(ctx, 58, 78, 3, true);
      break;
    }
    case 'refuel': {
      poly(ctx, [[26, 22], [60, 22], [60, 76], [26, 76]]);
      line(ctx, 26, 36, 60, 36);
      line(ctx, 26, 58, 60, 58);
      circ(ctx, 43, 47, 6, true);
      line(ctx, 60, 34, 82, 34);
      line(ctx, 82, 34, 82, 66);
      poly(ctx, [[76, 60], [82, 74], [88, 60]], false);
      line(ctx, 14, 84, 86, 84);
      break;
    }
    case 'obs': {
      circ(ctx, 50, 50, 38);
      circ(ctx, 50, 50, 28);
      poly(ctx, [[22, 26], [78, 74]], false);
      poly(ctx, [[26, 18], [42, 20], [30, 34]], false);
      circ(ctx, 66, 32, 4.5, true);
      break;
    }
    case 'ttcd': {
      circ(ctx, 50, 50, 38);
      poly(ctx, [[50, 44], [78, 22], [60, 54], [36, 72]], true, true);
      line(ctx, 50, 50, 30, 30);
      circ(ctx, 50, 50, 5);
      break;
    }
    case 'flight': {
      poly(ctx, [[50, 8], [66, 34], [66, 64], [50, 78], [34, 64], [34, 34]]);
      circ(ctx, 50, 36, 7);
      poly(ctx, [[34, 54], [22, 72], [34, 68]], false);
      poly(ctx, [[66, 54], [78, 72], [66, 68]], false);
      poly(ctx, [[42, 78], [50, 94], [58, 78]], false);
      line(ctx, 44, 44, 56, 44);
      break;
    }
    case 'landing': {
      poly(ctx, [[12, 60], [30, 80], [78, 80], [90, 60]]);
      line(ctx, 10, 56, 92, 56);
      poly(ctx, [[50, 8], [62, 28], [62, 56], [50, 66], [38, 56], [38, 28]]);
      line(ctx, 50, 66, 50, 88);
      line(ctx, 50, 88, 38, 88);
      line(ctx, 50, 88, 62, 88);
      circ(ctx, 50, 32, 5);
      line(ctx, 38, 56, 28, 68);
      line(ctx, 62, 56, 72, 68);
      break;
    }
    case 'prestige': {
      // 星云与跨代星环
      circ(ctx, 50, 44, 18);
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.ellipse(50, 52, 42 - i * 3, 12, -0.25, 0, Math.PI * 2);
        ctx.stroke();
      }
      poly(ctx, [[24, 22], [30, 32], [40, 30], [33, 38], [35, 48], [24, 42], [13, 48], [15, 38], [8, 30], [18, 32]], true, true);
      break;
    }
    default: {
      // 兜底：蓝图十字准星（仍为矢量线稿）
      circ(ctx, 50, 50, 30);
      line(ctx, 50, 10, 50, 90);
      line(ctx, 10, 50, 90, 50);
    }
  }
}

export function facilityIcon(id: string): IconName {
  switch (id) {
    case 'pad1': return 'home';
    case 'factory': return 'factory';
    case 'transport': return 'transport';
    case 'vab': return 'vab';
    case 'cryo': return 'cryo';
    case 'asds': return 'asds';
    default: return 'pad2';
  }
}

/** R2 科技树分组图标：通用 / 工厂 / 发射 / 货运 / 回收，未知分支回落到通用齿轮。 */
export function branchIcon(branch: string): IconName {
  switch (branch) {
    case 'common': return 'boost';
    case 'factory': return 'factory';
    case 'launch': return 'rocket';
    case 'cargo': return 'transport';
    case 'recovery': return 'landing';
    default: return 'gear';
  }
}

export function stationIcon(id: string): IconName {
  switch (id) {
    case 'core': return 'core';
    case 'solar': return 'solar';
    case 'lab': return 'lab';
    case 'refuel': return 'refuel';
    case 'obs': return 'obs';
    default: return 'ttcd';
  }
}

export function crewClassIcon(cls: string): IconName {
  switch (cls) {
    case 'designer': return 'tech-structure';
    case 'propulsion': return 'tech-propulsion';
    case 'assembly': return 'tech-automation';
    default: return 'flight';
  }
}
