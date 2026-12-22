import { App } from './ui/App';
import { WeChatPlatform } from './platform/WeChatPlatform';

/** 微信小游戏入口：不引用任何 DOM 全局，仅依赖 wx.* 运行时。 */
const platform = new WeChatPlatform();
const app = new App(platform);
const g = globalThis as unknown as { __STARBASE_DEBUG__?: unknown };
g.__STARBASE_DEBUG__ = { app, platform };
app.start();
