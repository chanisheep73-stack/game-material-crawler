/**
 * 游戏官网爬虫 (阶段四: 真实抓取 + 智能降级)
 *
 * 目标：用 Playwright 访问官网首页 + 配置的子页, 提取大图
 *
 * 策略:
 *   1) 先尝试 require('playwright')
 *   2) 启动 chromium 失败 → 降级 mock
 *   3) 真实访问官网, 从 <img> 标签 + background-image 样式中提取大图
 *   4) minSize 过滤太小的图 (logo/icon)
 *
 * 入参 task: { game, url, subPages=[], minSize=800 }
 * 出参:     { images: [...], mode: 'real'|'mock'|'mock_fallback' }
 */

const { mockWebsiteResponse } = require('./_mock');

let playwright = null;
try {
  playwright = require('playwright');
} catch (e) {
  console.log('  [website] playwright 模块未安装, 降级 mock');
}

async function realCrawl(task) {
  const { game, url, subPages = [], minSize = 800 } = task;
  const allPages = [url, ...subPages.map(p => new URL(p, url).href)];

  const browser = await playwright.chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    viewport: { width: 1920, height: 1080 }
  });
  const allImages = [];

  try {
    for (const pageUrl of allPages) {
      console.log(`    [website] 访问 ${pageUrl}`);
      try {
        const page = await context.newPage();
        const resp = await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
        if (!resp || !resp.ok()) {
          console.log(`    [website] ${pageUrl} 失败: HTTP ${resp ? resp.status() : '?'}`);
          await page.close();
          continue;
        }
        // 等图加载
        await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
        // 提取图
        const imgs = await page.evaluate((minSize) => {
          const result = [];
          const seen = new Set();
          // 从 <img> 提
          document.querySelectorAll('img').forEach(img => {
            const src = img.currentSrc || img.src || '';
            if (!src || src.startsWith('data:')) return;
            if (seen.has(src)) return;
            seen.add(src);
            const w = img.naturalWidth || parseInt(img.getAttribute('width')) || 0;
            const h = img.naturalHeight || parseInt(img.getAttribute('height')) || 0;
            if (Math.max(w, h) >= minSize) {
              result.push({ url: src, width: w, height: h });
            }
          });
          // 从 background-image 提
          document.querySelectorAll('*').forEach(el => {
            const bg = getComputedStyle(el).backgroundImage;
            if (!bg || bg === 'none') return;
            const m = bg.match(/url\("?([^"]+)"?\)/);
            if (!m) return;
            const src = m[1];
            if (seen.has(src)) return;
            seen.add(src);
            // 没法直接拿背景图宽高, 先入队后续过滤
            result.push({ url: src, width: 0, height: 0 });
          });
          return result;
        }, minSize);

        imgs.forEach(img => {
          if (img.width > 0 || img.height > 0 || imgs.length < 30) {
            // background-image 没宽高, 保守全收
            allImages.push({
              url: img.url,
              thumbUrl: img.url,
              width: img.width,
              height: img.height,
              pageUrl
            });
          }
        });
        await page.close();
        console.log(`    [website] ${pageUrl} 提取 ${imgs.length} 张`);
      } catch (e) {
        console.log(`    [website] ${pageUrl} 异常: ${e.message}`);
      }
      // 子页之间 2-3 秒
      await new Promise(r => setTimeout(r, 2000 + Math.random() * 1000));
    }
  } finally {
    await browser.close();
  }

  return { images: allImages, mode: 'real' };
}

async function crawl(task) {
  const { game, url, subPages = [], minSize = 800 } = task;
  if (!url) throw new Error('官网爬虫需要提供 url');

  console.log(`  [website] url=${url} game=${game} subPages=${subPages.length} minSize=${minSize}`);

  if (!playwright) {
    console.log(`  [website] playwright 不可用, 用 mock`);
    return { ...mockWebsiteResponse(task), mode: 'mock' };
  }

  try {
    const result = await realCrawl(task);
    if (result.images.length === 0) {
      console.log(`  [website] 真抓 0 张, 降级 mock`);
      return { ...mockWebsiteResponse(task), mode: 'mock_fallback' };
    }
    console.log(`  [website] 真抓成功: ${result.images.length} 张`);
    return result;
  } catch (e) {
    console.log(`  [website] 真抓异常: ${e.message}, 降级 mock`);
    return { ...mockWebsiteResponse(task), mode: 'mock_fallback' };
  }
}

module.exports = { crawl };
