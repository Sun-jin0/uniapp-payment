/**
 * 响应加密中间件
 * 拦截 res.json()，对匹配的题库路由进行双层加密
 * 
 * 路由匹配: 前缀匹配题库相关路由 + 精确匹配短路径
 * 排除模式: 管理端、写操作等不需要加密的路由
 * 降级开关: 环境变量 ENABLE_ENCRYPTION=false 可全局关闭
 */

const { doubleEncrypt } = require('../utils/contentEncrypt');

// 需要加密的路由前缀（子串匹配，路径中包含即可）
const ENCRYPT_PREFIXES = [
  '/question-bank/',
  '/math/',
  '/computer1/',
  '/med/',
  '/politics/',
  '/computer/tutorial',
];

// 需要加密的精确路径（完整路径匹配，避免短路径误匹配）
const ENCRYPT_EXACT_PATHS = [
  '/api/questions',        // 通用刷题接口 (examRoutes)
  '/api/exams',            // 公共考试列表
  '/api/subjects',         // 科目列表
  '/api/exam-types',       // 考试类型
  '/api/banners',          // 轮播图（含题库信息）
];

// 不加密的子路径模式
const SKIP_PATTERNS = [
  '/admin/',
  '/submit-',
  '/toggle-',
  '/update-',
  '/add',
  '/delete',
  '/import',
  '/notes',
  '/feedback',
  '/corrections',
  '/increment-',
  '/claim-',
  '/smart-paper',
  '/test/',
  '/report',
  '/print',
  '/verify-',
  '/progress',
  '/favorites',
  '/wrong-book',
  '/bookshelf',
  '/paper-permission',
  '/paper-by-code',
  '/clear-record',
  '/configure-',
  '/recalculate',
  '/rebuild-orphan',
  '/batch-assign',
  '/preview-',
  '/download-',
  '/simple-import',
  '/status',
  '/wx/',          // 微信消息推送（验证和回调不能加密）
  '/wx/message',   // 微信消息推送URL验证
  '/online-exam/', // 在线考试（管理端操作，不需要加密）
];

/**
 * 判断当前请求是否需要加密响应
 */
function shouldEncrypt(req, responseBody) {
  // 不加密错误响应
  if (!responseBody || responseBody.code !== 0) return false;
  // 已加密的不再重复
  if (responseBody._dataEncrypted) return false;
  // data 为空不加密
  if (responseBody.data === null || responseBody.data === undefined) return false;

  const path = req.originalUrl || req.path || '';
  // 去除 query string 用于精确匹配
  const pathWithoutQuery = path.split('?')[0];

  // 检查是否匹配加密前缀（子串匹配）
  const matchesPrefix = ENCRYPT_PREFIXES.some(prefix => pathWithoutQuery.includes(prefix));
  // 检查是否匹配精确路径
  const matchesExact = ENCRYPT_EXACT_PATHS.some(exact => pathWithoutQuery === exact);

  if (!matchesPrefix && !matchesExact) return false;

  // 检查是否匹配跳过模式
  const shouldSkip = SKIP_PATTERNS.some(pattern => pathWithoutQuery.includes(pattern));
  return !shouldSkip;
}

/**
 * 响应加密中间件工厂函数
 */
function encryptResponse() {
  // 降级开关：环境变量可全局关闭加密
  if (process.env.ENABLE_ENCRYPTION === 'false') {
    return (req, res, next) => next();
  }

  return (req, res, next) => {
    const originalJson = res.json.bind(res);

    res.json = function(body) {
      if (shouldEncrypt(req, body)) {
        try {
          const encrypted = doubleEncrypt(body.data);
          body.data = encrypted;
          body._dataEncrypted = true;
        } catch (err) {
          console.error('[encryptResponse] 加密失败:', err.message);
          // 加密失败时返回明文（降级策略）
        }
      }
      return originalJson(body);
    };

    next();
  };
}

module.exports = encryptResponse;
