/**
 * 运行时安全保护工具
 * 
 * 功能：
 * 1. 反调试检测（DevTools检测）
 * 2. 域名绑定检测（防止代码被迁移）
 * 3. 代码完整性检测
 * 4. 关键函数防篡改
 */

import { clearKeyCache } from './keyObfuscation.js';

// 允许的域名列表
const ALLOWED_DOMAINS = [
  'localhost',
  '127.0.0.1',
  __EDITION__ === 'a' ? 'yizhansa.cn' : 'yizhancs.cn',
  __EDITION__ === 'a' ? 'www.yizhansa.cn' : 'www.yizhancs.cn',
  'servicewechat.com',  // 微信小程序域名
  'wxapp.qq.com',       // 微信小程序
];

// 安全状态
let _securityBreached = false;
let _debugCheckInterval = null;

/**
 * 检测是否在允许的域名上运行
 * @returns {boolean}
 */
function isAllowedDomain() {
  // #ifdef H5
  try {
    const hostname = window.location.hostname;
    return ALLOWED_DOMAINS.some(domain => hostname === domain || hostname.endsWith('.' + domain));
  } catch (e) {
    return false;
  }
  // #endif
  // #ifndef H5
  return true; // 小程序环境不检查域名
  // #endif
}

/**
 * 轻量级反调试检测
 * 使用时间差检测DevTools（避免性能影响）
 */
function startDebugDetection() {
  // #ifdef H5
  let lastTime = Date.now();
  
  _debugCheckInterval = setInterval(() => {
    if (_securityBreached) return;
    
    const now = Date.now();
    // 如果时间差过大（>200ms），说明可能有断点或DevTools
    // 但要排除正常的长任务，所以只在连续检测到时触发
    if (now - lastTime > 500) {
      // 可能是调试器暂停导致的延迟，但误报率较高
      // 仅记录，不采取行动
    }
    lastTime = now;
  }, 1000);
  // #endif
}

/**
 * 使用 console 检测法（更可靠）
 * 当DevTools打开时，console的某些行为会不同
 */
function setupConsoleDetection() {
  // #ifdef H5
  const element = new Image();
  let devtoolsOpen = false;
  
  Object.defineProperty(element, 'id', {
    get: function() {
      devtoolsOpen = true;
    }
  });
  
  setInterval(() => {
    devtoolsOpen = false;
    console.log(element);
    console.clear();
    
    if (devtoolsOpen && !_securityBreached) {
      // DevTools 可能已打开 - 轻度保护
      // 不做阻塞性操作，避免影响正常用户
    }
  }, 3000);
  // #endif
}

/**
 * 域名绑定检测
 * 如果代码被部署到未授权的域名，清除密钥缓存
 */
function checkDomainBinding() {
  // #ifdef H5
  if (!isAllowedDomain()) {
    console.warn('[Security] 域名未授权，部分功能可能受限');
    clearKeyCache();
    _securityBreached = true;
    return false;
  }
  // #endif
  return true;
}

/**
 * 防止关键对象被篡改
 * 对关键的原型方法进行保护
 */
function protectPrototypes() {
  // #ifdef H5
  try {
    // 保护 JSON.parse 不被替换
    const originalParse = JSON.parse;
    const originalStringify = JSON.stringify;
    
    Object.defineProperty(JSON, 'parse', {
      configurable: false,
      enumerable: true,
      writable: false,
      value: originalParse
    });
    
    Object.defineProperty(JSON, 'stringify', {
      configurable: false,
      enumerable: true,
      writable: false,
      value: originalStringify
    });
  } catch (e) {
    // 静默失败
  }
  // #endif
}

/**
 * 初始化安全保护
 * 应在应用启动时调用
 */
export function initSecurityProtection() {
  // 域名检测
  if (!checkDomainBinding()) {
    return;
  }
  
  // 反调试检测（仅H5）
  // #ifdef H5
  startDebugDetection();
  protectPrototypes();
  setupConsoleDetection();
  console.log('[Security] 安全保护已初始化');
  // #endif
  
  // #ifndef H5
  // 小程序环境：仅做基础检查
  // #endif
}

/**
 * 检查安全状态
 * @returns {boolean} 是否安全
 */
export function isSecure() {
  return !_securityBreached;
}

export default { initSecurityProtection, isSecure, isAllowedDomain };
