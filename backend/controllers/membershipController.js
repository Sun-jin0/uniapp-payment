const Membership = require('../models/Membership');
const Order = require('../models/Order');
const User = require('../models/User');
const pool = require('../config/mysql');
const { successResponse, errorResponse } = require('../utils/response');
const wechatPay = require('../utils/wechatPay');
const virtualPay = require('../utils/wechatVirtualPay');
const axios = require('axios');

/**
 * 用户端会员接口
 */

// 获取会员卡类型列表
const getCardTypes = async (req, res) => {
  try {
    const cards = await Membership.getCardTypes();
    res.json(successResponse(cards));
  } catch (error) {
    console.error('getCardTypes error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 获取用户会员状态
const getMyMembership = async (req, res) => {
  try {
    const userId = req.userId;
    const membership = await Membership.getUserMembership(userId);
    res.json(successResponse(membership));
  } catch (error) {
    console.error('getMyMembership error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 检查做题权限
const checkAccess = async (req, res) => {
  try {
    const userId = req.userId;
    const result = await Membership.checkQuestionAccess(userId);
    res.json(successResponse(result));
  } catch (error) {
    console.error('checkAccess error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 记录做题次数
const recordView = async (req, res) => {
  try {
    const userId = req.userId;
    await Membership.recordQuestionView(userId);
    res.json(successResponse(null));
  } catch (error) {
    console.error('recordView error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 计算折扣价格
const calculateDiscount = async (req, res) => {
  try {
    const userId = req.userId;
    const { cardTypeId, code } = req.body;

    if (!cardTypeId) {
      return res.status(400).json(errorResponse('请选择会员卡'));
    }

    const cardType = await Membership.getCardTypeById(cardTypeId);
    if (!cardType) {
      return res.status(400).json(errorResponse('会员卡不存在'));
    }

    const result = await Membership.validateDiscountCode(code, cardType.price, cardTypeId, userId);
    res.json(successResponse(result));
  } catch (error) {
    console.error('calculateDiscount error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 计算综合价格（全局折扣+折扣码）
const calculatePrice = async (req, res) => {
  try {
    const userId = req.userId;
    const { cardTypeId, discountCode } = req.body;

    if (!cardTypeId) {
      return res.status(400).json(errorResponse('请选择会员卡'));
    }

    const cardType = await Membership.getCardTypeById(cardTypeId);
    if (!cardType) {
      return res.status(400).json(errorResponse('会员卡不存在'));
    }

    const result = await Membership.calculateFinalPrice(cardTypeId, cardType.price, discountCode || null, userId);
    res.json(successResponse(result));
  } catch (error) {
    console.error('calculatePrice error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 创建订单
const createOrder = async (req, res) => {
  try {
    const userId = req.userId;
    const { cardTypeId, discountCode, remark } = req.body;

    if (!cardTypeId) {
      return res.status(400).json(errorResponse('请选择会员卡类型'));
    }

    const cardType = await Membership.getCardTypeById(cardTypeId);
    if (!cardType) {
      return res.status(400).json(errorResponse('会员卡类型不存在'));
    }
    if (!cardType.enabled) {
      return res.status(400).json(errorResponse('该会员卡暂未开放'));
    }

    // 使用新的综合折扣计算
    const priceResult = await Membership.calculateFinalPrice(cardTypeId, cardType.price, discountCode || null, userId);

    const orderData = {
      userId,
      cardTypeId,
      cardName: cardType.display_name,
      durationDays: cardType.duration_days,
      originalPrice: priceResult.originalPrice,
      discountCode: priceResult.discountCode,
      discountId: priceResult.codeDiscountId || priceResult.globalDiscountId || null,
      discountAmount: priceResult.totalDiscount,
      finalPrice: priceResult.finalPrice,
      remark
    };

    const result = await Order.createOrder(orderData);

    res.json(successResponse({
      orderId: result.orderId,
      orderNo: result.orderNo,
      cardName: cardType.display_name,
      durationDays: cardType.duration_days,
      originalPrice: priceResult.originalPrice,
      globalDiscountAmount: priceResult.globalDiscountAmount,
      codeDiscountAmount: priceResult.codeDiscountAmount,
      discountAmount: priceResult.totalDiscount,
      finalPrice: priceResult.finalPrice
    }, '订单创建成功'));
  } catch (error) {
    console.error('createOrder error:', error);
    res.status(500).json(errorResponse('服务器错误: ' + error.message));
  }
};

// 创建微信支付订单并返回支付参数（JSAPI/小程序）
// 参考: https://pay.weixin.qq.com/doc/v3/merchant/4012062524
const createPayment = async (req, res) => {
  try {
    const userId = req.userId;
    const { orderNo } = req.params;

    const order = await Order.getOrderByNo(orderNo);
    if (!order) {
      return res.status(404).json(errorResponse('订单不存在'));
    }
    if (order.user_id !== userId) {
      return res.status(403).json(errorResponse('无权操作此订单'));
    }
    if (order.status !== 'pending') {
      return res.status(400).json(errorResponse('订单状态不正确'));
    }

    // 获取用户openid
    const user = await User.findById(userId);
    if (!user || !user.openid) {
      return res.status(400).json(errorResponse('未获取到用户微信openid，请重新登录'));
    }

    // 检查微信支付配置
    if (!wechatPay.isConfigured()) {
      return res.status(500).json(errorResponse('微信支付未配置'));
    }

    // 调用微信支付V3 JSAPI下单
    const totalFee = Math.round(order.final_price * 100); // 转为分
    const payResult = await wechatPay.createJsapiOrder({
      orderNo: order.order_no,
      totalFee,
      body: `开通${order.card_name}会员`,
      openId: user.openid,
      attach: order.order_no // 回调时带回订单号
    });

    res.json(successResponse({
      orderNo: order.order_no,
      prepayId: payResult.prepayId,
      payParams: payResult.payParams
    }, '支付参数生成成功'));
  } catch (error) {
    console.error('createPayment error:', error);
    res.status(500).json(errorResponse(error.message || '支付参数生成失败'));
  }
};

// 创建虚拟支付签名参数（wx.requestVirtualPayment 所需）
// 参考: https://developers.weixin.qq.com/miniprogram/dev/platform-capabilities/business-capabilities/virtual-payment.html
const virtualPaySign = async (req, res) => {
  try {
    const userId = req.userId;
    const { orderNo, code } = req.body;

    console.log(`[virtualPaySign] 收到请求: userId=${userId}, orderNo=${orderNo || '缺失'}, code=${code ? '已提供' : '缺失'}`);

    if (!orderNo || !code) {
      console.error(`[virtualPaySign] 参数缺失: orderNo=${orderNo || '空'}, code=${code || '空'}`);
      return res.status(400).json(errorResponse('缺少必要参数 orderNo 或 code'));
    }

    // 1. 验证订单
    const order = await Order.getOrderByNo(orderNo);
    if (!order) {
      return res.status(404).json(errorResponse('订单不存在'));
    }
    if (order.user_id !== userId) {
      return res.status(403).json(errorResponse('无权操作此订单'));
    }
    if (order.status !== 'pending') {
      return res.status(400).json(errorResponse('订单状态不正确'));
    }

    // 2. 获取最新 session_key（通过前端传来的 code 调用微信API）
    const wxRes = await axios.get('https://api.weixin.qq.com/sns/jscode2session', {
      params: {
        appid: process.env.WX_APP_ID,
        secret: process.env.WX_APP_SECRET,
        js_code: code,
        grant_type: 'authorization_code'
      }
    });

    const { session_key, errcode: wxErrcode, errmsg: wxErrmsg } = wxRes.data;
    if (wxErrcode || !session_key) {
      console.error('[virtualPaySign] 获取session_key失败:', wxErrcode, wxErrmsg);
      return res.status(400).json(errorResponse('获取session_key失败，请重新登录后重试'));
    }

    // 3. 更新用户 session_key
    await pool.query('UPDATE users SET session_key = ? WHERE id = ?', [session_key, userId]);

    // 4. 获取会员卡的 productId
    const cardType = await Membership.getCardTypeById(order.card_type_id);
    if (!cardType) {
      return res.status(400).json(errorResponse('会员卡类型不存在'));
    }

    // 5. 检查虚拟支付配置 —— 未配置时返回错误
    const virtualPayConfigured = await virtualPay.isConfigured();
    if (!virtualPayConfigured || !cardType.product_id) {
      console.log(`[virtualPaySign] 虚拟支付未配置或productId缺失 (offerId配置: ${virtualPayConfigured}, productId: ${cardType.product_id || '未配置'})`);
      return res.status(400).json(errorResponse('虚拟支付未配置，请在后台配置虚拟支付参数和会员卡productId'));
    }

    // 6. 生成虚拟支付参数
    const goodsPrice = Math.round(order.final_price * 100); // 元转分
    const payParams = await virtualPay.generateVirtualPayParams({
      orderNo: order.order_no,
      productId: cardType.product_id,
      goodsPrice,
      buyQuantity: 1,
      attach: order.order_no
    }, session_key);

    // 7. 标记订单为虚拟支付类型
    try {
      await pool.query('ALTER TABLE membership_orders ADD COLUMN payment_type VARCHAR(20) DEFAULT "jsapi" COMMENT "支付类型: jsapi/virtual" AFTER payment_method');
    } catch (e) {
      // 字段已存在则忽略
    }
    await pool.query('UPDATE membership_orders SET payment_type = ? WHERE id = ?', ['virtual', order.id]);

    console.log(`[virtualPaySign] 签名生成成功: orderNo=${orderNo}, productId=${cardType.product_id}, goodsPrice=${goodsPrice}分`);

    res.json(successResponse(payParams, '虚拟支付参数生成成功'));
  } catch (error) {
    console.error('[virtualPaySign] error:', error);
    res.status(500).json(errorResponse(error.message || '虚拟支付签名生成失败'));
  }
};

// 支付通知回调（微信支付异步通知）
// 参考: https://pay.weixin.qq.com/doc/v3/merchant/4012365342
const paymentNotify = async (req, res) => {
  try {
    // 验证签名
    const isValid = wechatPay.verifySignature(req.headers, req.body);
    if (!isValid) {
      console.error('微信支付回调签名验证失败');
      return res.status(401).json({ code: 'FAIL', message: '签名验证失败' });
    }

    // 解密回调数据
    const notifyData = wechatPay.decryptNotify(req.headers, req.body);
    console.log('微信支付回调数据:', notifyData);

    if (notifyData.trade_state === 'SUCCESS') {
      const orderNo = notifyData.out_trade_no || notifyData.attach;
      const transactionId = notifyData.transaction_id;

      const order = await Order.getOrderByNo(orderNo);
      if (order && order.status === 'pending') {
        // 更新订单为已支付
        await Order.payOrder(order.id, 'wechat', {
          paymentTime: new Date(),
          paymentTransactionId: transactionId,
          paymentMethod: 'wechat'
        });

        // 激活会员
        await Order.activateMembership(order.id);
        console.log(`✅ 订单 ${orderNo} 支付成功，会员已激活`);
      }
    }

    // 返回成功响应
    res.status(200).json({ code: 'SUCCESS', message: '成功' });
  } catch (error) {
    console.error('paymentNotify error:', error);
    res.status(500).json({ code: 'FAIL', message: '处理失败' });
  }
};

// 取消订单
const cancelOrder = async (req, res) => {
  try {
    const userId = req.userId;
    const { orderNo } = req.params;

    const order = await Order.getOrderByNo(orderNo);
    if (!order) {
      return res.status(404).json(errorResponse('订单不存在'));
    }
    if (order.user_id !== userId) {
      return res.status(403).json(errorResponse('无权操作此订单'));
    }

    // 如果已调用微信支付下单，先关闭微信订单
    if (order.status === 'pending') {
      try {
        await wechatPay.closeOrder(orderNo);
      } catch (err) {
        console.error('关闭微信订单失败:', err.message);
        // 不影响取消逻辑
      }
    }

    await Order.cancelOrder(order.id);
    res.json(successResponse(null, '订单已取消'));
  } catch (error) {
    console.error('cancelOrder error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 申请退款（用户端）— 提交退款申请，需管理员审核
const refundOrder = async (req, res) => {
  try {
    const userId = req.userId;
    const { orderNo } = req.params;
    const { reason } = req.body;

    const order = await Order.getOrderByNo(orderNo);
    if (!order) {
      return res.status(404).json(errorResponse('订单不存在'));
    }
    if (order.user_id !== userId) {
      return res.status(403).json(errorResponse('无权操作此订单'));
    }

    await Order.refundOrder(order.id, reason || '用户申请退款');
    res.json(successResponse(null, '退款申请已提交，请等待管理员审核'));
  } catch (error) {
    console.error('refundOrder error:', error);
    res.status(400).json(errorResponse(error.message || '退款申请失败'));
  }
};

// 获取用户订单列表
const getMyOrders = async (req, res) => {
  try {
    const userId = req.userId;
    const { status, page = 1, pageSize = 20 } = req.query;
    const result = await Order.getUserOrders(userId, status, parseInt(page), parseInt(pageSize));
    res.json(successResponse(result));
  } catch (error) {
    console.error('getMyOrders error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 删除订单
const deleteOrder = async (req, res) => {
  try {
    const userId = req.userId;
    const { orderNo } = req.params;

    const order = await Order.getOrderByNo(orderNo);
    if (!order) {
      return res.status(404).json(errorResponse('订单不存在'));
    }
    if (order.user_id !== userId) {
      return res.status(403).json(errorResponse('无权操作此订单'));
    }

    await Order.deleteOrder(order.id);
    res.json(successResponse(null, '订单已删除'));
  } catch (error) {
    console.error('deleteOrder error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 使用激活码
const activateByCode = async (req, res) => {
  try {
    const userId = req.userId;
    const { code } = req.body;

    if (!code) {
      return res.json(errorResponse('请输入激活码'));
    }

    const result = await Membership.activateByCode(userId, code);
    res.json(successResponse(result, '激活成功'));
  } catch (error) {
    console.error('activateByCode error:', error);
    // 业务错误返回200+错误消息，而不是400状态码
    res.json(errorResponse(error.message || '激活失败'));
  }
};

// 用户端获取当前有效全局折扣
const getActiveGlobalDiscounts = async (req, res) => {
  try {
    const { cardTypeId } = req.query;
    const discounts = await Membership.getActiveGlobalDiscounts(cardTypeId || null);
    res.json(successResponse(discounts));
  } catch (error) {
    console.error('getActiveGlobalDiscounts error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// ===================== 管理员接口 =====================

// 获取会员卡类型列表（管理员）
const adminGetCardTypes = async (req, res) => {
  try {
    const cards = await Membership.getAdminCardTypes();
    res.json(successResponse(cards));
  } catch (error) {
    console.error('adminGetCardTypes error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 创建会员卡类型
const adminCreateCardType = async (req, res) => {
  try {
    const cardData = req.body;
    if (!cardData.card_key || !cardData.display_name) {
      return res.status(400).json(errorResponse('缺少必要参数（card_key、display_name）'));
    }
    cardData.price = Number(cardData.price) || 0;
    cardData.original_price = Number(cardData.original_price) || 0;
    const result = await Membership.createCardType(cardData);
    res.json(successResponse({ id: result }, '会员卡类型创建成功'));
  } catch (error) {
    console.error('adminCreateCardType error:', error);
    res.status(400).json(errorResponse(error.message || '创建失败'));
  }
};

// 更新会员卡类型
const adminUpdateCardType = async (req, res) => {
  try {
    const { id } = req.params;
    const cardData = req.body;
    // 清理NaN值
    if (cardData.price !== undefined && (Number.isNaN(Number(cardData.price)) || cardData.price === null)) {
      return res.status(400).json(errorResponse('价格无效'));
    }
    if (cardData.original_price !== undefined && (Number.isNaN(Number(cardData.original_price)) || cardData.original_price === null)) {
      return res.status(400).json(errorResponse('原价无效'));
    }
    if (cardData.duration_days !== undefined && cardData.duration_days !== null && Number.isNaN(Number(cardData.duration_days))) {
      return res.status(400).json(errorResponse('有效期天数无效'));
    }
    const result = await Membership.updateCardType(id, cardData);
    res.json(successResponse(result, '会员卡类型更新成功'));
  } catch (error) {
    console.error('adminUpdateCardType error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 删除会员卡类型
const adminDeleteCardType = async (req, res) => {
  try {
    const { id } = req.params;
    await Membership.deleteCardType(id);
    res.json(successResponse(null, '会员卡类型删除成功'));
  } catch (error) {
    console.error('adminDeleteCardType error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 获取折扣码列表
const adminGetDiscounts = async (req, res) => {
  try {
    const { page = 1, pageSize = 20, cardTypeId } = req.query;
    const result = await Membership.getDiscountCodes({ cardTypeId }, parseInt(page), parseInt(pageSize));
    res.json(successResponse(result));
  } catch (error) {
    console.error('adminGetDiscounts error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 创建折扣码
const adminCreateDiscount = async (req, res) => {
  try {
    const discountData = req.body;
    if (!discountData.code || !discountData.name || !discountData.discount_type) {
      return res.status(400).json(errorResponse('缺少必要参数（code、name、discount_type）'));
    }
    if (discountData.discount_value === undefined || discountData.discount_value === null || Number.isNaN(Number(discountData.discount_value))) {
      return res.status(400).json(errorResponse('折扣值无效'));
    }
    discountData.discount_value = Number(discountData.discount_value);
    discountData.min_amount = Number(discountData.min_amount) || 0;
    const result = await Membership.createDiscountCode(discountData);
    res.json(successResponse({ id: result }, '折扣码创建成功'));
  } catch (error) {
    console.error('adminCreateDiscount error:', error);
    res.status(400).json(errorResponse(error.message || '创建折扣码失败'));
  }
};

// 更新折扣码
const adminUpdateDiscount = async (req, res) => {
  try {
    const { id } = req.params;
    const discountData = req.body;
    const result = await Membership.updateDiscountCode(id, discountData);
    res.json(successResponse(result, '折扣码更新成功'));
  } catch (error) {
    console.error('adminUpdateDiscount error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 删除折扣码
const adminDeleteDiscount = async (req, res) => {
  try {
    const { id } = req.params;
    await Membership.deleteDiscountCode(id);
    res.json(successResponse(null, '折扣码删除成功'));
  } catch (error) {
    console.error('adminDeleteDiscount error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 获取折扣码使用记录
const adminGetDiscountUsage = async (req, res) => {
  try {
    const { discountId, page = 1, pageSize = 20 } = req.query;
    const result = await Membership.getDiscountUsage(parseInt(discountId), parseInt(page), parseInt(pageSize));
    res.json(successResponse(result));
  } catch (error) {
    console.error('adminGetDiscountUsage error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 获取全局设置
const adminGetSettings = async (req, res) => {
  try {
    const settings = await Membership.getSettings();
    // 将数组格式 [{setting_key, setting_value}] 转为对象格式 {key: value}
    const settingsObj = {};
    if (Array.isArray(settings)) {
      settings.forEach(item => {
        settingsObj[item.setting_key] = item.setting_value;
      });
    }
    res.json(successResponse(settingsObj));
  } catch (error) {
    console.error('adminGetSettings error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 更新全局设置
const adminUpdateSetting = async (req, res) => {
  try {
    // key 从 URL 参数获取，value 从 body 获取
    const { key } = req.params;
    const { value } = req.body;
    if (!key) {
      return res.status(400).json(errorResponse('缺少设置项key'));
    }
    await Membership.updateSetting(key, value);
    res.json(successResponse(null, '设置更新成功'));
  } catch (error) {
    console.error('adminUpdateSetting error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 获取统计数据
const adminGetStats = async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const stats = await Order.getOrderStats(startDate, endDate);
    const membershipStats = await Membership.getMembershipStats();

    res.json(successResponse({
      ...stats,
      ...membershipStats
    }));
  } catch (error) {
    console.error('adminGetStats error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 获取所有订单（管理员）
const adminGetOrders = async (req, res) => {
  try {
    const { status, userId, orderNo, startDate, endDate, page = 1, pageSize = 20 } = req.query;
    const filters = { status, userId, orderNo, startDate, endDate };
    const result = await Order.getAllOrders(filters, parseInt(page), parseInt(pageSize));
    res.json(successResponse(result));
  } catch (error) {
    console.error('adminGetOrders error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 获取订单详情（管理员）
const adminGetOrderDetail = async (req, res) => {
  try {
    const { orderId } = req.params;
    const order = await Order.getOrderById(orderId);
    if (!order) {
      return res.status(404).json(errorResponse('订单不存在'));
    }
    res.json(successResponse(order));
  } catch (error) {
    console.error('adminGetOrderDetail error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 管理员更新订单状态
const adminUpdateOrderStatus = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { status, adminRemark } = req.body;

    const order = await Order.getOrderById(orderId);
    if (!order) {
      return res.status(404).json(errorResponse('订单不存在'));
    }

    await Order.updateOrderStatus(order.id, status, { adminRemark });
    res.json(successResponse(null, '订单状态更新成功'));
  } catch (error) {
    console.error('adminUpdateOrderStatus error:', error);
    res.status(400).json(errorResponse(error.message || '更新失败'));
  }
};

// 管理员审核通过退款 — 真正退款并收回会员权益
const adminRefundOrder = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { reason } = req.body;

    const order = await Order.getOrderById(orderId);
    if (!order) {
      return res.status(404).json(errorResponse('订单不存在'));
    }

    await Order.approveRefund(order.id);

    // 如果有退款原因，记录到订单
    if (reason) {
      try {
        await pool.query('UPDATE membership_orders SET admin_remark = ? WHERE id = ?', [reason, order.id]);
      } catch (e) {
        console.warn('记录退款原因失败:', e.message);
      }
    }

    res.json(successResponse(null, '退款审核通过，会员权益已收回'));
  } catch (error) {
    console.error('adminRefundOrder error:', error);
    res.status(400).json(errorResponse(error.message || '退款审核失败'));
  }
};

// 管理员驳回退款 — 恢复订单原状态，会员权益不变
const adminRejectRefund = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { reason } = req.body;

    const order = await Order.getOrderById(orderId);
    if (!order) {
      return res.status(404).json(errorResponse('订单不存在'));
    }

    await Order.rejectRefund(order.id, reason || '管理员驳回');
    res.json(successResponse(null, '退款申请已驳回'));
  } catch (error) {
    console.error('adminRejectRefund error:', error);
    res.status(400).json(errorResponse(error.message || '驳回失败'));
  }
};

// 管理员手动激活订单
const adminActivateOrder = async (req, res) => {
  try {
    const { orderId } = req.params;

    const order = await Order.getOrderById(orderId);
    if (!order) {
      return res.status(404).json(errorResponse('订单不存在'));
    }

    const result = await Order.activateMembership(order.id);
    res.json(successResponse(result, '订单已激活'));
  } catch (error) {
    console.error('adminActivateOrder error:', error);
    res.status(400).json(errorResponse(error.message || '激活失败'));
  }
};

// 管理员删除订单
const adminDeleteOrder = async (req, res) => {
  try {
    const { orderId } = req.params;

    const order = await Order.getOrderById(orderId);
    if (!order) {
      return res.status(404).json(errorResponse('订单不存在'));
    }

    await Order.deleteOrder(order.id);
    res.json(successResponse(null, '订单已删除'));
  } catch (error) {
    console.error('adminDeleteOrder error:', error);
    res.status(400).json(errorResponse(error.message || '删除失败'));
  }
};

// 获取会员列表
const adminGetMemberships = async (req, res) => {
  try {
    const { page = 1, pageSize = 20 } = req.query;
    const result = await Membership.getAllMemberships(parseInt(page), parseInt(pageSize));
    res.json(successResponse(result));
  } catch (error) {
    console.error('adminGetMemberships error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 调整会员到期时间
const adminAdjustMembership = async (req, res) => {
  try {
    const { userId } = req.params;
    const { action, days, endDate, expireDate, reason } = req.body;

    // 兼容前端两种字段名: endDate 或 expireDate
    const finalEndDate = endDate || expireDate;

    if (action === 'extend') {
      if (!days || days <= 0) {
        return res.status(400).json(errorResponse('请输入有效的延长天数'));
      }
      const result = await Membership.adjustMembership(userId, 'extend', days);
      res.json(successResponse(result, `已延长${days}天`));
    } else if (action === 'cancel') {
      const result = await Membership.adjustMembership(userId, 'cancel');
      res.json(successResponse(result, '已取消会员'));
    } else if (action === 'activate') {
      // 重新激活会员
      const activateDays = days || 30;
      if (activateDays <= 0) {
        return res.status(400).json(errorResponse('请输入有效的激活天数'));
      }
      const result = await Membership.adjustMembership(userId, 'activate', activateDays);
      res.json(successResponse(result, `已激活${activateDays}天`));
    } else {
      // 默认 setExpire
      if (!finalEndDate) {
        return res.status(400).json(errorResponse('请输入到期时间'));
      }
      const result = await Membership.adjustMembershipEnd(userId, finalEndDate, reason);
      res.json(successResponse(result, '会员到期时间已调整'));
    }
  } catch (error) {
    console.error('adminAdjustMembership error:', error);
    res.status(400).json(errorResponse(error.message || '调整失败'));
  }
};

// 获取全局折扣列表
const adminGetGlobalDiscounts = async (req, res) => {
  try {
    const { page = 1, pageSize = 20 } = req.query;
    const result = await Membership.getGlobalDiscounts({}, parseInt(page), parseInt(pageSize));
    res.json(successResponse(result));
  } catch (error) {
    console.error('adminGetGlobalDiscounts error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 创建全局折扣
const adminCreateGlobalDiscount = async (req, res) => {
  try {
    const discountData = req.body;
    if (!discountData.name || !discountData.discount_type) {
      return res.status(400).json(errorResponse('缺少必要参数（name、discount_type）'));
    }
    if (discountData.discount_value === undefined || discountData.discount_value === null || Number.isNaN(Number(discountData.discount_value))) {
      return res.status(400).json(errorResponse('折扣值无效'));
    }
    discountData.discount_value = Number(discountData.discount_value);
    discountData.min_amount = Number(discountData.min_amount) || 0;
    const result = await Membership.createGlobalDiscount(discountData);
    res.json(successResponse(result, '全局折扣创建成功'));
  } catch (error) {
    console.error('adminCreateGlobalDiscount error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 更新全局折扣
const adminUpdateGlobalDiscount = async (req, res) => {
  try {
    const { id } = req.params;
    const discountData = req.body;
    const result = await Membership.updateGlobalDiscount(id, discountData);
    res.json(successResponse(result, '全局折扣更新成功'));
  } catch (error) {
    console.error('adminUpdateGlobalDiscount error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 删除全局折扣
const adminDeleteGlobalDiscount = async (req, res) => {
  try {
    const { id } = req.params;
    await Membership.deleteGlobalDiscount(id);
    res.json(successResponse(null, '全局折扣删除成功'));
  } catch (error) {
    console.error('adminDeleteGlobalDiscount error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 获取激活码列表
const adminGetActivationCodes = async (req, res) => {
  try {
    const { page = 1, pageSize = 20, status } = req.query;
    const result = await Membership.getActivationCodes({ status }, parseInt(page), parseInt(pageSize));
    res.json(successResponse(result));
  } catch (error) {
    console.error('adminGetActivationCodes error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 创建激活码
const adminCreateActivationCode = async (req, res) => {
  try {
    const codeData = req.body;
    const count = codeData.count || 1;

    if (count > 1) {
      // 批量创建
      const result = await Membership.batchCreateActivationCodes({
        count,
        cardTypeId: codeData.cardTypeId,
        durationDays: codeData.durationDays,
        maxUses: codeData.maxUses || 1,
        remark: codeData.remark || '',
        createdBy: req.userId || null
      });
      res.json(successResponse(result, `${count}个激活码创建成功`));
    } else {
      // 单个创建
      const result = await Membership.createActivationCode({
        code: codeData.code || undefined,
        cardTypeId: codeData.cardTypeId,
        durationDays: codeData.durationDays,
        maxUses: codeData.maxUses || 1,
        remark: codeData.remark || '',
        createdBy: req.userId || null
      });
      res.json(successResponse(result, '激活码创建成功'));
    }
  } catch (error) {
    console.error('adminCreateActivationCode error:', error);
    res.status(400).json(errorResponse(error.message || '创建激活码失败'));
  }
};

// 更新激活码
const adminUpdateActivationCode = async (req, res) => {
  try {
    const { id } = req.params;
    const codeData = req.body;
    const result = await Membership.updateActivationCode(id, codeData);
    res.json(successResponse(result, '激活码更新成功'));
  } catch (error) {
    console.error('adminUpdateActivationCode error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 更新激活码状态
const adminUpdateActivationCodeStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    await Membership.updateActivationCodeStatus(id, status);
    res.json(successResponse(null, '激活码状态更新成功'));
  } catch (error) {
    console.error('adminUpdateActivationCodeStatus error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

// 删除激活码
const adminDeleteActivationCode = async (req, res) => {
  try {
    const { id } = req.params;
    await Membership.deleteActivationCode(id);
    res.json(successResponse(null, '激活码删除成功'));
  } catch (error) {
    console.error('adminDeleteActivationCode error:', error);
    res.status(500).json(errorResponse('服务器错误'));
  }
};

module.exports = {
  // 用户端
  getCardTypes,
  getMyMembership,
  checkAccess,
  recordView,
  calculateDiscount,
  calculatePrice,
  getMyOrders,
  createOrder,
  createPayment,
  virtualPaySign,
  paymentNotify,
  cancelOrder,
  refundOrder,
  deleteOrder,
  activateByCode,
  getActiveGlobalDiscounts,

  // 管理员
  adminGetCardTypes,
  adminCreateCardType,
  adminUpdateCardType,
  adminDeleteCardType,
  adminSyncVirtualPayGoods,
  adminGetDiscounts,
  adminCreateDiscount,
  adminUpdateDiscount,
  adminDeleteDiscount,
  adminGetDiscountUsage,
  adminGetSettings,
  adminUpdateSetting,
  adminGetStats,
  adminGetOrders,
  adminGetOrderDetail,
  adminUpdateOrderStatus,
  adminRefundOrder,
  adminRejectRefund,
  adminActivateOrder,
  adminDeleteOrder,
  adminGetMemberships,
  adminAdjustMembership,
// 同步会员卡到微信虚拟支付平台（批量上传道具）
const adminSyncVirtualPayGoods = async (req, res) => {
  try {
    const configured = await virtualPay.isConfigured();
    if (!configured) {
      return res.status(400).json(errorResponse('虚拟支付未配置，请先在系统配置中填写 Offer ID 和 App Key'));
    }

    const cards = await Membership.getAdminCardTypes();
    const cardsWithProductId = cards.filter(c => c.product_id && c.enabled === 1);

    if (cardsWithProductId.length === 0) {
      return res.status(400).json(errorResponse('没有已启用且配置了虚拟支付道具ID的会员卡'));
    }

    const results = [];
    const errors = [];

    for (const card of cardsWithProductId) {
      try {
        const priceInFen = Math.round(Number(card.price) * 100);
        await virtualPay.uploadGoodsItem({
          id: card.product_id,
          name: card.display_name,
          price: priceInFen,
          remark: `${card.display_name} - ${card.duration_days ? card.duration_days + '天' : '永久'}会员`,
          itemUrl: ''
        });
        results.push({ id: card.id, product_id: card.product_id, name: card.display_name, status: 'success' });
      } catch (err) {
        errors.push({ id: card.id, product_id: card.product_id, name: card.display_name, error: err.message });
      }
    }

    res.json(successResponse({
      total: cardsWithProductId.length,
      success: results.length,
      failed: errors.length,
      results,
      errors
    }, `同步完成: ${results.length}成功, ${errors.length}失败`));
  } catch (error) {
    console.error('adminSyncVirtualPayGoods error:', error);
    res.status(500).json(errorResponse('同步道具失败: ' + error.message));
  }
};

  adminGetGlobalDiscounts,
  adminCreateGlobalDiscount,
  adminUpdateGlobalDiscount,
  adminDeleteGlobalDiscount,
  adminGetActivationCodes,
  adminCreateActivationCode,
  adminUpdateActivationCode,
  adminUpdateActivationCodeStatus,
  adminDeleteActivationCode
};