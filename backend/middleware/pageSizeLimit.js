/**
 * pageSize 限制中间件
 * 强制限制请求中的 pageSize/limit 参数不超过指定最大值
 * 防止脚本一次性拉取大量题目数据
 */

const DEFAULT_MAX_PAGE_SIZE = 10;

function pageSizeLimit(maxSize = DEFAULT_MAX_PAGE_SIZE) {
  return (req, res, next) => {
    // 对 GET 请求的 query 参数生效
    if (req.method === 'GET' && req.query) {
      if (req.query.pageSize) {
        const requested = parseInt(req.query.pageSize);
        if (!isNaN(requested) && requested > maxSize) {
          req.query.pageSize = String(maxSize);
        }
      }
      if (req.query.limit) {
        const requested = parseInt(req.query.limit);
        if (!isNaN(requested) && requested > maxSize) {
          req.query.limit = String(maxSize);
        }
      }
    }
    // 对 POST 请求的 body 参数生效
    if (req.method === 'POST' && req.body) {
      if (req.body.pageSize) {
        const requested = parseInt(req.body.pageSize);
        if (!isNaN(requested) && requested > maxSize) {
          req.body.pageSize = maxSize;
        }
      }
      if (req.body.limit) {
        const requested = parseInt(req.body.limit);
        if (!isNaN(requested) && requested > maxSize) {
          req.body.limit = maxSize;
        }
      }
    }
    next();
  };
}

module.exports = pageSizeLimit;
