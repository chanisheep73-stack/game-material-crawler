/**
 * Steam 爬虫骨架（阶段二）
 *
 * 目标：调用 Steam 公开 API（无需 Playwright）
 * 现阶段：返回占位响应（避免覆盖前端已有的"Steam 一键导入"逻辑）
 *
 * 入参 task: { game: '黑神话悟空', steamId: '2358720' }
 * 出参:     { images: [{ url, thumbUrl, width, height, title }] }
 */

const { mockSteamResponse } = require('./_mock');

async function crawl(task) {
  const { game, steamId } = task;
  if (!steamId) throw new Error('Steam 爬虫需要提供 steamId（游戏的 app id）');

  console.log(`  [steam] steamId=${steamId} game=${game}`);

  // TODO 阶段六：调 https://store.steampowered.com/api/appdetails?appids=2358720
  // 真实接口 + CORS 已经在前端有 cloudflare worker 兜底
  return mockSteamResponse(task);
}

module.exports = { crawl };
