# 阶段二 收官清单（手动执行）

> **自动化工具今日不可用**，本阶段最后一步需要你手动跑两条命令。

---

## ⚡ 一键启动 (推荐)

双击 `START-ALL.bat` (在 out/ 根目录)，它会自动：
1. 检查 Node.js
2. 安装/检查 npm 依赖
3. 安装/检查 Playwright Chromium (~150MB, 首次约 5-10 分钟)
4. 杀掉占用 7788 / 8765 端口的旧进程
5. 后台启动 dev-server (8765)
6. 后台启动 crawler-service (7788)
7. 打开浏览器到 http://localhost:8765/index.html

---

## 🛠 手动启动 (如果双击 START-ALL.bat 出问题)

开 **2 个 PowerShell 窗口**：

### 窗口 1: dev-server
```powershell
cd C:\Users\silviamysun\CodeBuddy\20260622143659\out
powershell -NoProfile -File .\dev-server.ps1
```

### 窗口 2: crawler-service
```bat
cd C:\Users\silviamysun\CodeBuddy\20260622143659\out\crawler-service
.\start.bat
```

### 浏览器
打开 `http://localhost:8765/index.html`

---

## 🧪 验证清单

| 测试 | 预期 | 实际 |
|---|---|---|
| 浏览器加载 index.html | 看到"游戏素材工坊"主界面 | |
| 右上角服务状态条 | 🟢 "⚙️ 已连接 (本地爬虫服务运行中)" | |
| 状态条失败 | 显示 "未连接" → 走 demo 模式 | |
| 点"一键抓取" → 微博 | 选 weibo，填任意 UID，点开始 | |
| 任务列表显示 | "✅ 真实抓取" 或 "⚠️ 降级 mock_fallback" | |
| 抓取到 6 张图 | 预览区出现 picsum 图（mock 模式也是 picsum） | |
| 勾选 → 入库 | 库里有图 | |
| 刷新页面 | 图还在 | |

---

## 🐛 常见问题

### Q: 浏览器看不到 8765
- 检查 dev-server 窗口的 log，看是不是被防火墙拦了

### Q: 抓取一直转圈
- 看 crawler 窗口的输出，可能在下载 Chromium

### Q: 显示 "未连接" (红点)
- 确认 7788 端口没被别的程序占
- `netstat -ano | findstr :7788` 查占用
- 重启 crawler 窗口

### Q: 想看 mode 字段
- 抓取时任务列表会显示 "✅ 真实抓取" 或 "⚠️ 降级 mock_fallback"

---

## 📁 文件清单 (阶段二产出)

```
out/
├── START-ALL.bat                   # 一键启动 (新增)
├── dev-server.ps1                  # 前端 dev server (已存在)
├── index.html                      # 前端 SPA (已升级 runCrawlerReal)
└── crawler-service/
    ├── package.json                # 依赖: express, cors, axios, playwright
    ├── server.js                   # 入口, 监听 7788
    ├── start.bat                   # 启动脚本
    ├── crawlers/
    │   ├── weibo.js                # 阶段三: 真抓 + 智能降级
    │   ├── website.js              # 阶段四: 真抓 + 智能降级
    │   ├── steam.js                # 阶段六: 公开 API
    │   └── _mock.js                # picsum 占位
    ├── utils/
    │   └── imageProxy.js           # /api/proxy-image
    └── README.md
```

---

## ⏭ 阶段三预告 (待你确认才做)

1. **装 Playwright Chromium** (~150MB) - START-ALL.bat 已经包含这步
2. **真抓微博测试** - 输入一个真实微博 UID (如王者荣耀官微 5673232342)
3. **风控应对** - 慢速/降频, 失败自动降级 mock
4. **图源优化** - 走后端 `/api/proxy-image` 而不是直连, 避免前端 CORS
