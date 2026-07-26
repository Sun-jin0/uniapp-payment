/**
 * 微信消息推送控制器
 * 处理微信平台推送的事件消息，包括虚拟支付发货通知等
 * 
 * 参考文档:
 * - 消息推送: https://developers.weixin.qq.com/miniprogram/dev/framework/server-ability/message-push.html
 * - 虚拟支付发货推送: https://developers.weixin.qq.com/miniprogram/dev/platform-capabilities/business-capabilities/virtual-payment.html
 */
const crypto = require('crypto');
const Order = require('../models/Order');
const Membership = require('../models/Membership');

/**
 * 验证消息推送URL有效性
 * 微信在配置消息推送URL时会发送GET请求进行验证
 * 
 * 验证逻辑: SHA1(sort([token, timestamp, nonce])) == signature
 * 验证成功必须返回echostr原值（纯文本），不能返回JSON
 */
const verifyUrl = (req, res) => {
  const { signature, timestamp, nonce, echostr } = req.query;
  const token = process.env.WX_MSG_TOKEN;

  console.log('[wxMessage] 收到URL验证请求:', { signature, timestamp, nonce, echostr: echostr ? echostr.substring(0, 10) + '...' : 'missing' });

  if (!token) {
    console.error('[wxMessage] WX_MSG_TOKEN 未配置，请在.env中设置');
    return res.status(500).send('Token not configured');
  }

  if (!signature || !timestamp || !nonce || !echostr) {
    console.error('[wxMessage] 缺少必要参数');
    return res.status(400).send('Missing parameters');
  }

  // 按字典序排序并拼接
  const tmpArr = [token, timestamp, nonce].sort();
  const tmpStr = crypto.createHash('sha1').update(tmpArr.join('')).digest('hex');

  if (tmpStr === signature) {
    console.log('[wxMessage] ✅ URL验证成功');
    // 必须返回echostr原值（纯文本），不能返回JSON
    // 设置正确的Content-Type确保微信能正确接收
    res.set('Content-Type', 'text/plain');
    res.send(echostr);
  } else {
    console.error('[wxMessage] ❌ URL验证失败', { 
      received_signature: signature, 
      computed_signature: tmpStr,
      token_used: token.substring(0, 3) + '***',
      sorted_params: tmpArr.join('')
    });
    res.status(403).send('Invalid signature');
  }
};

/**
 * 简易XML解析（仅提取关键节点，避免引入额外依赖）
 * 对于复杂的XML消息，建议后续引入xml2js库
 */
function parseXml(xmlStr) {
  const result = {};
  
  // 提取普通节点
  const regex = /<(\w+)><!\[CDATA\[(.*?)\]\]><\/\1>|<(\w+)>(.*?)<\/\3>/g;
  let match;
  while ((match = regex.exec(xmlStr)) !== null) {
    const key = match[1] || match[3];
    const value = match[2] || match[4];
    if (key && value) {
      result[key] = value;
    }
  }
  
  return result;
}

/**
 * 处理微信消息推送
 * 
 * 支持的事件类型:
 * - xpay_goods_deliver_notify: 虚拟支付道具发货通知
 * - xpay_coin_pay_notify: 代币支付通知
 * - xpay_refund_notify: 退款通知
 * - xpay_subscribe_ios_refund_query_notify: iOS退款问询
 * 
 * 响应格式: <xml><ErrCode>0</ErrCode><ErrMsg><![CDATA[success]]></ErrMsg></xml>
 */
const handleMessage = async (req, res) => {
  try {
    // 1. 获取请求体（可能是raw格式或已解析）
    let xmlStr = '';
    if (typeof req.body === 'string') {
      xmlStr = req.body;
    } else if (Buffer.isBuffer(req.body)) {
      xmlStr = req.body.toString('utf-8');
    } else {
      xmlStr = JSON.stringify(req.body);
    }

    console.log('[wxMessage] 收到消息推送:', xmlStr.substring(0, 500));

    // 2. 验证签名
    const { signature: msgSignature, timestamp, nonce } = req.query;
    const token = process.env.WX_MSG_TOKEN;
    if (token && msgSignature) {
      const tmpArr = [token, timestamp, nonce].sort();
      const tmpStr = crypto.createHash('sha1').update(tmpArr.join('')).digest('hex');
      if (tmpStr !== msgSignature) {
        console.error('[wxMessage] 消息签名验证失败');
        return res.send('<xml><ErrCode>-1</ErrCode><ErrMsg><![CDATA[signature mismatch]]></ErrMsg></xml>');
      }
    }

    // 3. 解析XML
    const parsed = parseXml(xmlStr);
    const eventType = parsed.Event || '';
    
    console.log('[wxMessage] 事件类型:', eventType, '解析数据:', JSON.stringify(parsed));

    // 4. 根据事件类型分发处理
    switch (eventType) {
      case 'xpay_goods_deliver_notify':
        await handleGoodsDeliverNotify(parsed);
        break;
      case 'xpay_coin_pay_notify':
        await handleCoinPayNotify(parsed);
        break;
      case 'xpay_refund_notify':
        await handleRefundNotify(parsed);
        break;
      default:
        console.log('[wxMessage] 未处理的事件类型:', eventType);
    }

    // 5. 返回成功响应（必须返回，否则微信会重试最多15次）
    res.set('Content-Type', 'text/xml');
    res.send('<xml><ErrCode>0</ErrCode><ErrMsg><![CDATA[success]]></ErrMsg></xml>');
  } catch (error) {
    console.error('[wxMessage] 处理消息推送失败:', error);
    res.set('Content-Type', 'text/xml');
    res.send('<xml><ErrCode>-1</ErrCode><ErrMsg><![CDATA[internal error]]></ErrMsg></xml>');
  }
};

/**
 * 处理虚拟支付道具发货通知 (xpay_goods_deliver_notify)
 * 
 * 用户支付成功后，微信推送此事件通知开发者发货
 * 关键字段: OutTradeNo(业务订单号), OpenId, GoodsInfo(ProductId, Quantity, ActualPrice, Attach)
 * WeChatPayInfo(TransactionId, MchOrderNo, PaidTime)
 */
async function handleGoodsDeliverNotify(parsed) {
  try {
    const outTradeNo = parsed.OutTradeNo;
    const openId = parsed.OpenId;

    // 提取道具信息
    // GoodsInfo 可能是嵌套XML，需要额外解析
    let goodsInfo = {};
    const goodsInfoMatch = parsed.GoodsInfo;
    if (goodsInfoMatch && typeof goodsInfoMatch === 'string') {
      goodsInfo = parseXml(goodsInfoMatch);
    }

    // 提取微信支付信息
    let wechatPayInfo = {};
    const payInfoMatch = parsed.WeChatPayInfo;
    if (payInfoMatch && typeof payInfoMatch === 'string') {
      wechatPayInfo = parseXml(payInfoMatch);
    }

    const transactionId = wechatPayInfo.TransactionId || '';
    const productId = goodsInfo.ProductId || '';
    const actualPrice = goodsInfo.ActualPrice ? parseInt(goodsInfo.ActualPrice) : 0;

    console.log(`[wxMessage] 道具发货通知: orderNo=${outTradeNo}, transactionId=${transactionId}, productId=${productId}, actualPrice=${actualPrice}`);

    if (!outTradeNo) {
      console.error('[wxMessage] 缺少 OutTradeNo，无法处理发货');
      return;
    }

    // 查找订单
    const order = await Order.getOrderByNo(outTradeNo);
    if (!order) {
      console.error(`[wxMessage] 订单不存在: ${outTradeNo}`);
      return;
    }

    // 幂等处理：订单已支付则跳过
    if (order.status !== 'pending') {
      console.log(`[wxMessage] 订单 ${outTradeNo} 状态为 ${order.status}，跳过处理`);
      return;
    }

    // 更新订单为已支付
    await Order.payOrder(order.id, 'virtual', {
      paymentTime: new Date(),
      paymentTransactionId: transactionId || `VP${Date.now()}`,
      paymentMethod: 'virtual_wechat'
    });

    // 激活会员
    await Order.activateMembership(order.id);

    console.log(`✅ [wxMessage] 虚拟支付订单 ${outTradeNo} 发货成功，会员已激活`);
  } catch (error) {
    console.error('[wxMessage] 处理道具发货通知失败:', error);
    throw error;
  }
}

/**
 * 处理代币支付通知 (xpay_coin_pay_notify)
 * 当前项目使用道具直购模式，此通知暂不处理
 */
async function handleCoinPayNotify(parsed) {
  console.log('[wxMessage] 代币支付通知（暂不处理）:', parsed.OutTradeNo);
}

/**
 * 处理退款通知 (xpay_refund_notify)
 */
async function handleRefundNotify(parsed) {
  const outTradeNo = parsed.MchOrderId;
  const retCode = parseInt(parsed.RetCode || '-1');
  
  console.log(`[wxMessage] 退款通知: orderNo=${outTradeNo}, retCode=${retCode}`);

  if (retCode === 0 && outTradeNo) {
    // 退款成功
    try {
      const order = await Order.getOrderByNo(outTradeNo);
      if (order && order.status !== 'refunded') {
        await Order.updateOrderStatus(order.id, 'refunded', {
          refundReason: '虚拟支付退款',
          refundTime: new Date()
        });
        console.log(`✅ [wxMessage] 订单 ${outTradeNo} 退款成功`);
      }
    } catch (err) {
      console.error('[wxMessage] 更新退款状态失败:', err);
    }
  }
}

module.exports = {
  verifyUrl,
  handleMessage
};
