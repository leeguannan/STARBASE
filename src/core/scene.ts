import type { RenderContext } from './render-context.ts';
import type { Viewport } from './viewport.ts';

/** 每次 update 收到的帧信息。 */
export interface Frame {
  /** 本帧推进的秒数，已做上限收敛，范围 [0, maxFrameDeltaMs / 1000] */
  readonly deltaSeconds: number;
  /** 自启动以来累计推进的秒数（隐藏期间不计入） */
  readonly elapsedSeconds: number;
}

/** 场景接口：引擎只负责推进时间与调用渲染，场景自行组织状态。 */
export interface Scene {
  update(frame: Frame): void;
  render(context: RenderContext, viewport: Viewport): void;
}
