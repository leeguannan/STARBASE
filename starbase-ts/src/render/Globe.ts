/**
 * R4 · 3D 线框蓝图地球仪（纯 Canvas 2D 数学投影渲染器，零第三方依赖）。
 *
 * 设计红线（延续 src/ui/design.ts 的极简工程蓝图系统）：
 *  - 深午夜蓝黑底 `#060C14` 之上只放「细描边 + 极淡填充」，线宽恒定 1–1.6px；
 *  - 主色扁平翠绿 `#17C983`（航天器当前位置）、高亮科技青 `#29C7E8`（网格/轨道/锚点）、
 *    冰白 `#E8F2FA`（正面标签）、次要灰 `#6C879E`（背面/次要说明）；
 *  - 禁止圆角大药丸、禁止大面积渐变、禁止 WebGL / three.js / 任何外部库。
 *
 * 投影模型（工程制图标准的正交视图 + 独立深度因子）：
 *  1. 地理坐标 → 单位球面坐标：x 轴指向 0° 经线赤道点，y 轴指向 90°E，z 轴指向北极；
 *  2. 自转 yaw：绕极轴 +Z 旋转，正 yaw 让地理要素在屏幕上向右移动；
 *  3. 俯仰 pitch：绕东轴（视图右轴）旋转，正 pitch 抬高相机、看到更多北半球；
 *  4. 视图基：右 = 东、上 = 北、朝向观察者 = 视线轴；
 *     屏幕坐标 x = cx + r·vx，y = cy − r·vy；
 *  5. 深度 z = vz ∈ [−1,1]：+1 是正对相机的球极点，−1 是背面极点；front = z > 0；
 *  6. scale = D/(D−z)：与深度绑定的透视因子（近大远小提示），恒 > 0。
 *
 * 为什么位置用正交投影而不是真透视：正交投影是工程蓝图的标准视图，并且能严格保证
 * 「同纬度、相差 180° 的两点，其屏幕 x 关于球心对称」这一硬性数学约束——真透视会把
 * 视深度换成到相机距离，背面点被压缩、正面点被放大，对称性会被打破。深度感由
 * scale、背/正面分级透明度、以及大气/轨道环的层次共同承担。
 */
import { clamp, drawText, hexA, type Ctx } from './CanvasKit';

/* ==========================================================================
 * 一、公开数据结构
 * ========================================================================== */

/** 球面上的一个站点（航天器/空间站/目的地）。 */
export interface GlobeAnchor {
  id: string;
  label: string;
  /** 纬度，度，-90..90 */
  lat: number;
  /** 经度，度，-180..180 */
  lon: number;
  /** 锚点描边色，默认科技青 */
  color?: string;
  /** 未解锁：暗色 + 虚线 */
  locked?: boolean;
  /** 角半径（度），默认 0 */
  radiusDeg?: number;
}

/** 一次绘制所需的完整视角快照。 */
export interface GlobeFrame {
  /** 球心屏幕 X */
  cx: number;
  /** 球心屏幕 Y */
  cy: number;
  /** 球半径（像素） */
  r: number;
  /** 自转偏航角（弧度） */
  yaw: number;
  /** 俯仰角（弧度），clamp 到 ±1.2 */
  pitch: number;
  /** 时间（秒），用于轨道环微动 */
  time: number;
}

/** 投影结果。 */
export interface GlobeProjection {
  x: number;
  y: number;
  /** 归一化深度，-1(背面) .. 1(正面) */
  z: number;
  /** 是否在可见半球 */
  front: boolean;
  /** 缩放透视因子（>0） */
  scale: number;
}

/** draw() 的可选外观参数。 */
export interface GlobeDrawOptions {
  atmosphereColor?: string;
  gridColor?: string;
  gridAlpha?: number;
  orbitTilt?: number;
  showOrbits?: boolean;
  labelColor?: string;
  showBackAnchors?: boolean;
}

/** 俯仰角下限（弧度）：再低会穿过极点、视图翻转。 */
export const GLOBE_MIN_PITCH = -1.2;
/** 俯仰角上限（弧度）。 */
export const GLOBE_MAX_PITCH = 1.2;

/* ==========================================================================
 * 二、原创常数（全部自命名，注释说明物理/数学含义）
 * ========================================================================== */

/** 角度换算：1 度 = π/180 弧度。 */
const DEG_TO_RAD = Math.PI / 180;
/** 整圈弧度：用于轨道环参数化。 */
const FULL_TURN_RAD = Math.PI * 2;

/** 相机距离（以球半径为单位）：深度透视因子 scale = D/(D−z) 的强度基准。 */
const GLOBE_CAMERA_DEPTH = 6.5;

/** 网格：纬线（平行圈）间隔与条数，11 条含赤道。 */
const GRID_PARALLEL_STEP_DEG = 15;
const GRID_PARALLEL_COUNT = 11;
/** 网格：经线（子午圈）间隔与条数，每 30° 一条共 12 条。 */
const GRID_MERIDIAN_STEP_DEG = 30;
const GRID_MERIDIAN_COUNT = 12;
/** 网格：每条线切分成线段的角步长（越小越圆滑，线段越多）。 */
const GRID_SEGMENT_STEP_DEG = 15;

/** 网格正面：线宽与透明度。 */
const GRID_FRONT_WIDTH = 1.3;
const GRID_FRONT_ALPHA = 0.55;
/** 网格背面：更细更淡，压低视觉噪声。 */
const GRID_BACK_WIDTH = 1;
const GRID_BACK_ALPHA = 0.18;
/** 赤道基准线：在正面网格之上再描一道更亮的参考圈。 */
const EQUATOR_ALPHA = 0.8;
const EQUATOR_WIDTH = 1.1;

/** 大气外缘：半径倍率（球体外）与逐层递减的透明度。 */
const ATMO_RADIUS_RATIOS = [1.06, 1.11, 1.16];
const ATMO_ALPHAS = [0.16, 0.09, 0.05];
const ATMO_WIDTH = 1;

/** 轨道环：条数、半径倍率（相对球半径）、各环倾角倍率。 */
const ORBIT_COUNT = 3;
const ORBIT_RADIUS_RATIOS = [1.34, 1.5, 1.66];
const ORBIT_TILT_MULTIPLIERS = [1, 1.9, 2.6];
/** 轨道默认倾角（弧度），倾角越大轨道环越"立"。 */
const ORBIT_TILT_DEFAULT = 0.32;
/** 轨道环椭圆的分段数（单环）。 */
const ORBIT_SEGMENT_COUNT = 48;
/** 轨道环上均布的刻度点数。 */
const ORBIT_TICK_COUNT = 10;
/** 轨道环虚线样式（px）。 */
const ORBIT_DASH_PATTERN = [5, 6];
/** 轨道环前/后半段的透明度差。 */
const ORBIT_FRONT_ALPHA = 0.5;
const ORBIT_BACK_ALPHA = 0.16;
/** 轨道刻度点。 */
const ORBIT_TICK_ALPHA = 0.55;
const ORBIT_TICK_RADIUS = 1.5;
/** 航天器沿轨道环移动的角速度（弧度/秒），刻意放慢。 */
const ORBIT_CRUISE_RATE = 0.22;
/** 各轨道环的初始相位错开（弧度），避免三个环的航天器重叠。 */
const ORBIT_PHASE_OFFSETS = [0, 2.1, 4.2];
/** 航天器标记：实心点 + 细描边环。 */
const SPACECRAFT_DOT_RADIUS = 2.2;
const SPACECRAFT_RING_RADIUS = 4.6;

/** 锚点：方块边长、中心实心点半径、命中判定半径。 */
const ANCHOR_BOX_SIZE = 10;
const ANCHOR_DOT_RADIUS = 2;
const ANCHOR_HIT_RADIUS = 16;
/** 背面锚点：极暗小点且不画标签，避免视觉噪声。 */
const ANCHOR_BACK_ALPHA = 0.22;
const ANCHOR_BACK_DOT_RADIUS = 1.6;
/** 锚点标签字号与坐标副标签字号。 */
const ANCHOR_LABEL_SIZE = 11;
const ANCHOR_COORD_SIZE = 9;
const ANCHOR_LABEL_GAP = 5;
/** 未解锁锚点的虚线方框样式。 */
const ANCHOR_LOCK_DASH = [3, 3];

/** 线段缓冲区容量（模块级预分配，运行期零分配）。 */
const GRID_BUFFER_SEGMENTS = 512;
const ORBIT_BUFFER_SEGMENTS = 64;

/** 墨色令牌：科技青（网格/轨道/锚点默认描边）。 */
const INK_TECH_CYAN = '#29C7E8';
/** 墨色令牌：翠绿（主操作色，航天器当前位置）。 */
const INK_JADE_GREEN = '#17C983';
/** 墨色令牌：冰白（正面标签文字）。 */
const INK_ICE_WHITE = '#E8F2FA';
/** 墨色令牌：次要灰（背面文字、坐标副标签）。 */
const INK_MUTED_SLATE = '#6C879E';
/** 墨色令牌：锁定灰（未解锁锚点）。 */
const INK_LOCK_SLATE = '#4A6076';
/** 墨色令牌：球体极淡填充（仅比底色亮一档，用于托住网格）。 */
const INK_DISC_FILL = '#08131F';

/* ==========================================================================
 * 三、静态几何表（模块级构造一次，运行期不再分配）
 * ========================================================================== */

/** 纬线集合：-75°…75° 每 15° 一条，共 11 条（含赤道 0°）。 */
const GRID_PARALLEL_LATS: number[] = (() => {
  const out: number[] = [];
  for (let i = 0; i < GRID_PARALLEL_COUNT; i++) {
    out.push(-75 + i * GRID_PARALLEL_STEP_DEG);
  }
  return out;
})();

/** 经线集合：0°…330° 每 30° 一条，共 12 条。 */
const GRID_MERIDIAN_LONS: number[] = (() => {
  const out: number[] = [];
  for (let i = 0; i < GRID_MERIDIAN_COUNT; i++) {
    out.push(i * GRID_MERIDIAN_STEP_DEG);
  }
  return out;
})();

/**
 * 纬线段表：[lat, lon1, lon2] 连续存放。
 * 每条纬线被切成 24 段（每段 15°），11 条共 264 段。
 */
const GRID_PARALLEL_SEGMENTS: Float32Array = (() => {
  const out: number[] = [];
  for (const lat of GRID_PARALLEL_LATS) {
    for (let lon = -180; lon < 180; lon += GRID_SEGMENT_STEP_DEG) {
      out.push(lat, lon, lon + GRID_SEGMENT_STEP_DEG);
    }
  }
  return new Float32Array(out);
})();

/**
 * 经线段表：[lon, lat1, lat2] 连续存放。
 * 每条经线被切成 12 段（每段 15°），12 条共 144 段。
 */
const GRID_MERIDIAN_SEGMENTS: Float32Array = (() => {
  const out: number[] = [];
  for (const lon of GRID_MERIDIAN_LONS) {
    for (let lat = -90; lat < 90; lat += GRID_SEGMENT_STEP_DEG) {
      out.push(lon, lat, lat + GRID_SEGMENT_STEP_DEG);
    }
  }
  return new Float32Array(out);
})();

/** 赤道基准线段表：只含 lat = 0 的 24 段，用于额外描一道更亮的参考圈。 */
const GRID_EQUATOR_SEGMENTS: Float32Array = (() => {
  const out: number[] = [];
  for (let lon = -180; lon < 180; lon += GRID_SEGMENT_STEP_DEG) {
    out.push(lon, lon + GRID_SEGMENT_STEP_DEG);
  }
  return new Float32Array(out);
})();

/* ==========================================================================
 * 四、运行期缓冲与草稿（全部模块级预分配，主循环零分配）
 * ========================================================================== */

/** 网格正面线段缓冲：每段 4 个数（x1,y1,x2,y2）。 */
const GRID_FRONT_SEGMENTS = new Float32Array(GRID_BUFFER_SEGMENTS * 4);
/** 网格背面线段缓冲。 */
const GRID_BACK_SEGMENTS = new Float32Array(GRID_BUFFER_SEGMENTS * 4);
/** 轨道前半段线段缓冲。 */
const ORBIT_FRONT_SEGMENTS = new Float32Array(ORBIT_BUFFER_SEGMENTS * 4);
/** 轨道后半段线段缓冲。 */
const ORBIT_BACK_SEGMENTS = new Float32Array(ORBIT_BUFFER_SEGMENTS * 4);

/** 投影草稿：避免每帧为每个点分配对象。 */
interface ProjScratch {
  x: number;
  y: number;
  z: number;
  front: boolean;
  scale: number;
}

const projScratchA: ProjScratch = { x: 0, y: 0, z: 0, front: false, scale: 1 };
const projScratchB: ProjScratch = { x: 0, y: 0, z: 0, front: false, scale: 1 };

/** 视图坐标草稿（轨道环用）。 */
interface ViewScratch {
  vx: number;
  vy: number;
  vz: number;
}

const viewScratchA: ViewScratch = { vx: 0, vy: 0, vz: 0 };
const viewScratchB: ViewScratch = { vx: 0, vy: 0, vz: 0 };

/* ==========================================================================
 * 五、投影内核
 * ========================================================================== */

/** 把经纬度规范化到合法范围（NaN 归零）。 */
function sanitizeLat(lat: number): number {
  if (!Number.isFinite(lat)) return 0;
  return clamp(lat, -90, 90);
}

/** 把经度规范化到 [-180, 180]。 */
function sanitizeLon(lon: number): number {
  if (!Number.isFinite(lon)) return 0;
  let v = ((lon + 180) % 360 + 360) % 360 - 180;
  if (v === -180 && lon > 0) v = 180;
  return v;
}

/**
 * 核心投影：地理坐标 → 屏幕坐标 + 归一化深度。
 * 全部计算走球面直角坐标，绕极轴自转、绕东轴俯仰，再投到视图基。
 */
function projectRaw(frame: GlobeFrame, latDeg: number, lonDeg: number, out: ProjScratch): void {
  const lat = sanitizeLat(latDeg) * DEG_TO_RAD;
  const lon = sanitizeLon(lonDeg) * DEG_TO_RAD;
  const cosLat = Math.cos(lat);

  // 单位球面坐标：x→0°经线赤道点，y→90°E，z→北极
  const x0 = cosLat * Math.cos(lon);
  const y0 = cosLat * Math.sin(lon);
  const z0 = Math.sin(lat);

  const yaw = Number.isFinite(frame.yaw) ? frame.yaw : 0;
  const pitch = clamp(Number.isFinite(frame.pitch) ? frame.pitch : 0, GLOBE_MIN_PITCH, GLOBE_MAX_PITCH);
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);

  // 自转：绕极轴 +Z 旋转 yaw
  const rx = x0 * cy - y0 * sy; // 朝向相机方向的中间量
  const ry = x0 * sy + y0 * cy; // 东向分量

  // 俯仰：绕东轴旋转 pitch，正 pitch 抬高相机
  const vx = ry; // 视图右（东）
  const vy = -rx * sp + z0 * cp; // 视图上（北）
  const vz = rx * cp + z0 * sp; // 视图朝观察者

  const r = Number.isFinite(frame.r) ? frame.r : 0;
  out.x = frame.cx + r * vx;
  out.y = frame.cy - r * vy;
  out.z = vz;
  out.front = vz > 0;
  out.scale = GLOBE_CAMERA_DEPTH / (GLOBE_CAMERA_DEPTH - vz);
}

/**
 * 把球面外的一个三维点（半径以球半径为单位）投到视图基。
 * 轨道环与球体共用同一套自转/俯仰，保证轨道"挂"在球上。
 */
function projectToView(
  px: number,
  py: number,
  pz: number,
  yaw: number,
  pitch: number,
  out: ViewScratch,
): void {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);

  const rx = px * cy - py * sy;
  const ry = px * sy + py * cy;

  out.vx = ry;
  out.vy = -rx * sp + pz * cp;
  out.vz = rx * cp + pz * sp;
}

/** 轨道环上参数 t（弧度）处的三维点：圆心在球心，平面由"抬升 tilt 的赤道方向"与"东轴"张成。 */
function orbitPoint(
  radius: number,
  tilt: number,
  t: number,
  yaw: number,
  pitch: number,
  out: ViewScratch,
): void {
  const ct = Math.cos(t);
  const st = Math.sin(t);
  const px = radius * ct * Math.cos(tilt);
  const py = radius * st;
  const pz = radius * ct * Math.sin(tilt);
  projectToView(px, py, pz, yaw, pitch, out);
}

/* ==========================================================================
 * 六、公开 API
 * ========================================================================== */

/**
 * 把经纬度投影到屏幕。
 * @param frame 当前视角快照
 * @param lat 纬度（度）
 * @param lon 经度（度）
 */
export function globeProject(frame: GlobeFrame, lat: number, lon: number): GlobeProjection {
  const out: GlobeProjection = { x: 0, y: 0, z: 0, front: false, scale: 1 };
  projectRaw(frame, lat, lon, out);
  return out;
}

/**
 * 命中测试：返回离指针最近的那个**正面**锚点 id；没有命中返回 null。
 * 背面锚点（front === false）永不命中，因为它们在球体另一侧。
 */
export function globeAnchorHit(
  frame: GlobeFrame,
  anchors: GlobeAnchor[],
  px: number,
  py: number,
): string | null {
  let bestId: string | null = null;
  let bestDist = Infinity;
  for (const a of anchors) {
    if (!a) continue;
    projectRaw(frame, a.lat, a.lon, projScratchA);
    if (!projScratchA.front) continue; // 背面锚点不参与命中
    const dx = px - projScratchA.x;
    const dy = py - projScratchA.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    // 角半径越大，命中范围越大（覆盖区也算可点）
    const extra = a.radiusDeg && a.radiusDeg > 0
      ? frame.r * projScratchA.scale * (a.radiusDeg * DEG_TO_RAD)
      : 0;
    const reach = ANCHOR_HIT_RADIUS + extra;
    if (dist <= reach && dist < bestDist) {
      bestDist = dist;
      bestId = a.id;
    }
  }
  return bestId;
}

/**
 * 格式化经纬度：`23.4°N / 118.1°E`。
 * 纬度 0 记作 N，经度 0 记作 E；小数一位；经度自动归一化到 [-180,180]。
 */
export function formatLatLon(lat: number, lon: number): string {
  const la = Number.isFinite(lat) ? lat : 0;
  const lo = sanitizeLon(lon);
  const ns = la >= 0 ? 'N' : 'S';
  const ew = lo >= 0 ? 'E' : 'W';
  return `${Math.abs(la).toFixed(1)}°${ns} / ${Math.abs(lo).toFixed(1)}°${ew}`;
}

/**
 * 地球仪渲染器：持有视角状态（自转/拖拽），并负责把球体画到 Canvas 2D 上。
 *
 * 注意：draw() 以传入的 frame.yaw / frame.pitch 为准，调用方需把本对象的
 * yaw / pitch 写入 frame（frame 是"当帧视角快照"）。
 */
export class GlobeRenderer {
  yaw: number;
  pitch: number;
  spinSpeed: number;

  /** 锚点坐标副标签缓存：按 id 缓存已格式化的经纬度，避免每帧拼字符串。 */
  private readonly coordCache = new Map<string, { lat: number; lon: number; text: string }>();

  constructor(opts: { yaw?: number; pitch?: number; spinSpeed?: number } = {}) {
    this.yaw = opts.yaw ?? 0;
    this.pitch = clamp(opts.pitch ?? 0, GLOBE_MIN_PITCH, GLOBE_MAX_PITCH);
    this.spinSpeed = opts.spinSpeed ?? 0.06;
  }

  /** 自动自转：dt 秒内 yaw 增加 spinSpeed × dt（弧度/秒，默认 0.06）。 */
  update(dtSec: number): void {
    if (!Number.isFinite(dtSec)) return;
    this.yaw += this.spinSpeed * dtSec;
  }

  /** 拖拽旋转：dxPx/dyPx 为屏幕像素位移，scale 为「像素 → 弧度」比例，默认 0.006。 */
  rotateBy(dxPx: number, dyPx: number, scale = 0.006): void {
    if (!Number.isFinite(dxPx) || !Number.isFinite(dyPx) || !Number.isFinite(scale)) return;
    this.yaw += dxPx * scale;
    this.pitch = clamp(this.pitch + dyPx * scale, GLOBE_MIN_PITCH, GLOBE_MAX_PITCH);
  }

  /** 归一化到默认视角（yaw = 0、pitch = 0）。 */
  reset(): void {
    this.yaw = 0;
    this.pitch = 0;
    this.coordCache.clear();
  }

  /** 绘制整个球体。 */
  draw(ctx: Ctx, frame: GlobeFrame, anchors: GlobeAnchor[], opts: GlobeDrawOptions = {}): void {
    const atmosphereColor = opts.atmosphereColor ?? INK_TECH_CYAN;
    const gridColor = opts.gridColor ?? INK_TECH_CYAN;
    const gridAlpha = opts.gridAlpha ?? GRID_FRONT_ALPHA;
    const labelColor = opts.labelColor ?? INK_ICE_WHITE;
    const showOrbits = opts.showOrbits ?? true;
    const showBackAnchors = opts.showBackAnchors ?? true;
    const orbitTilt = opts.orbitTilt ?? ORBIT_TILT_DEFAULT;

    this.drawAtmosphere(ctx, frame, atmosphereColor);
    this.drawDisc(ctx, frame, gridColor);
    this.drawGrid(ctx, frame, gridColor, gridAlpha);
    if (showOrbits) this.drawOrbits(ctx, frame, atmosphereColor, orbitTilt);
    this.drawAnchors(ctx, frame, anchors, labelColor, showBackAnchors);
  }

  /* ---------------------------------------------------------------- 层次 1：大气外缘 */
  private drawAtmosphere(ctx: Ctx, frame: GlobeFrame, color: string): void {
    ctx.save();
    ctx.lineWidth = ATMO_WIDTH;
    for (let i = 0; i < ATMO_RADIUS_RATIOS.length; i++) {
      ctx.strokeStyle = hexA(color, ATMO_ALPHAS[i]);
      ctx.beginPath();
      ctx.arc(frame.cx, frame.cy, frame.r * ATMO_RADIUS_RATIOS[i], 0, FULL_TURN_RAD);
      ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------------------------------------------------------------- 层次 2：球体托底 */
  private drawDisc(ctx: Ctx, frame: GlobeFrame, gridColor: string): void {
    ctx.save();
    ctx.fillStyle = hexA(INK_DISC_FILL, 0.62);
    ctx.beginPath();
    ctx.arc(frame.cx, frame.cy, frame.r, 0, FULL_TURN_RAD);
    ctx.fill();
    ctx.strokeStyle = hexA(gridColor, 0.42);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(frame.cx, frame.cy, frame.r, 0, FULL_TURN_RAD);
    ctx.stroke();
    ctx.restore();
  }

  /* ---------------------------------------------------------------- 层次 3：经纬网格 */
  private drawGrid(ctx: Ctx, frame: GlobeFrame, gridColor: string, gridAlpha: number): void {
    let frontCount = 0;
    let backCount = 0;

    // 纬线段
    const par = GRID_PARALLEL_SEGMENTS;
    for (let i = 0; i < par.length; i += 3) {
      const lat = par[i];
      projectRaw(frame, lat, par[i + 1], projScratchA);
      projectRaw(frame, lat, par[i + 2], projScratchB);
      if (appendSegment(GRID_FRONT_SEGMENTS, GRID_BACK_SEGMENTS, frontCount, backCount, projScratchA, projScratchB)) {
        frontCount++;
      } else {
        backCount++;
      }
    }

    // 经线段
    const mer = GRID_MERIDIAN_SEGMENTS;
    for (let i = 0; i < mer.length; i += 3) {
      const lon = mer[i];
      projectRaw(frame, lon, mer[i + 1], projScratchA);
      projectRaw(frame, lon, mer[i + 2], projScratchB);
      if (appendSegment(GRID_FRONT_SEGMENTS, GRID_BACK_SEGMENTS, frontCount, backCount, projScratchA, projScratchB)) {
        frontCount++;
      } else {
        backCount++;
      }
    }

    ctx.save();
    ctx.lineCap = 'butt';

    // 背面：更淡更细
    ctx.strokeStyle = hexA(gridColor, gridAlpha * (GRID_BACK_ALPHA / GRID_FRONT_ALPHA));
    ctx.lineWidth = GRID_BACK_WIDTH;
    strokeSegments(ctx, GRID_BACK_SEGMENTS, backCount);

    // 正面：主线
    ctx.strokeStyle = hexA(gridColor, gridAlpha);
    ctx.lineWidth = GRID_FRONT_WIDTH;
    strokeSegments(ctx, GRID_FRONT_SEGMENTS, frontCount);

    // 赤道基准线：单独再描一道更亮的参考圈（只描正面半圈，背面半圈仍走背面色）
    const eq = GRID_EQUATOR_SEGMENTS;
    ctx.strokeStyle = hexA(gridColor, Math.min(1, gridAlpha * EQUATOR_ALPHA));
    ctx.lineWidth = EQUATOR_WIDTH;
    ctx.beginPath();
    for (let i = 0; i < eq.length; i += 2) {
      projectRaw(frame, 0, eq[i], projScratchA);
      projectRaw(frame, 0, eq[i + 1], projScratchB);
      if ((projScratchA.z + projScratchB.z) * 0.5 < 0) continue;
      ctx.moveTo(projScratchA.x, projScratchA.y);
      ctx.lineTo(projScratchB.x, projScratchB.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  /* ---------------------------------------------------------------- 层次 4：倾斜轨道环 */
  private drawOrbits(ctx: Ctx, frame: GlobeFrame, color: string, tilt: number): void {
    const yaw = Number.isFinite(frame.yaw) ? frame.yaw : 0;
    const pitch = clamp(
      Number.isFinite(frame.pitch) ? frame.pitch : 0,
      GLOBE_MIN_PITCH,
      GLOBE_MAX_PITCH,
    );

    ctx.save();
    ctx.lineWidth = 1;
    ctx.setLineDash(ORBIT_DASH_PATTERN);

    for (let o = 0; o < ORBIT_COUNT; o++) {
      const radius = ORBIT_RADIUS_RATIOS[o];
      const ringTilt = tilt * ORBIT_TILT_MULTIPLIERS[o];
      let frontCount = 0;
      let backCount = 0;

      for (let i = 0; i < ORBIT_SEGMENT_COUNT; i++) {
        const t0 = (i / ORBIT_SEGMENT_COUNT) * FULL_TURN_RAD;
        const t1 = ((i + 1) / ORBIT_SEGMENT_COUNT) * FULL_TURN_RAD;
        orbitPoint(radius, ringTilt, t0, yaw, pitch, viewScratchA);
        const x0 = frame.cx + frame.r * viewScratchA.vx;
        const y0 = frame.cy - frame.r * viewScratchA.vy;
        const z0 = viewScratchA.vz;
        orbitPoint(radius, ringTilt, t1, yaw, pitch, viewScratchB);
        const x1 = frame.cx + frame.r * viewScratchB.vx;
        const y1 = frame.cy - frame.r * viewScratchB.vy;
        const z1 = viewScratchB.vz;

        const front = (z0 + z1) * 0.5 >= 0;
        const buf = front ? ORBIT_FRONT_SEGMENTS : ORBIT_BACK_SEGMENTS;
        const idx = (front ? frontCount : backCount) * 4;
        buf[idx] = x0;
        buf[idx + 1] = y0;
        buf[idx + 2] = x1;
        buf[idx + 3] = y1;
        if (front) frontCount++;
        else backCount++;
      }

      ctx.strokeStyle = hexA(color, ORBIT_FRONT_ALPHA);
      ctx.beginPath();
      for (let i = 0; i < frontCount; i++) {
        const idx = i * 4;
        ctx.moveTo(ORBIT_FRONT_SEGMENTS[idx], ORBIT_FRONT_SEGMENTS[idx + 1]);
        ctx.lineTo(ORBIT_FRONT_SEGMENTS[idx + 2], ORBIT_FRONT_SEGMENTS[idx + 3]);
      }
      ctx.stroke();

      ctx.strokeStyle = hexA(color, ORBIT_BACK_ALPHA);
      ctx.beginPath();
      for (let i = 0; i < backCount; i++) {
        const idx = i * 4;
        ctx.moveTo(ORBIT_BACK_SEGMENTS[idx], ORBIT_BACK_SEGMENTS[idx + 1]);
        ctx.lineTo(ORBIT_BACK_SEGMENTS[idx + 2], ORBIT_BACK_SEGMENTS[idx + 3]);
      }
      ctx.stroke();
    }

    ctx.setLineDash([]);

    // 刻度点 + 航天器当前位置
    for (let o = 0; o < ORBIT_COUNT; o++) {
      const radius = ORBIT_RADIUS_RATIOS[o];
      const ringTilt = tilt * ORBIT_TILT_MULTIPLIERS[o];

      ctx.fillStyle = hexA(color, ORBIT_TICK_ALPHA);
      for (let i = 0; i < ORBIT_TICK_COUNT; i++) {
        const t = (i / ORBIT_TICK_COUNT) * FULL_TURN_RAD;
        orbitPoint(radius, ringTilt, t, yaw, pitch, viewScratchA);
        ctx.beginPath();
        ctx.arc(frame.cx + frame.r * viewScratchA.vx, frame.cy - frame.r * viewScratchA.vy, ORBIT_TICK_RADIUS, 0, FULL_TURN_RAD);
        ctx.fill();
      }

      // 航天器：翠绿，随 time 沿环缓慢移动
      const craftT = frame.time * ORBIT_CRUISE_RATE + ORBIT_PHASE_OFFSETS[o];
      orbitPoint(radius, ringTilt, craftT, yaw, pitch, viewScratchA);
      const cx = frame.cx + frame.r * viewScratchA.vx;
      const cy = frame.cy - frame.r * viewScratchA.vy;
      ctx.strokeStyle = hexA(INK_JADE_GREEN, 0.75);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, SPACECRAFT_RING_RADIUS, 0, FULL_TURN_RAD);
      ctx.stroke();
      ctx.fillStyle = INK_JADE_GREEN;
      ctx.beginPath();
      ctx.arc(cx, cy, SPACECRAFT_DOT_RADIUS, 0, FULL_TURN_RAD);
      ctx.fill();
    }

    ctx.restore();
  }

  /* ---------------------------------------------------------------- 层次 5：锚点 */
  private drawAnchors(
    ctx: Ctx,
    frame: GlobeFrame,
    anchors: GlobeAnchor[],
    labelColor: string,
    showBackAnchors: boolean,
  ): void {
    const half = ANCHOR_BOX_SIZE * 0.5;
    for (const a of anchors) {
      if (!a) continue;
      projectRaw(frame, a.lat, a.lon, projScratchA);
      const p = projScratchA;

      if (!p.front) {
        // 背面：只画极暗小点，不画标签，避免视觉噪声
        if (!showBackAnchors) continue;
        ctx.save();
        ctx.fillStyle = hexA(INK_MUTED_SLATE, ANCHOR_BACK_ALPHA);
        ctx.beginPath();
        ctx.arc(p.x, p.y, ANCHOR_BACK_DOT_RADIUS, 0, FULL_TURN_RAD);
        ctx.fill();
        ctx.restore();
        continue;
      }

      const color = a.locked ? INK_LOCK_SLATE : (a.color ?? INK_TECH_CYAN);
      const strokeAlpha = a.locked ? 0.55 : 0.95;

      ctx.save();
      ctx.strokeStyle = hexA(color, strokeAlpha);
      ctx.lineWidth = 1;
      if (a.locked) ctx.setLineDash(ANCHOR_LOCK_DASH);
      ctx.beginPath();
      ctx.rect(p.x - half, p.y - half, ANCHOR_BOX_SIZE, ANCHOR_BOX_SIZE);
      ctx.stroke();
      if (a.locked) ctx.setLineDash([]);
      ctx.fillStyle = hexA(color, a.locked ? 0.6 : 1);
      ctx.beginPath();
      ctx.arc(p.x, p.y, ANCHOR_DOT_RADIUS, 0, FULL_TURN_RAD);
      ctx.fill();
      ctx.restore();

      // 角半径覆盖圈（细描边 + 极淡）
      if (a.radiusDeg && a.radiusDeg > 0) {
        const cover = frame.r * p.scale * (a.radiusDeg * DEG_TO_RAD);
        ctx.save();
        ctx.strokeStyle = hexA(color, 0.28);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, cover, 0, FULL_TURN_RAD);
        ctx.stroke();
        ctx.restore();
      }

      // 标签：右侧冰白文字 + 更小的坐标副标签（文本按 id 缓存，运行期不拼字符串）
      const labelX = p.x + half + ANCHOR_LABEL_GAP;
      drawText(ctx, a.label, labelX, p.y, {
        size: ANCHOR_LABEL_SIZE,
        color: a.locked ? INK_MUTED_SLATE : labelColor,
        alpha: a.locked ? 0.62 : 0.94,
        baseline: 'middle',
      });
      drawText(ctx, this.cachedCoord(a), labelX, p.y + ANCHOR_COORD_SIZE + 2, {
        size: ANCHOR_COORD_SIZE,
        color: INK_MUTED_SLATE,
        alpha: 0.55,
        mono: true,
        baseline: 'middle',
      });
    }
  }

  /** 取（并缓存）锚点的坐标副标签文本。 */
  private cachedCoord(a: GlobeAnchor): string {
    const hit = this.coordCache.get(a.id);
    if (hit && hit.lat === a.lat && hit.lon === a.lon) return hit.text;
    const text = formatLatLon(a.lat, a.lon);
    this.coordCache.set(a.id, { lat: a.lat, lon: a.lon, text });
    return text;
  }
}

/* ==========================================================================
 * 七、内部绘制工具
 * ========================================================================== */

/**
 * 把一段线写入正面/背面缓冲（按两端平均深度判定前后面）。
 * @returns true 表示写进了正面缓冲
 */
function appendSegment(
  frontBuf: Float32Array,
  backBuf: Float32Array,
  frontCount: number,
  backCount: number,
  a: ProjScratch,
  b: ProjScratch,
): boolean {
  const front = (a.z + b.z) * 0.5 >= 0;
  const buf = front ? frontBuf : backBuf;
  const idx = (front ? frontCount : backCount) * 4;
  buf[idx] = a.x;
  buf[idx + 1] = a.y;
  buf[idx + 2] = b.x;
  buf[idx + 3] = b.y;
  return front;
}

/** 把缓冲里的线段一次性描到画布上（单次 stroke 调用，效率最高）。 */
function strokeSegments(ctx: Ctx, buf: Float32Array, count: number): void {
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const idx = i * 4;
    ctx.moveTo(buf[idx], buf[idx + 1]);
    ctx.lineTo(buf[idx + 2], buf[idx + 3]);
  }
  ctx.stroke();
}
