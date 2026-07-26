const getBaseUrl = () => 'https://yizhansa.cn/api';

export const BASE_URL = getBaseUrl();

import { getHmacKey } from '@/utils/keyObfuscation.js';

async function _genToken(rawToken, ts) {
  if (!rawToken) return '';
  if (!ts) ts = Date.now();
  const msg = `${rawToken}#${ts}`;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(getHmacKey()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(msg));
  const hex = Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
  return btoa(`${hex}#${rawToken}#${ts}`);
}

import { decryptResponseData, doubleDecryptResponseData } from '@/utils/contentDecrypt.js';

const request = async (options) => {
  const rawToken = uni.getStorageSync('rawToken') || '';
  const encryptedToken = rawToken ? await _genToken(rawToken) : '';
  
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
