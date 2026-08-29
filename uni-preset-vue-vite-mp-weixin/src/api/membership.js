import { request } from './request.js'
import { isPersonal } from '@/config/appConfig.js'

/**
 * 个人版对会员 API 的 mock 响应
 */
function personalMock(fn) {
  return (...args) => {
    if (isPersonal.value) {
      // 个人版：返回"无限制"的 mock 数据，不请求后端
      return Promise.resolve({
        code: 0,
        data: { status: 'active', isMember: true, hasMembership: true, subscriptions: [] },
        message: '个人版无限制'
      })
    }
    return fn(...args)
  }
}

export default {
  // ========== 用户端接口 ==========

  // 获取会员卡类型列表
  getCardTypes: personalMock(() => {
    return request({
      url: '/membership/card-types',
      method: 'GET'
    })
  }),

  // 获取用户会员状态
  getMyMembership: personalMock(() => {
    return request({
      url: '/membership/my-membership',
      method: 'GET'
    })
  }),

  // 检查做题权限
  checkAccess: personalMock(() => {
    return request({
      url: '/membership/check-access',
      method: 'GET'
    })
  }),

  // 记录做题次数
  recordView: personalMock(() => {
    return request({
      url: '/membership/record-view',
      method: 'POST'
    })
  }),

  // 计算折扣价格（仅折扣码）
  calculateDiscount: personalMock((data) => {
    return request({
      url: '/membership/calculate-discount',
      method: 'POST',
      data
    })
  }),

  // 计算综合价格（全局折扣+折扣码）
  calculatePrice: personalMock((data) => {
    return request({
      url: '/membership/calculate-price',
      method: 'POST',
      data
    })
  }),

  // 获取用户订单列表
  getMyOrders: personalMock((params) => {
    return request({
      url: '/membership/my-orders',
      method: 'GET',
      data: params
    })
  }),

  // 创建订单
  createOrder: personalMock((data) => {
    return request({
      url: '/membership/create-order',
      method: 'POST',
      data
    })
  }),

  // 创建微信支付订单并获取支付参数（JSAPI/小程序）
  // 参考: https://pay.weixin.qq.com/doc/v3/merchant/4012062524
  createPayment: personalMock((orderNo) => {
    return request({
      url: `/membership/payment/${orderNo}`,
      method: 'POST'
    })
  }),

  // 获取虚拟支付签名参数（wx.requestVirtualPayment 所需）
  // 参考: https://developers.weixin.qq.com/miniprogram/dev/platform-capabilities/business-capabilities/virtual-payment.html
  getVirtualPaySign: personalMock((data) => {
    return request({
      url: '/membership/virtual-pay/sign',
      method: 'POST',
      data  // { orderNo, code }
    })
  }),

  // 确认虚拟支付结果（wx.requestVirtualPayment 成功后调用）
  confirmVirtualPay: personalMock((orderNo) => {
    return request({
      url: '/membership/virtual-pay/confirm',
      method: 'POST',
      data: { orderNo }
    })
  }),

  // 取消订单（统一使用数据库 ID）
  cancelOrder: personalMock((orderId) => {
    return request({
      url: `/membership/cancel-order/${orderId}`,
      method: 'POST'
    })
  }),

  // 申请退款（统一使用数据库 ID）
  refundOrder: personalMock((orderId, refundReason) => {
    return request({
      url: `/membership/refund-order/${orderId}`,
      method: 'POST',
      data: { reason: refundReason }
    })
  }),

  // 删除订单（统一使用数据库 ID）
  deleteOrder: personalMock((orderId) => {
    return request({
      url: `/membership/orders/${orderId}`,
      method: 'DELETE'
    })
  }),

  // 使用激活码
  activateByCode: personalMock((code) => {
    return request({
      url: '/membership/activate-code',
      method: 'POST',
      data: { code }
    })
  })
}