# 游戏素材抓取服务（本地）

## 干嘛的
模拟人翻微博 / 抓游戏官网 / 调 Steam API，把游戏海报/KV 给前端素材库用。

## 启动方式
```bash
# 第一次：装依赖（耗时 5-10 分钟）
npm install
npx playwright install chromium

# 之后每次启动
npm start
```

服务跑起来后监听 `http://127.0.0.1:7788`。
前端 `index.html` 打开"一键抓取游戏素材"会自动检测这个端口。

## 三个爬虫
| 名称 | 触发方式 | 真实数据源 |
|---|---|---|
| `weibo.js` | 阶段三 | Playwright 模拟人翻 m.weibo.cn |
| `website.js` | 阶段四 | Playwright 抓官网 |
| `steam.js` | 阶段六 | Steam 公开 API（无需 Playwright） |

## 接口
- `GET  /api/health` — 心跳，前端用来检测服务是否在线
- `GET  /api/version` — 版本信息
- `POST /api/crawl` — 统一抓取入口
- `GET  /api/proxy-image?url=...` — 图片代理，绕 CORS

## 阶段进度
- [x] 阶段二：骨架 + mock 数据，前端能调通
- [ ] 阶段三：微博真抓
- [ ] 阶段四：官网真抓
- [ ] 阶段五：抓取结果仪表盘
- [ ] 阶段六：Steam 真抓
