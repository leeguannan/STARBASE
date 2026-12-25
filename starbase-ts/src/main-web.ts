import { App } from './ui/App';
import { WebPlatform } from './platform/WebPlatform';

/** Web 入口：唯一允许接触 DOM 的位置，微信打包不会引入此文件。 */
const canvas = document.getElementById('game') as HTMLCanvasElement | null;
if (!canvas) throw new Error('#game canvas not found');
const platform = new WebPlatform(canvas);
const app = new App(platform);
(window as unknown as { __STARBASE_DEBUG__: unknown }).__STARBASE_DEBUG__ = { app, platform };
app.start();
