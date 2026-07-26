const { verifyToken } = require('../utils/jwt');
const { errorResponse } = require('../utils/response');
const { verifyHmacToken } = require('../utils/tokenEncrypt');

const auth = async (req, res, next) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    
    if (!token) {
      return res.status(401).json(errorResponse('未授权，请先登录'));
    }

    // 验证 HMAC 加密 token（反爬机制）
    const encryptedToken = req.header('x-encrypted-token');
    if (encryptedToken) {
      const decrypted = verifyHmacToken(encryptedToken);
      if (!decrypted) {
        return res.status(401).json(errorResponse('请求验证失败'));
      }
      // 将 rawToken 存入请求上下文，后续与 JWT 中的比对
      req._rawToken = decrypted.rawToken;
    }

    const decoded = verifyToken(token);
    req.userId = decoded.userId;

    const User = require('../models/User');
    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(401).json(errorResponse('用户不存在'));
    }

    // 验证加密 token 中的 rawToken 与 JWT 中的一致
    if (encryptedToken && req._rawToken && decoded.rawToken) {
      if (req._rawToken !== decoded.rawToken) {
        return res.status(401).json(errorResponse('请求验证不匹配'));
      }
    }

    req.user = user;
    next();
  } catch (error) {
    console.error('auth 中间件错误:', error.message);
    return res.status(401).json(errorResponse('Token无效或已过期'));
  }
};

const adminAuth = async (req, res, next) => {
  try {
    let token = req.header('Authorization')?.replace('Bearer ', '');
    // 支持query参数传入token（用于文件下载等场景）
    if (!token && req.query.token) {
      token = req.query.token;
    }
    
    if (!token) {
      return res.status(401).json(errorResponse('未授权，请先登录'));
    }

    const decoded = verifyToken(token);
    req.userId = decoded.userId;

    const User = require('../models/User');
    const user = await User.findById(req.userId);

    if (!user || user.role === 0) {
      return res.status(403).json(errorResponse('权限不足'));
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json(errorResponse('Token无效或已过期'));
  }
};

const superAdminAuth = async (req, res, next) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    
    if (!token) {
      return res.status(401).json(errorResponse('未授权，请先登录'));
    }

    const decoded = verifyToken(token);
    req.userId = decoded.userId;

    const User = require('../models/User');
    const user = await User.findById(req.userId);

    if (!user || user.role !== 1) {
      return res.status(403).json(errorResponse('仅超级管理员可访问'));
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json(errorResponse('Token无效或已过期'));
  }
};

const optionalAuth = async (req, res, next) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    if (token) {
      // 验证 HMAC 加密 token（可选 - 不强制）
      const encryptedToken = req.header('x-encrypted-token');
      if (encryptedToken) {
        const decrypted = verifyHmacToken(encryptedToken);
        if (decrypted) {
          req._rawToken = decrypted.rawToken;
        }
      }

      const decoded = verifyToken(token);
      req.userId = decoded.userId;
      
      const User = require('../models/User');
      const user = await User.findById(req.userId);
      if (user) {
        req.user = user;
      }
    }
    next();
  } catch (error) {
    // Ignore error for optional auth
    next();
  }
};

module.exports = {
  auth,
  adminAuth,
  superAdminAuth,
  optionalAuth
};
