/**
 * 简单的内存限流中间件
 * 同一 IP 同一接口在时间窗口内限制请求次数
 */

// 存储: key = ip + path, value = { count, resetTime }
const store = new Map();

// 定期清理过期条目（每60秒）
setInterval(() => {
  const now = Date.now();
  for (const [key, val] of store) {
    if (now > val.resetTime) {
      store.delete(key);
    }
  }
}, 60000);

/**
 * 创建限流中间件
 * @param {Object} options
 * @param {number} options.windowMs - 时间窗口（毫秒），默认 1000
 * @param {number} options.maxRequests - 窗口内最大请求数，默认 5
 * @param {string} options.message - 超限提示
 */
function rateLimit(options = {}) {
  const windowMs = options.windowMs || 1000;
  const maxRequests = options.maxRequests || 5;
  const message = options.message || '请求过于频繁，请稍后再试';

  return (req, res, next) => {
    const ip = req.ip || req.connection?.remoteAddress || 'unknown';
    const path = req.path || req.originalUrl || '/';
    const key = `${ip}:${path}`;

    const now = Date.now();
    const record = store.get(key);

    if (!record || now > record.resetTime) {
      // 新窗口
      store.set(key, { count: 1, resetTime: now + windowMs });
      next();
    } else if (record.count < maxRequests) {
      record.count++;
      next();
    } else {
      res.status(429).json({
        code: 1,
        message,
        data: null
      });
    }
  };
}

module.exports = rateLimit;
