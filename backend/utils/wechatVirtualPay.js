/**
 * 微信小程序虚拟支付工具类
 * 用于生成 wx.requestVirtualPayment 所需的签名参数
 * 
 * 参考文档:
 * - 虚拟支付: https://developers.weixin.qq.com/miniprogram/dev/platform-capabilities/business-capabilities/virtual-payment.html
 * - API: https://developers.weixin.qq.com/miniprogram/dev/api/payment/wx.requestVirtualPayment.html
 * - 签名详解: https://developers.weixin.qq.com/miniprogram/dev/platform-capabilities/industry/virtual-payment.html
 */
const crypto = require('crypto');

/**
 * 获取虚拟支付配置
 * 优先从数据库缓存读取（管理后台配置），其次从环境变量读取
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
      "SELECT config_key, config_value FROM app_configs WHERE config_key IN ('wx_virtual_pay_offer_id', 'wx_virtual_pay_app_key', 'wx_virtual_pay_env')"
    );
    const configs = {};
    rows.forEach(row => { configs[row.config_key] = row.config_value; });
    configCache = {
      offerId: configs.wx_virtual_pay_offer_id || process.env.WX_VIRTUAL_PAY_OFFER_ID || '',
      appKey: configs.wx_virtual_pay_app_key || process.env.WX_VIRTUAL_PAY_APP_KEY || '',
      env: parseInt(configs.wx_virtual_pay_env || process.env.WX_VIRTUAL_PAY_ENV || '0')
    };
    configCacheTime = now;
    return configCache;
  } catch (e) {
    // 数据库查询失败时回退到环境变量
    return getConfig();
  }
}

function getConfig() {
  return {
    offerId: process.env.WX_VIRTUAL_PAY_OFFER_ID || '',
    appKey: process.env.WX_VIRTUAL_PAY_APP_KEY || '',
    env: parseInt(process.env.WX_VIRTUAL_PAY_ENV || '0')
  };
}

/**
 * 生成 paySig（支付签名）
 * 
 * 算法: HMAC-SHA256(appKey, signData字段按key的ASCII码升序拼接)
 * 拼接格式: key1=value1&key2=value2&key3=value3
 * 
 * @param {Object} signDataObj - signData 对象
 * @param {string} appKey - 虚拟支付后台获取的 appKey
 * @returns {string} paySig 签名值 (hex)
 */
function generatePaySig(signDataObj, appKey) {
  // 1. 按 key 的 ASCII 码升序排列
  const sortedKeys = Object.keys(signDataObj).sort();

  // 2. 拼接为 key1=value1&key2=value2 格式
  const concatStr = sortedKeys.map(k => `${k}=${signDataObj[k]}`).join('&');

  // 3. HMAC-SHA256 签名
  const hmac = crypto.createHmac('sha256', appKey);
  hmac.update(concatStr);
  return hmac.digest('hex');
}

/**
 * 生成 signature（用户态签名）
 * 
 * 算法: SHA256(signData JSON字符串 + session_key)
 * 
 * @param {string} signDataStr - signData 的 JSON 字符串
 * @param {string} sessionKey - 用户最新的 session_key
 * @returns {string} signature 签名值 (hex)
 */
function generateSignature(signDataStr, sessionKey) {
  const hash = crypto.createHash('sha256');
  hash.update(signDataStr + sessionKey);
  return hash.digest('hex');
}

/**
 * 构造虚拟支付完整参数（供前端调用 wx.requestVirtualPayment）
 * 
 * @param {Object} params
 * @param {string} params.orderNo - 业务订单号 (8-32字符)
 * @param {string} params.productId - 道具ID (在虚拟支付后台配置)
 * @param {number} params.goodsPrice - 道具单价 (单位:分)
 * @param {number} [params.buyQuantity=1] - 购买数量
 * @param {string} [params.attach] - 透传数据 (发货通知时原样返回)
 * @param {string} sessionKey - 用户最新的 session_key
 * @returns {Promise<Object>} { signData, paySig, signature, mode }
 */
async function generateVirtualPayParams(params, sessionKey) {
  const config = await getConfigFromDB();

  // 构造 signData 对象
  const signDataObj = {
    offerId: config.offerId,
    buyQuantity: params.buyQuantity || 1,
    env: config.env,
    currencyType: 'CNY',
    productId: params.productId,
    goodsPrice: params.goodsPrice,
    outTradeNo: params.orderNo,
    attach: params.attach || params.orderNo,
    mode: 'short_series_goods'
  };

  // signData 必须是字符串形式传给前端
  const signDataStr = JSON.stringify(signDataObj);

  // 生成双签名
  const paySig = generatePaySig(signDataObj, config.appKey);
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
 * @returns {Promise<boolean>}
 */
async function isConfigured() {
  const config = await getConfigFromDB();
  return !!(config.offerId && config.appKey);
}

module.exports = {
  generateVirtualPayParams,
  generatePaySig,
  generateSignature,
  isConfigured
};
