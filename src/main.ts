import { Game } from './core/Game.ts';
import { BootScene } from './scenes/BootScene.ts';

const game = new Game(new BootScene());
game.start();
