/**
 * 微博"按游戏名搜官方账号"功能
 *
 * 链路：
 *   1) 启动 chromium (复用 weibo.js 缓存的 Cookie: .weibo-cookies.json)
 *   2) GET https://m.weibo.cn/api/container/getIndex?containerid=100103type%3D1%26q%3D{游戏名}&page_type=searchall
 *   3) 提取第一个 card_type=11 候选卡里的 user 列表
 *   4) 优先返回 verified=true 的官方账号 (verified_type: 0=个人, 2-3=政府, 5-7=企业/游戏/媒体, 8=其他)
 *
 * 入参: { game: '王者荣耀' }
 * 出参: { ok, candidates: [{uid, name, verified, verified_type, verified_reason, followers, description}, ...], query, ts }
 */

const fs = require('fs');
const path = require('path');

let playwright = null;
try {
  playwright = require('playwright');
} catch (e) {
  // 没装 playwright 直接抛
}

const COOKIE_FILE = path.join(__dirname, '..', '.weibo-cookies.json');
const WEIBO_HOME = 'https://m.weibo.cn/';

/**
 * 加载微博 Cookie 缓存
 */
function loadCachedCookies() {
  try {
    if (!fs.existsSync(COOKIE_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(COOKIE_FILE, 'utf-8'));
    if (!raw || !Array.isArray(raw.cookies) || !raw.ts) return null;
    return raw.cookies;   // 搜索功能不强制 30 分钟过期, 失效时再刷新
  } catch (e) {
    return null;
  }
}

/**
 * 从 raw 卡片树里递归提取所有 user 对象
 */
function extractUsers(data) {
  const users = [];
  const seen = new Set();
  const visit = (obj) => {
    if (!obj || typeof obj !== 'object') return;
    // user 字段直接是账号: { id, screen_name, verified, verified_type, verified_reason, followers_count, description }
    if (obj.user && obj.user.id && obj.user.screen_name && !seen.has(obj.user.id)) {
      seen.add(obj.user.id);
      users.push(obj.user);
    }
    // 有的 card 直接就是 { id, screen_name, ... } 形状
    if (obj.id && obj.screen_name && !seen.has(obj.id) && typeof obj.id === 'string') {
      seen.add(obj.id);
      users.push(obj);
    }
    for (const k of Object.keys(obj)) {
      const v = obj[k];
      if (v && typeof v === 'object') visit(v);
    }
  };
  visit(data);
  return users;
}

/**
 * 候选排序: 官方蓝 V 优先 → 黄 V → 粉丝数降序
 * verified_type:
 *   0 个人黄V, 1 微博女郎, 2-3 政府, 4 校园, 5 媒体, 6 机构, 7 游戏, 8 应用, 200+ 自定义
 * 官方游戏账号大多是 type=7 (游戏) 或 type=5 (媒体) 或 type=8 (应用/品牌)
 */
function rankCandidates(users) {
  const score = (u) => {
    if (!u.verified) return 0;
    // 蓝V (type 2-8) 远高于个人黄V (type 0)
    if ([2, 3, 5, 6, 7, 8].includes(u.verified_type)) return 1000 + (u.followers_count || 0);
    // 黄V 算小分
    if (u.verified_type === 0) return 100 + (u.followers_count || 0);
    return 50 + (u.followers_count || 0);
  };
  return users
    .map(u => ({ ...u, _score: score(u) }))
    .sort((a, b) => b._score - a._score)
    .map(u => ({
      uid: String(u.id),
      name: u.screen_name,
      verified: !!u.verified,
      verified_type: u.verified_type || 0,
      verified_reason: u.verified_reason || '',
      followers: u.followers_count || 0,
      description: u.description || ''
    }));
}

/**
 * 入口: 搜官方账号
 */
async function searchOfficialUser({ game }) {
  if (!game || !game.trim()) {
    return { ok: false, error: '缺少 game 字段', candidates: [] };
  }
  if (!playwright) {
    return { ok: false, error: 'playwright 未安装, 无法搜索', candidates: [] };
  }

  const browser = await playwright.chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage']
  });
  try {
    const context = await browser.newContext({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai'
    });

    // 加载缓存 Cookie (weibo.js 抓取时也写这个文件, 复用)
    const cached = loadCachedCookies();
    if (cached && cached.length > 0) {
      await context.addCookies(cached);
      console.log(`  [weibo:search] 复用 ${cached.length} 个 Cookie`);
    }

    const page = await context.newPage();
    // 先访问首页保活 Cookie (如果缓存没的字段)
    try {
      await page.goto(WEIBO_HOME, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await page.waitForTimeout(2000);
    } catch (e) {
      console.log(`  [weibo:search] 预热首页失败: ${e.message}, 继续`);
    }

    // 搜
    const q = encodeURIComponent(game.trim());
    const url = `https://m.weibo.cn/api/container/getIndex?containerid=100103type%3D1%26q%3D${q}&page_type=searchall&page=1`;
    console.log(`  [weibo:search] 搜: ${game}  →  ${url}`);

    const resp = await context.request.get(url, {
      headers: { 'MWeibo-Pwa': '1', 'Accept': 'application/json, text/plain, */*' }
    });
    if (!resp.ok()) {
      return { ok: false, error: `搜索 HTTP ${resp.status()}`, candidates: [] };
    }
    const data = await resp.json();
    if (!data || data.ok !== 1) {
      return { ok: false, error: '搜索 API 返回 ok=0, 可能风控', candidates: [] };
    }

    const users = extractUsers(data.data || {});
    console.log(`  [weibo:search] 原始候选 ${users.length} 个`);
    const ranked = rankCandidates(users);
    console.log(`  [weibo:search] 排序后 ${ranked.length} 个, 第一个: ${ranked[0] ? ranked[0].name + (ranked[0].verified ? ' [V' + ranked[0].verified_type + ']' : '') : '(空)'}`);

    return {
      ok: true,
      query: game,
      candidates: ranked,
      ts: Date.now()
    };
  } catch (e) {
    return { ok: false, error: e.message, candidates: [] };
  } finally {
    await browser.close();
  }
}

module.exports = { searchOfficialUser };
