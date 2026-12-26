import { describe, it } from 'vitest';
import { collisionCases, full, hardscape, scan } from './fixtures/fish-world.js';

describe('桌面端鱼群：60 秒逐帧零穿模', () => {
  const real = hardscape(scan);
  if(real) collisionCases('扫描网格', real, full ? [1, 40] : [1]);
  else it.skip('扫描网格：desktop/public/assets 未下载，先运行 npm run assets', () => {});
});
