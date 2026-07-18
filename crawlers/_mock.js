/**
 * 三个爬虫的占位响应（降级/演示用）
 *
 * 关键改进：mock 图也长得像游戏海报，不再用 picsum 随机风景
 *   - 用 data URI 写内联 SVG, 自带游戏名 + "演示数据"水印
 *   - 暗色渐变背景 + 角色剪影占位 + 居中文字
 *   - 颜色随 seed 变化, 不同游戏风格不同
 *   - 离线可用, 不依赖外网
 *
 * 阶段三/四/六会用真抓替换, 这个函数保留作为降级兜底
 */

/**
 * 生成一张像游戏海报的 SVG (data URI)
 * @param {string} game - 游戏名
 * @param {string} label - 海报副标题
 * @param {string} seed - 随机种子, 决定配色
 * @param {number} w
 * @param {number} h
 */
function gamePosterSvg(game, label, seed, w = 1080, h = 1920) {
  // 配色方案: 5 种暗调渐变, 模拟 MOBA/ARPG/二次元 等不同游戏风格
  const palettes = [
    ['#1a1a2e', '#16213e', '#e94560'],  // 王者荣耀风 - 蓝紫红
    ['#0f0c29', '#302b63', '#24243e'],  // 二元风 - 紫黑
    ['#232526', '#414345', '#ff6b6b'],  // 战争风 - 灰红
    ['#1e3c72', '#2a5298', '#f7b733'],  // 魔幻风 - 蓝金
    ['#000000', '#434343', '#ff512f']   // 暗黑风 - 黑橘
  ];
  let h1 = 0;
  for (let i = 0; i < seed.length; i++) h1 = (h1 * 31 + seed.charCodeAt(i)) >>> 0;
  const p = palettes[h1 % palettes.length];

  // SVG 内容: 渐变背景 + 角色剪影 + 居中游戏名 + 角标"演示数据"
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${p[0]}"/>
      <stop offset="60%" stop-color="${p[1]}"/>
      <stop offset="100%" stop-color="${p[2]}"/>
    </linearGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#g)"/>
  <!-- 角色剪影: 用梯形+圆形拼接一个占位角色 -->
  <g opacity="0.25" fill="#000000">
    <ellipse cx="${w / 2}" cy="${h * 0.65}" rx="${w * 0.22}" ry="${h * 0.35}"/>
    <circle cx="${w / 2}" cy="${h * 0.38}" r="${w * 0.12}"/>
  </g>
  <!-- 角色光晕 -->
  <circle cx="${w / 2}" cy="${h * 0.55}" r="${w * 0.28}" fill="${p[2]}" opacity="0.15"/>
  <!-- 主标题: 游戏名 -->
  <text x="${w / 2}" y="${h * 0.88}" text-anchor="middle" fill="#ffffff" font-size="${w * 0.085}" font-weight="900" font-family="Microsoft YaHei, sans-serif" letter-spacing="8">${escapeXml(game)}</text>
  <!-- 副标题: 海报描述 -->
  <text x="${w / 2}" y="${h * 0.93}" text-anchor="middle" fill="#ffffff" opacity="0.7" font-size="${w * 0.028}" font-family="Microsoft YaHei, sans-serif" letter-spacing="4">${escapeXml(label)}</text>
  <!-- 演示水印 -->
  <text x="${w * 0.95}" y="${h * 0.05}" text-anchor="end" fill="#ffffff" opacity="0.4" font-size="${w * 0.022}" font-family="Microsoft YaHei, sans-serif">[演示数据]</text>
  <!-- 序号 -->
  <text x="${w * 0.05}" y="${h * 0.05}" fill="#ffffff" opacity="0.3" font-size="${w * 0.018}" font-family="monospace">#${(h1 % 9999).toString().padStart(4, '0')}</text>
</svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function escapeXml(s) {
  return String(s || '').replace(/[<>&"']/g, c => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;'
  }[c]));
}

function mockWeiboResponse(task) {
  const { game = '未知游戏', uid, pages = 3 } = task;
  const images = [];
  for (let p = 0; p < pages; p++) {
    for (let i = 0; i < 3; i++) {
      const seed = `weibo-${uid}-${p}-${i}`;
      const poster = gamePosterSvg(game, `微博第 ${p + 1} 页 · 第 ${i + 1} 张`, seed, 1080, 1920);
      images.push({
        url: poster,
        thumbUrl: poster,
        width: 1080,
        height: 1920,
        postUrl: `https://m.weibo.cn/detail/MOCK${uid}${p}${i}`,
        postText: `【${game}】官方微博第 ${p + 1} 页第 ${i + 1} 张（演示数据）`
      });
    }
  }
  return { images };
}

function mockWebsiteResponse(task) {
  const { game = '未知游戏', url, subPages = [] } = task;
  const images = [];
  const pages = [url, ...subPages.map(p => new URL(p, url).href)];
  pages.forEach((pageUrl, pi) => {
    for (let i = 0; i < 2; i++) {
      const seed = `web-${pi}-${i}`;
      const poster = gamePosterSvg(game, `官网第 ${pi + 1} 页 · 第 ${i + 1} 张`, seed, 1920, 1080);
      images.push({
        url: poster,
        thumbUrl: poster,
        width: 1920,
        height: 1080,
        pageUrl,
        alt: `${game} 官网第 ${pi + 1} 页第 ${i + 1} 张（演示数据）`
      });
    }
  });
  return { images };
}

function mockSteamResponse(task) {
  const { game = '未知游戏', steamId } = task;
  return {
    images: [
      { url: gamePosterSvg(game, 'Steam 头图 Header', `steam-${steamId}-header`, 460, 215), thumbUrl: gamePosterSvg(game, 'Header', `steam-${steamId}-header`, 230, 107), width: 460, height: 215, title: `${game} 头图（演示）` },
      { url: gamePosterSvg(game, 'Steam 截图 #1', `steam-${steamId}-1`, 1920, 620), thumbUrl: gamePosterSvg(game, 'Screenshot 1', `steam-${steamId}-1`, 480, 155), width: 1920, height: 620, title: `${game} 截图 1（演示）` },
      { url: gamePosterSvg(game, 'Steam 截图 #2', `steam-${steamId}-2`, 1920, 620), thumbUrl: gamePosterSvg(game, 'Screenshot 2', `steam-${steamId}-2`, 480, 155), width: 1920, height: 620, title: `${game} 截图 2（演示）` }
    ]
  };
}

module.exports = { mockWeiboResponse, mockWebsiteResponse, mockSteamResponse };
