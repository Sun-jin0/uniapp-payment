/**
 * 微信小程序虚拟支付工具类
 * 用于生成 wx.requestVirtualPayment 所需的签名参数
 * 以及调用微信虚拟支付服务端 API
 * 
 * 参考文档:
 * - 虚拟支付: https://developers.weixin.qq.com/miniprogram/dev/platform-capabilities/business-capabilities/virtual-payment.html
 * - API列表: https://developers.weixin.qq.com/miniprogram/dev/server/API/VirtualPayment/index.html
 * - 签名详解: 文档"2.5 签名详解"章节
 * 
 * 签名算法:
 * - paySig   = hex(hmac_sha256(appKey, uri + '&' + signData))
 * - signature = hex(hmac_sha256(session_key, signData))
 * 
 * uri 规则:
 * - 客户端 wx.requestVirtualPayment: uri 固定为 "requestVirtualPayment"
 * - 服务端 API: uri 为 API 路径, 如 "/xpay/start_upload_goods"
 */
const crypto = require('crypto');

/**
 * 获取虚拟支付配置
 * 优先从数据库缓存读取（管理后台配置），其次从环境变量读取
 * 注意：沙箱(appKeySandbox)和现网(appKey)使用不同的 appKey
 */
let configCache = null;
let configCacheTime = 0;
const CONFIG_CACHE_TTL = 5 * 60 * 1000; // 5分钟缓存

async function getConfigFromDB() {
  const now = Date.now();
  if (configCache && (now - configCacheTime) < CONFIG_CACHE_TTL) {
    return configCache;
  }
  try {
    const pool = require('../config/mysql');
    const [rows] = await pool.query(
      "SELECT config_key, config_value FROM app_configs WHERE config_key IN ('wx_virtual_pay_offer_id', 'wx_virtual_pay_app_key', 'wx_virtual_pay_app_key_sandbox', 'wx_virtual_pay_env')"
    );
    const configs = {};
    rows.forEach(row => { configs[row.config_key] = row.config_value; });
    
    const env = parseInt(configs.wx_virtual_pay_env || process.env.WX_VIRTUAL_PAY_ENV || '0');
    const appKeyProd = configs.wx_virtual_pay_app_key || process.env.WX_VIRTUAL_PAY_APP_KEY || '';
    const appKeySandbox = configs.wx_virtual_pay_app_key_sandbox || process.env.WX_VIRTUAL_PAY_APP_KEY_SANDBOX || '';
    const appKey = env === 1 ? appKeySandbox : appKeyProd;
    
    configCache = {
      offerId: configs.wx_virtual_pay_offer_id || process.env.WX_VIRTUAL_PAY_OFFER_ID || '',
      appKey,
      appKeyProd,
      appKeySandbox,
      env
    };
    configCacheTime = now;
    console.log(`[虚拟支付] 配置加载: offerId=${configCache.offerId}, env=${env}(${env === 1 ? '沙箱' : '现网'}), appKey=${appKey ? appKey.substring(0, 6) + '...' : '未配置'}`);
    return configCache;
  } catch (e) {
    console.error('[虚拟支付] 数据库查询失败，回退到环境变量:', e.message);
    return getConfig();
  }
}

function getConfig() {
  const env = parseInt(process.env.WX_VIRTUAL_PAY_ENV || '0');
  const appKeyProd = process.env.WX_VIRTUAL_PAY_APP_KEY || '';
  const appKeySandbox = process.env.WX_VIRTUAL_PAY_APP_KEY_SANDBOX || '';
  return {
    offerId: process.env.WX_VIRTUAL_PAY_OFFER_ID || '',
    appKey: env === 1 ? appKeySandbox : appKeyProd,
    appKeyProd,
    appKeySandbox,
    env
  };
}

/**
 * HMAC-SHA256 辅助函数
 */
function hmacSha256Hex(key, data) {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest('hex');
}

/**
 * 生成 paySig（支付签名）
 * 官方算法: paySig = hex(hmac_sha256(appKey, uri + '&' + signData))
 */
function generatePaySig(uri, signDataStr, appKey) {
  return hmacSha256Hex(appKey, `${uri}&${signDataStr}`);
}

/**
 * 生成 signature（用户态签名）
 * 官方算法: signature = hex(hmac_sha256(session_key, signData))
 */
function generateSignature(signDataStr, sessionKey) {
  return hmacSha256Hex(sessionKey, signDataStr);
}

/**
 * 构造虚拟支付完整参数（供前端调用 wx.requestVirtualPayment）
 */
async function generateVirtualPayParams(params, sessionKey) {
  const config = await getConfigFromDB();

  const signDataObj = {
    offerId: config.offerId,
    buyQuantity: params.buyQuantity || 1,
    env: config.env,
    currencyType: 'CNY',
    productId: params.productId,
    goodsPrice: params.goodsPrice,
    outTradeNo: params.orderNo,
    attach: params.attach || params.orderNo
  };

  if (params.activitySellingPrice && params.activitySellingPrice < params.goodsPrice) {
    signDataObj.activitySellingPrice = params.activitySellingPrice;
  }

  const signDataStr = JSON.stringify(signDataObj);

  console.log(`[虚拟支付] 签名参数: env=${config.env}, offerId=${config.offerId}, productId=${params.productId}, goodsPrice=${params.goodsPrice}分, activitySellingPrice=${params.activitySellingPrice || '无'}分, orderNo=${params.orderNo}`);

  const paySig = generatePaySig('requestVirtualPayment', signDataStr, config.appKey);
  const signature = generateSignature(signDataStr, sessionKey);

  return {
    signData: signDataStr,
    paySig,
    signature,
    mode: 'short_series_goods'
  };
}

/**
 * 检查虚拟支付是否已配置
 */
async function isConfigured() {
  const config = await getConfigFromDB();
  return !!(config.offerId && config.appKey);
}

// ==================== access_token 缓存 ====================
let accessTokenCache = null;
let accessTokenCacheTime = 0;
const ACCESS_TOKEN_CACHE_TTL = 7200 * 1000 - 300 * 1000; // 7200秒有效期，提前300秒刷新

/**
 * 获取微信 access_token（带缓存）
 * @returns {Promise<string>}
 */
async function getAccessToken() {
  const now = Date.now();
  if (accessTokenCache && (now - accessTokenCacheTime) < ACCESS_TOKEN_CACHE_TTL) {
    return accessTokenCache;
  }

  const pool = require('../config/mysql');
  const [rows] = await pool.query(
    "SELECT config_value FROM app_configs WHERE config_key IN ('wx_app_id', 'wx_app_secret')"
  );
  const configs = {};
  rows.forEach(row => { configs[row.config_key] = row.config_value; });

  const appId = configs.wx_app_id || process.env.WX_APP_ID;
  const appSecret = configs.wx_app_secret || process.env.WX_APP_SECRET;

  if (!appId || !appSecret) {
    throw new Error('微信 AppID 或 AppSecret 未配置');
  }

  const axios = require('axios');
  const res = await axios.get(
    `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${appId}&secret=${appSecret}`
  );

  if (res.data.errcode) {
    throw new Error(`获取access_token失败: ${res.data.errmsg}`);
  }

  accessTokenCache = res.data.access_token;
  accessTokenCacheTime = now;
  console.log(`[虚拟支付] access_token 已刷新: ${accessTokenCache.substring(0, 10)}...`);
  return accessTokenCache;
}

/**
 * 清除配置和 access_token 缓存（管理员修改配置后调用）
 */
function clearCache() {
  configCache = null;
  configCacheTime = 0;
  accessTokenCache = null;
  accessTokenCacheTime = 0;
}

// ==================== 频控重试包装器 ====================

/**
 * 带频控重试的调用包装器
 * 微信虚拟支付 API 有频率限制(errcode=268490015)，需要指数退避重试
 * 
 * @param {Function} fn - 返回 Promise 的异步函数
 * @param {number} maxRetries - 最大重试次数，默认3
 * @param {number} baseDelay - 基础延迟(ms)，默认1000
 * @returns {Promise<*>} fn 的返回值
 */
async function callWithRetry(fn, maxRetries = 3, baseDelay = 1000) {
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      // 检测频控错误 268490015
      const isRateLimit = err.message && err.message.includes('268490015');
      if (isRateLimit && attempt < maxRetries) {
        const delay = baseDelay * Math.pow(2, attempt);
        console.warn(`[虚拟支付] 频控限制，${delay}ms 后重试 (${attempt + 1}/${maxRetries})...`);
        await new Promise(resolve => setTimeout(resolve, delay));
      } else {
        throw err;
      }
    }
  }
  throw lastError;
}

// ==================== 通用 API 调用方法 ====================

/**
 * 调用微信虚拟支付服务端 API 的通用方法（仅支付签名 pay_sig）
 * 适用于: upload_goods, query_upload_goods, start_publish_goods, query_publish_goods
 * 
 * @param {string} uri - API 路径, 如 "/xpay/start_upload_goods"
 * @param {Object} requestBody - 请求体对象
 * @param {number} [env] - 环境覆盖
 * @returns {Promise<Object>} 微信 API 返回数据
 */
async function callWxPayApi(uri, requestBody, env) {
  const config = await getConfigFromDB();
  const accessToken = await getAccessToken();
  const useEnv = env !== undefined ? env : config.env;
  const appKey = useEnv === 1 ? config.appKeySandbox : config.appKeyProd;

  if (!appKey) {
    throw new Error(`虚拟支付 ${useEnv === 1 ? '沙箱' : '现网'} AppKey 未配置`);
  }

  const bodyStr = JSON.stringify(requestBody);
  const paySig = generatePaySig(uri, bodyStr, appKey);

  console.log(`[虚拟支付] API调用: ${uri}, paySig=${paySig.substring(0, 10)}...`);

  const axios = require('axios');
  const res = await axios.post(
    `https://api.weixin.qq.com${uri}?access_token=${accessToken}&pay_sig=${paySig}`,
    bodyStr,
    { headers: { 'Content-Type': 'application/json' } }
  );

  if (res.data.errcode !== 0) {
    console.error(`[虚拟支付] API调用失败: uri=${uri}, errcode=${res.data.errcode}, errmsg=${res.data.errmsg}`);
    throw new Error(`API调用失败(${uri}): errcode=${res.data.errcode}, errmsg=${res.data.errmsg}`);
  }

  return res.data;
}

/**
 * 调用微信虚拟支付服务端 API（需要支付签名 pay_sig + 用户态签名 signature）
 * 适用于: query_order, refund_order
 * 
 * 用户态签名: signature = hex(hmac_sha256(session_key, requestBody))
 * 
 * @param {string} uri - API 路径
 * @param {Object} requestBody - 请求体对象
 * @param {string} sessionKey - 用户 session_key
 * @param {number} [env] - 环境覆盖
 * @returns {Promise<Object>} 微信 API 返回数据
 */
async function callWxPayApiWithUserSig(uri, requestBody, sessionKey, env) {
  const config = await getConfigFromDB();
  const accessToken = await getAccessToken();
  const useEnv = env !== undefined ? env : config.env;
  const appKey = useEnv === 1 ? config.appKeySandbox : config.appKeyProd;

  if (!appKey) {
    throw new Error(`虚拟支付 ${useEnv === 1 ? '沙箱' : '现网'} AppKey 未配置`);
  }

  if (!sessionKey) {
    throw new Error('用户态签名需要 session_key，但未提供');
  }

  const bodyStr = JSON.stringify(requestBody);
  const paySig = generatePaySig(uri, bodyStr, appKey);
  const signature = generateSignature(bodyStr, sessionKey);

  console.log(`[虚拟支付] API调用(含用户态签名): ${uri}, paySig=${paySig.substring(0, 10)}..., signature=${signature.substring(0, 10)}...`);

  const axios = require('axios');
  const res = await axios.post(
    `https://api.weixin.qq.com${uri}?access_token=${accessToken}&pay_sig=${paySig}&signature=${signature}`,
    bodyStr,
    { headers: { 'Content-Type': 'application/json' } }
  );

  if (res.data.errcode !== 0) {
    console.error(`[虚拟支付] API调用失败: uri=${uri}, errcode=${res.data.errcode}, errmsg=${res.data.errmsg}`);
    throw new Error(`API调用失败(${uri}): errcode=${res.data.errcode}, errmsg=${res.data.errmsg}`);
  }

  return res.data;
}

// ==================== 道具管理 API ====================

/**
 * 上传道具到微信虚拟支付平台
 * API: POST /xpay/start_upload_goods
 * 
 * @param {Object} item - 道具信息
 * @param {string} item.id - 道具ID（对应 product_id）
 * @param {string} item.name - 道具名称
 * @param {number} item.price - 道具单价（分）
 * @param {string} item.remark - 道具备注
 * @param {string} [item.itemUrl] - 道具图片URL
 * @param {number} [env] - 环境 0=正式 1=沙箱
 * @returns {Promise<Object>}
 */
async function uploadGoodsItem(item, env) {
  const config = await getConfigFromDB();
  const useEnv = env !== undefined ? env : config.env;

  const requestBody = {
    upload_item: [{
      id: item.id,
      name: item.name,
      price: item.price,
      remark: item.remark,
      item_url: item.itemUrl || ''
    }],
    env: useEnv
  };

  console.log(`[虚拟支付] 上传道具: id=${item.id}, name=${item.name}, price=${item.price}分, env=${useEnv}(${useEnv === 1 ? '沙箱' : '现网'})`);

  return await callWxPayApi('/xpay/start_upload_goods', requestBody, useEnv);
}

/**
 * 查询批量上传道具任务状态
 * API: POST /xpay/query_upload_goods
 * 
 * @param {number} [env] - 环境 0=正式 1=沙箱
 * @returns {Promise<Object>} { errcode, errmsg, upload_item, status }
 *   status: 0=无任务运行 1=任务运行中 2=上传失败或部分失败 3=上传成功
 */
async function queryUploadGoods(env) {
  const config = await getConfigFromDB();
  const useEnv = env !== undefined ? env : config.env;

  return await callWxPayApi('/xpay/query_upload_goods', { env: useEnv }, useEnv);
}

/**
 * 发布道具到微信虚拟支付平台（上传后必须发布，用户才能购买）
 * API: POST /xpay/start_publish_goods
 * 一次仅支持发布一个道具
 * 
 * @param {string} productId - 道具ID
 * @param {number} [env] - 环境 0=正式 1=沙箱
 * @returns {Promise<Object>}
 */
async function publishGoodsItem(productId, env) {
  const config = await getConfigFromDB();
  const useEnv = env !== undefined ? env : config.env;

  const requestBody = {
    publish_item: [{ id: productId }],
    env: useEnv
  };

  console.log(`[虚拟支付] 发布道具: id=${productId}, env=${useEnv}(${useEnv === 1 ? '沙箱' : '现网'})`);

  return await callWxPayApi('/xpay/start_publish_goods', requestBody, useEnv);
}

/**
 * 查询批量发布道具任务状态
 * API: POST /xpay/query_publish_goods
 * 
 * @param {number} [env] - 环境 0=正式 1=沙箱
 * @returns {Promise<Object>}
 */
async function queryPublishGoods(env) {
  const config = await getConfigFromDB();
  const useEnv = env !== undefined ? env : config.env;

  return await callWxPayApi('/xpay/query_publish_goods', { env: useEnv }, useEnv);
}

// ==================== 订单管理 API ====================

/**
 * 查询微信订单详情（现金单，非代币单）
 * API: POST /xpay/query_order
 * 需要: 支付签名(pay_sig) + 用户态签名(signature)
 * 
 * @param {Object} params
 * @param {string} params.openid - 用户openid
 * @param {string} [params.orderId] - 商户订单号(outTradeNo)
 * @param {string} [params.wxOrderId] - 微信内部单号(与orderId二选一)
 * @param {string} params.sessionKey - 用户session_key（用户态签名需要）
 * @param {number} [params.env] - 环境
 * @returns {Promise<Object>} { errcode, errmsg, order: { order_id, status, order_fee, paid_fee, left_fee, ... } }
 */
async function queryOrder(params) {
  const config = await getConfigFromDB();
  const useEnv = params.env !== undefined ? params.env : config.env;

  const requestBody = {
    openid: params.openid,
    env: useEnv
  };
  if (params.orderId) requestBody.order_id = params.orderId;
  if (params.wxOrderId) requestBody.wx_order_id = params.wxOrderId;

  console.log(`[虚拟支付] 查询订单: orderId=${params.orderId || ''}, wxOrderId=${params.wxOrderId || ''}`);

  return await callWxPayApiWithUserSig('/xpay/query_order', requestBody, params.sessionKey, useEnv);
}

/**
 * 发起虚拟支付订单退款
 * API: POST /xpay/refund_order
 * 需要: 支付签名(pay_sig) + 用户态签名(signature)
 * 可对支付时间 365 天以内的订单发起退款
 * 启动后需调用 query_order 查询退款单状态
 * 
 * @param {Object} params
 * @param {string} params.openid - 用户openid
 * @param {string} params.orderId - 原支付订单号(outTradeNo)
 * @param {string} params.refundOrderId - 退款单号(需唯一, 8-32字符, 仅允许字母数字'_' '-')
 * @param {number} params.leftFee - 订单剩余可退金额(分,从queryOrder获取)
 * @param {number} params.refundFee - 退款金额(分,需(0,left_fee])
 * @param {string} params.sessionKey - 用户session_key（用户态签名需要）
 * @param {string} [params.bizMeta] - 商家自定义数据, 长度[0,1024]
 * @param {string} [params.refundReason] - 退款原因: "0"暂无 "1"产品问题 "2"售后问题 "3"意愿问题 "4"价格问题 "5"其他
 * @param {string} [params.reqFrom] - 退款来源: "1"人工客服 "2"用户自己 "3"其它
 * @param {number} [params.env] - 环境
 * @returns {Promise<Object>} { errcode, errmsg, refund_order_id, refund_wx_order_id, pay_order_id, pay_wx_order_id }
 */
async function refundOrder(params) {
  const config = await getConfigFromDB();
  const useEnv = params.env !== undefined ? params.env : config.env;

  const requestBody = {
    openid: params.openid,
    order_id: params.orderId,
    refund_order_id: params.refundOrderId,
    left_fee: params.leftFee,
    refund_fee: params.refundFee,
    biz_meta: params.bizMeta || `refund_${Date.now()}`,
    refund_reason: params.refundReason || '3',  // 默认: 意愿问题
    req_from: params.reqFrom || '1',  // 默认: 人工客服退款
    env: useEnv
  };

  console.log(`[虚拟支付] 发起退款: orderId=${params.orderId}, refundOrderId=${params.refundOrderId}, refundFee=${params.refundFee}分, leftFee=${params.leftFee}分`);

  return await callWxPayApiWithUserSig('/xpay/refund_order', requestBody, params.sessionKey, useEnv);
}

/**
 * 通知已发货完成（现金单）
 * API: POST /xpay/notify_provide_goods
 * 注意: 只需 access_token，不需要 pay_sig 和 signature
 * 正常通过 xpay_goods_deliver_notify 消息推送返回成功就不需要调用此API
 * 此接口用于异常情况推送不成功时手动将单改成已发货状态
 * 
 * @param {Object} params
 * @param {string} [params.orderId] - 订单号(outTradeNo)，与wxOrderId二选一
 * @param {string} [params.wxOrderId] - 微信内部单号，与orderId二选一
 * @param {number} [params.env] - 环境
 * @returns {Promise<Object>}
 */
async function notifyProvideGoods(params) {
  const config = await getConfigFromDB();
  const useEnv = params.env !== undefined ? params.env : config.env;
  const accessToken = await getAccessToken();

  const requestBody = {
    env: useEnv
  };
  if (params.orderId) requestBody.order_id = params.orderId;
  if (params.wxOrderId) requestBody.wx_order_id = params.wxOrderId;

  console.log(`[虚拟支付] 通知发货: orderId=${params.orderId || ''}`);

  // 此接口只需要 access_token，不需要 pay_sig 和 signature
  const axios = require('axios');
  const res = await axios.post(
    `https://api.weixin.qq.com/xpay/notify_provide_goods?access_token=${accessToken}`,
    JSON.stringify(requestBody),
    { headers: { 'Content-Type': 'application/json' } }
  );

  if (res.data.errcode !== 0) {
    console.error(`[虚拟支付] 通知发货失败: errcode=${res.data.errcode}, errmsg=${res.data.errmsg}`);
    throw new Error(`通知发货失败: errcode=${res.data.errcode}, errmsg=${res.data.errmsg}`);
  }

  return res.data;
}

module.exports = {
  generateVirtualPayParams,
  generatePaySig,
  generateSignature,
  isConfigured,
  getAccessToken,
  clearCache,
  callWithRetry,
  // 道具管理
  uploadGoodsItem,
  queryUploadGoods,
  publishGoodsItem,
  queryPublishGoods,
  // 订单管理
  queryOrder,
  refundOrder,
  notifyProvideGoods
};
