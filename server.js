/**
 * 抓取服务入口
 * 监听 7788 端口，对前端 index.html 提供：
 *   GET  /api/health           心跳
 *   GET  /api/version          版本信息
 *   POST /api/crawl            统一抓取入口（根据 source 派发到对应爬虫）
 *   GET  /api/proxy-image      图片代理（绕过浏览器 CORS 限制）
 *
 * 设计原则：
 *   - 单文件最小可运行，先把"骨架"立住
 *   - 所有爬虫都是 async (source, params) => { images: [...] }
 *   - 接口稳定后，爬虫内部怎么改都不影响前端
 */

const express = require('express');
const cors = require('cors');
const path = require('path');

const weiboCrawler = require('./crawlers/weibo');
const { searchOfficialUser } = require('./crawlers/weiboSearch');
const websiteCrawler = require('./crawlers/website');
const steamCrawler = require('./crawlers/steam');
const { proxyImage } = require('./utils/imageProxy');

const app = express();
// Render 注入 PORT；本机开发用 CRAWLER_PORT；都无则 7788
const PORT = process.env.PORT || process.env.CRAWLER_PORT || 7788;

// 解析 JSON 请求体（前端 fetch 会发 JSON）
// 云端部署：放行所有 origin（EdgeOne Pages 等前端跨域调）
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json({ limit: '1mb' }));

// 简易请求日志
app.use((req, _res, next) => {
  const ts = new Date().toISOString().replace('T', ' ').slice(0, 19);
  console.log(`[${ts}] ${req.method} ${req.url}`);
  next();
});

// ---------- 健康检查 ----------
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'game-material-crawler',
    version: require('./package.json').version,
    uptime: process.uptime(),
    timestamp: Date.now()
  });
});

app.get('/api/version', (_req, res) => {
  res.json({
    name: 'game-material-crawler',
    version: require('./package.json').version,
    node: process.version,
    sources: ['weibo', 'website', 'steam']
  });
});

// ---------- 抓取统一入口 ----------
app.post('/api/crawl', async (req, res) => {
  const { source, tasks } = req.body || {};
  if (!source) {
    return res.status(400).json({ ok: false, error: '缺少 source 字段' });
  }
  if (!Array.isArray(tasks) || tasks.length === 0) {
    return res.status(400).json({ ok: false, error: '缺少 tasks 数组' });
  }

  console.log(`[crawl] source=${source} tasks=${tasks.length}`);

  let crawler;
  switch (source) {
    case 'weibo':   crawler = weiboCrawler; break;
    case 'website': crawler = websiteCrawler; break;
    case 'steam':   crawler = steamCrawler; break;
    default:
      return res.status(400).json({ ok: false, error: `未知 source: ${source}` });
  }

  const allImages = [];
  const taskResults = [];

  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i];
    const taskId = `${source}-${Date.now()}-${i}`;
    console.log(`[crawl] 任务 ${i + 1}/${tasks.length}: ${task.game || task.uid || task.url || '(无标识)'}`);

    try {
      const result = await crawler.crawl(task);
      // 兼容老爬虫: 没 mode 字段就算 'mock'
      const mode = result.mode || 'mock';
      const taskOk = result.ok !== false;   // 老爬虫没 ok 字段也算 ok
      const images = (result.images || []).map((img, idx) => ({
        ...img,
        id: `${taskId}-${idx}`,
        game: task.game || img.game || '未知游戏',
        sourceType: source,
        sourceUrl: task.url || task.uid || ''
      }));
      allImages.push(...images);
      taskResults.push({ ok: taskOk, count: images.length, error: result.error || null, mode });
      console.log(`[crawl]   抓到 ${images.length} 张 (mode=${mode}, ok=${taskOk})`);
    } catch (err) {
      console.error(`[crawl]   失败: ${err.message}`);
      taskResults.push({ ok: false, count: 0, error: err.message, mode: 'failed' });
    }
  }

  // 兼容前端: 旧版读 data.tasks, 新版读 data.taskResults
  res.json({
    ok: true,
    source,
    totalImages: allImages.length,
    images: allImages,
    tasks: taskResults,    // 旧版 (runCrawlerReal 在用的)
    taskResults            // 新版
  });
});



// ---------- 图片代理（前端 CORS 救星）----------
app.get('/api/proxy-image', async (req, res) => {
  const url = req.query.url;
  if (!url) return res.status(400).send('缺少 url 参数');
  await proxyImage(url, res);
});

// ---------- 按游戏名搜官方微博账号 ----------
// GET /api/weibo/search-user?game=王者荣耀
// 返回: { ok, query, candidates: [{uid, name, verified, verified_type, verified_reason, followers, description}], ts }
app.get('/api/weibo/search-user', async (req, res) => {
  const { game } = req.query;
  console.log(`[weibo:search] 查询 game="${game}"`);
  const result = await searchOfficialUser({ game });
  console.log(`[weibo:search] 候选 ${result.candidates ? result.candidates.length : 0} 个, ok=${result.ok}`);
  res.json(result);
});

// ---------- 静态资源（方便本地起服务时直接看文档）----------
app.use('/static', express.static(path.join(__dirname, 'public')));

// ---------- 兜底 404 ----------
app.use((req, res) => {
  res.status(404).json({ ok: false, error: `路径不存在: ${req.method} ${req.url}` });
});

// ---------- 错误处理 ----------
app.use((err, _req, res, _next) => {
  console.error('[error]', err);
  res.status(500).json({ ok: false, error: err.message || '内部错误' });
});

// 监听 0.0.0.0 让 Render 容器外网能访问 (本机保持 127.0.0.1 行为)
const HOST = process.env.PORT ? '0.0.0.0' : '127.0.0.1';
app.listen(PORT, HOST, () => {
  console.log('='.repeat(50));
  console.log('  游戏素材抓取服务已启动');
  console.log(`  监听: http://${HOST}:${PORT}`);
  console.log(`  心跳: http://${HOST}:${PORT}/api/health`);
  if (process.env.PORT) {
    console.log('  [云端模式] 监听 0.0.0.0, Render/容器化部署生效');
  } else {
    console.log('  [本机模式] 只允许 127.0.0.1 访问, 本地双击启动器即可');
  }
  console.log('='.repeat(50));
});
