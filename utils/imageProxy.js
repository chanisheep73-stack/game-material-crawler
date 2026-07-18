/**
 * 图片代理工具
 * 用 axios 拉目标图，转成 stream 吐回前端，绕过浏览器 CORS
 */

const axios = require('axios');

async function proxyImage(url, res) {
  try {
    const response = await axios.get(url, {
      responseType: 'stream',
      timeout: 15000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
        'Referer': new URL(url).origin
      }
    });
    if (response.headers['content-type']) {
      res.setHeader('Content-Type', response.headers['content-type']);
    }
    res.setHeader('Cache-Control', 'public, max-age=3600');
    response.data.pipe(res);
  } catch (err) {
    console.error('[proxy-image] 失败:', url, err.message);
    res.status(502).send(`图片代理失败: ${err.message}`);
  }
}

module.exports = { proxyImage };
