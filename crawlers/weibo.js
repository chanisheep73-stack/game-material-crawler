/**
 * 微博爬虫 (阶段三: 真实抓取 + Cookie 预热 + 智能降级)
 *
 * 目标：用 Playwright 抓 m.weibo.cn 公开 API, 提取大图
 *
 * 关键技术点 (2024+ 微博 H5 风控已收紧, 必须带 Cookie):
 *   1) 启动浏览器后, 先 goto('https://m.weibo.cn/') 拿真实 Cookie
 *   2) 把 Cookie 缓存到本地 .weibo-cookies.json, 30 分钟复用
 *   3) Cookie 失效时自动重拿
 *   4) 整个抓取失败 → 降级 mock
 *
 * 入参 task: { game, uid, pages=3, minSize=600 }
 * 出参:     { ok, images, mode: 'real'|'mock'|'mock_fallback', error }
 */

const fs = require('fs');
const path = require('path');
const { mockWeiboResponse } = require('./_mock');

// 探测 playwright 是否可用
let playwright = null;
try {
  playwright = require('playwright');
} catch (e) {
  console.log('  [weibo] playwright 模块未安装, 降级到 mock 模式');
}

const COOKIE_FILE = path.join(__dirname, '..', '.weibo-cookies.json');
const COOKIE_TTL_MS = 30 * 60 * 1000;   // 30 分钟
const WEIBO_HOME = 'https://m.weibo.cn/';
const WEIBO_DETAIL = 'https://m.weibo.cn/detail/';

/**
 * 读取本地缓存的 Cookie, 有效期内直接返回
 * 失效或不存在 → null, 调用方去现场拿
 */
function loadCachedCookies() {
  try {
    if (!fs.existsSync(COOKIE_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(COOKIE_FILE, 'utf-8'));
    if (!raw || !Array.isArray(raw.cookies) || !raw.ts) return null;
    if (Date.now() - raw.ts > COOKIE_TTL_MS) {
      console.log('    [weibo] 缓存 Cookie 已过期, 重新拿');
      return null;
    }
    console.log(`    [weibo] 命中缓存 Cookie (${raw.cookies.length} 个, 距今 ${Math.round((Date.now() - raw.ts) / 1000)}s)`);
    return raw.cookies;
  } catch (e) {
    console.log(`    [weibo] 读 Cookie 失败: ${e.message}`);
    return null;
  }
}

function saveCookies(cookies) {
  try {
    fs.writeFileSync(COOKIE_FILE, JSON.stringify({ ts: Date.now(), cookies }, null, 2));
    console.log(`    [weibo] Cookie 已缓存到 ${COOKIE_FILE}`);
  } catch (e) {
    console.log(`    [weibo] 写 Cookie 失败: ${e.message}`);
  }
}

/**
 * 启动浏览器, 拿到 m.weibo.cn 的真实 Cookie
 * 返回: { browser, context, page } 或 null (启动失败)
 */
async function bootstrapBrowser() {
  const browser = await playwright.chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
    viewport: { width: 375, height: 812 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai'
  });
  const page = await context.newPage();

  // 先吃缓存 Cookie
  const cached = loadCachedCookies();
  if (cached && cached.length > 0) {
    await context.addCookies(cached);
  }

  // 一定要访问一次首页, 拿 SUB/_M_/XSRF-TOKEN 这些关键 Cookie
  console.log('    [weibo] 预热: 访问 m.weibo.cn 拿 Cookie...');
  try {
    await page.goto(WEIBO_HOME, { waitUntil: 'domcontentloaded', timeout: 20000 });
    // 等几秒让 JS 跑完下 Cookie
    await page.waitForTimeout(2500);
  } catch (e) {
    console.log(`    [weibo] 访问首页超时/失败: ${e.message}, 继续尝试 API`);
  }

  const cookies = await context.cookies('https://m.weibo.cn');
  console.log(`    [weibo] 拿到 ${cookies.length} 个 Cookie: ${cookies.map(c => c.name).join(', ')}`);
  saveCookies(cookies);

  return { browser, context, page };
}

/**
 * 真抓实现: 双通道策略 (相册 photoall 优先 + 微博流兜底)
 *
 * 链路:
 *   1) 启动 chromium, 访问首页拿 Cookie
 *   2) 通道 A: GET /api/container/getIndex?containerid=107803{uid}_-_photoall&count=24
 *      → 相册"图片墙"接口, 公开免登录, 一页 24 张 mw2000 大图
 *   3) 通道 A 拿到 0 张 → 通道 B: 翻 107603{uid} 微博流
 *   4) 按 minSize 过滤
 */
async function realCrawl(task) {
  const { game, uid, pages = 3, minSize = 600 } = task;
  const { browser, context } = await bootstrapBrowser();

  // 拼代理基址: 前端可能从 file:// 直接打开, 相对路径会失效
  const PROXY_BASE = 'http://127.0.0.1:7788/api/proxy-image?url=';
  const allImages = [];
  const SLEEP_BETWEEN_PAGES = 2000 + Math.random() * 1500; // 2-3.5 秒

  try {
    // =================== 通道 A: 相册 photoall (优先) ===================
    // 这个接口是公开的"图片墙", 不要求登录, 风控最松
    const photoAllCid = `107803${uid}_-_photoall`;
    const photoAllUrl = `https://m.weibo.cn/api/container/getIndex?containerid=${photoAllCid}&page=1&count=24`;
    console.log(`    [weibo:相册] 试 ${photoAllUrl}`);

    let albumWorked = false;
    try {
      const resp = await context.request.get(photoAllUrl, {
        headers: { 'Referer': `https://m.weibo.cn/u/${uid}`, 'MWeibo-Pwa': '1' },
        timeout: 15000
      });
      if (resp.ok()) {
        const data = await resp.json();
        const total = (data && data.data && data.data.cardlistInfo && data.data.cardlistInfo.total) || 0;
        const cards = (data && data.data && data.data.cards) || [];
        console.log(`    [weibo:相册] HTTP 200, total=${total}, cards=${cards.length}`);

        if (data && data.ok === 1 && total > 0) {
          // 递归遍历 cards, 收集所有 pics[]
          const collectPics = (obj) => {
            if (!obj) return;
            if (Array.isArray(obj.pics) && obj.pics.length > 0) {
              for (const pic of obj.pics) {
                // 相册卡的 pic 有 pic_mw2000 字段, 微博流的 pic 有 largest/large/url 字段
                const url = pic.pic_mw2000 || pic.pic_big || pic.pic_middle ||
                            (pic.largest && pic.largest.url) ||
                            (pic.large && pic.large.url) ||
                            pic.url;
                if (!url) continue;
                const mblog = pic.mblog || obj.mblog;
                const mblogId = mblog && mblog.id;
                const mblogText = mblog && mblog.text;
                allImages.push({
                  url: PROXY_BASE + encodeURIComponent(url),
                  thumbUrl: PROXY_BASE + encodeURIComponent(url),
                  width: 0,
                  height: 0,
                  originalUrl: url,
                  postUrl: mblogId ? WEIBO_DETAIL + mblogId : '',
                  postText: mblogText ? mblogText.replace(/<[^>]+>/g, '').slice(0, 60) : ''
                });
              }
            }
            for (const k of Object.keys(obj)) {
              const v = obj[k];
              if (v && typeof v === 'object') collectPics(v);
            }
          };
          collectPics(data.data);

          if (allImages.length > 0) {
            albumWorked = true;
            console.log(`    [weibo:相册] 拿到 ${allImages.length} 张 (total=${total})`);
          }
        }
      } else {
        console.log(`    [weibo:相册] HTTP ${resp.status()}`);
      }
    } catch (e) {
      console.log(`    [weibo:相册] 异常: ${e.message}`);
    }

    if (allImages.length > 0) {
      // 按 minSize 二次过滤 (没有 size 信息就不过滤, 反正 mw2000 至少 1080 宽)
      // 实际相册 pic 字段没 size, 但都是大图, 不影响
      console.log(`    [weibo:相册] 完成, 共 ${allImages.length} 张, mode=real_album`);
      return { images: allImages, mode: 'real', source: 'album' };
    }

    // =================== 通道 B: 微博流 107603 (兜底) ===================
    // 旧版接口, 很多账号会触发风控, 但部分老账号能直接拿到
    console.log(`    [weibo:微博流] 相册没拿到, 试 107603 微博流`);
    for (let p = 1; p <= pages; p++) {
      const apiUrl = `https://m.weibo.cn/api/container/getIndex?containerid=107603${uid}&page=${p}`;
      console.log(`    [weibo:微博流] 翻第 ${p}/${pages} 页, URL=${apiUrl}`);

      try {
        const resp = await context.request.get(apiUrl, {
          headers: {
            'Referer': `https://m.weibo.cn/u/${uid}`,
            'Accept': 'application/json, text/plain, */*',
            'MWeibo-Pwa': '1'
          },
          timeout: 15000
        });
        if (!resp.ok()) {
          console.log(`    [weibo:微博流] 翻页 ${p} HTTP ${resp.status()}, 跳过 (可能是风控)`);
          continue;
        }
        const data = await resp.json();
        if (!data || data.ok !== 1) {
          console.log(`    [weibo:微博流] 翻页 ${p} API 失败: code=${data && data.ok} msg=${(data && data.msg) || '?'}`);
          continue;
        }
        const cards = (data.data && data.data.cards) || [];
        if (cards.length === 0) {
          console.log(`    [weibo:微博流] 翻页 ${p} 无 cards (账号无图或风控)`);
          continue;
        }

        for (const card of cards) {
          // 微博的 mblog 字段在不同 card 类型下位置不一样
          const mblog = card.mblog || (card.card_group && card.card_group[0] && card.card_group[0].mblog);
          if (!mblog || !mblog.pics) continue;
          for (const pic of mblog.pics) {
            // pic.largest.url 是原图, pic.large.url 是大图, pic.url 是中图
            const url = (pic.largest && pic.largest.url) ||
                        (pic.large && pic.large.url) ||
                        pic.url;
            if (!url) continue;
            // minSize 过滤
            let w = 0, h = 0;
            if (pic.largest && pic.largest.size) {
              w = pic.largest.size.width || 0;
              h = pic.largest.size.height || 0;
            } else if (pic.size) {
              w = pic.size.width || 0;
              h = pic.size.height || 0;
            }
            if (minSize && Math.max(w, h) > 0 && Math.max(w, h) < minSize) continue;

            allImages.push({
              // 主图走 /api/proxy-image 代理 (绕 CORS), 入库时后端会再下载到本地
              url: PROXY_BASE + encodeURIComponent(url),
              thumbUrl: PROXY_BASE + encodeURIComponent(url),
              width: w,
              height: h,
              originalUrl: url,  // 保留原图地址, 入库时用
              postUrl: WEIBO_DETAIL + mblog.id,
              postText: (mblog.text || '').replace(/<[^>]+>/g, '').slice(0, 60)
            });
          }
        }
        console.log(`    [weibo:微博流] 第 ${p} 页累积 ${allImages.length} 张`);

        // 如果到第 1 页就是 0 张, 提前结束 (账号肯定没图, 别浪费请求)
        if (p === 1 && allImages.length === 0) {
          console.log(`    [weibo:微博流] 首页 0 张, 提前结束`);
          break;
        }
      } catch (e) {
        console.log(`    [weibo:微博流] 第 ${p} 页异常: ${e.message}`);
      }

      if (p < pages) {
        await new Promise(r => setTimeout(r, SLEEP_BETWEEN_PAGES));
      }
    }
  } finally {
    await browser.close();
  }

  return { images: allImages, mode: 'real', source: 'timeline' };
}

/**
 * 入口: 智能降级
 *   1) playwright 不可用 → mock
 *   2) 启动/真抓失败 → mock_fallback
 *   3) 真抓 0 张 → mock_fallback (UID 无效/账号无图)
 *   4) 真抓成功 → real
 */
async function crawl(task) {
  const { game, uid } = task;
  if (!uid) throw new Error('微博爬虫需要提供 uid（微博用户 ID）');

  console.log(`  [weibo] uid=${uid} game=${game}`);

  // 降级 1: playwright 模块没有
  if (!playwright) {
    console.log(`  [weibo] playwright 不可用, 用 mock`);
    return { ok: true, ...mockWeiboResponse(task), mode: 'mock' };
  }

  // 降级 2: 启动/真抓异常
  try {
    const result = await realCrawl(task);
    if (result.images.length === 0) {
      console.log(`  [weibo] 真抓 0 张, 降级 mock (UID 无效/账号无图/被风控)`);
      return { ok: true, ...mockWeiboResponse(task), mode: 'mock_fallback' };
    }
    console.log(`  [weibo] 真抓成功: ${result.images.length} 张`);
    return { ok: true, images: result.images, mode: 'real' };
  } catch (e) {
    console.log(`  [weibo] 真抓异常: ${e.message}, 降级 mock`);
    return { ok: true, ...mockWeiboResponse(task), mode: 'mock_fallback', error: e.message };
  }
}

module.exports = { crawl };
