const getBaseUrl = () => {
  // #ifdef H5
  if (import.meta.env.DEV) {
    return '/api';
  }
  // #endif
  // 开发模式（H5 已在上方处理，此处处理小程序等平台）
  if (import.meta.env.DEV) {
    return 'http://localhost:3000/api';
  }
  // 生产环境使用当前构建版本的线上地址（A=商业版 yizhansa.cn / B=个人版 yizhancs.cn）
  return __API_BASE__;
};

export const BASE_URL = getBaseUrl();

// A/B 版本 OSS 域名与站点域名（A=商业版 yizhansa.cn / B=个人版 yizhancs.cn）
export const OSS_BASE_URL = __EDITION__ === 'a' ? 'https://oss.yizhansa.cn' : 'https://oss.yizhancs.cn';
export const SITE_URL = __EDITION__ === 'a' ? 'https://yizhansa.cn' : 'https://yizhancs.cn';

import { getHmacKey } from '@/utils/keyObfuscation.js';
import CryptoJS from 'crypto-js';

/**
 * 跨平台 base64 编码
 */
function _btoa(str) {
  if (typeof btoa === 'function') return btoa(str);
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let output = '';
  for (let i = 0; i < str.length; i += 3) {
    const a = str.charCodeAt(i);
    const b = str.charCodeAt(i + 1);
    const c = str.charCodeAt(i + 2);
    output += chars[(a >> 2)] + chars[((a & 3) << 4) | (b >> 4)];
    output += isNaN(b) ? '=' : chars[((b & 15) << 2) | (c >> 6)];
    output += isNaN(c) ? '=' : chars[c & 63];
  }
  return output;
}

/**
 * 生成 HMAC-SHA256 签名 token（使用 crypto-js，跨平台兼容）
 */
function _genToken(rawToken, ts) {
  if (!rawToken) return '';
  if (!ts) ts = Date.now();
  const msg = `${rawToken}#${ts}`;
  const hmac = CryptoJS.HmacSHA256(msg, getHmacKey());
  const hex = hmac.toString(CryptoJS.enc.Hex);
  return _btoa(`${hex}#${rawToken}#${ts}`);
}

import { decryptResponseData, doubleDecryptResponseData } from '@/utils/contentDecrypt.js';

const request = async (options) => {
  const rawToken = uni.getStorageSync('rawToken') || '';
  // 同步生成加密 token（crypto-js 是同步的，无需 await）
  const encryptedToken = _genToken(rawToken);
  
  return new Promise((resolve, reject) => {
    const token = uni.getStorageSync('token') || '';
    let isAborted = false;
    const maxRetries = 2;
    let retryCount = 0;
    
    const fullUrl = BASE_URL + options.url;
    
    const makeRequest = () => {
      const requestTask = uni.request({
        url: fullUrl,
        method: options.method || 'GET',
        data: options.data || {},
        timeout: 10000,
        header: {
          'Content-Type': 'application/json',
          'Authorization': token ? `Bearer ${token}` : '',
          'x-encrypted-token': encryptedToken || '',
          ...options.header
        },
        success: async (res) => {
          if (isAborted) return;
          if (res.statusCode === 200) {
            if (res.data.code === 0) {
              if (res.data._dataEncrypted && typeof res.data.data === 'string') {
                try {
                  let dd = await doubleDecryptResponseData(res.data.data);
                  if (!dd) {
                    dd = await decryptResponseData(res.data.data);
                  }
                  if (dd) {
                    res.data.data = dd;
                  }
                } catch (e) {
                  console.error('响应数据解密失败:', e);
                }
              }
              resolve(res.data);
            } else {
              if (!options.noToast) {
                uni.showToast({ title: res.data.message || '请求失败', icon: 'none' });
              }
              reject(res.data);
            }
          } else if (res.statusCode === 401 || res.statusCode === 403) {
            const shouldRedirect = options.redirectToLogin !== false;
            if (shouldRedirect && !options.noToast) {
              uni.showToast({ title: res.statusCode === 401 ? '请先登录' : '权限不足', icon: 'none' });
            }
            uni.removeStorageSync('token');
            uni.removeStorageSync('userId');
            if (shouldRedirect) {
              const pages = getCurrentPages();
              const currentPage = pages[pages.length - 1]?.route;
              if (currentPage !== 'pages/login/login') {
                setTimeout(() => { uni.reLaunch({ url: '/pages/login/login' }); }, 1500);
              }
            }
            reject(res.data);
          } else {
            if (!options.noToast) {
              uni.showToast({ title: res.data.message || '网络错误', icon: 'none' });
            }
            reject(res.data);
          }
        },
        fail: (err) => {
          if (isAborted) return;
          if (err.errMsg && (err.errMsg.includes('abort') || err.errMsg.includes('timeout'))) {
            if (retryCount < maxRetries) {
              retryCount++;
              setTimeout(makeRequest, 500 * retryCount);
              return;
            }
            uni.showToast({ title: '连接超时，请检查网络和服务端', icon: 'none', duration: 3000 });
          } else {
            uni.showToast({ title: '网络错误，请稍后重试', icon: 'none', duration: 2000 });
          }
          reject(err);
        }
      });
      options.requestTask = requestTask;
    };
    makeRequest();
  });
};

request.get = (url, params = {}) => request({ url, method: 'GET', data: params });
request.post = (url, data = {}) => request({ url, method: 'POST', data });
request.put = (url, data = {}) => request({ url, method: 'PUT', data });
request.delete = (url, data = {}) => request({ url, method: 'DELETE', data });

export default request;
export { request };
