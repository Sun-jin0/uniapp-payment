const express = require('express');
const router = express.Router();
const wxMessageController = require('../controllers/wxMessageController');

// GET: 微信消息推送URL验证（微信配置推送URL时调用）
// 微信验证时发送GET请求，包含signature、timestamp、nonce、echostr参数
// 验证逻辑: SHA1(sort([token, timestamp, nonce])) == signature
// 验证成功返回echostr原值（必须是纯文本，不能是JSON）
router.get('/', wxMessageController.verifyUrl);

// POST: 接收微信消息推送事件（包括虚拟支付发货通知等）
// 微信推送XML格式数据，需要raw body parser来正确接收
// 注意: 必须在express.json()之前处理，否则req.body可能为空
router.post('/', express.text({ type: 'text/xml' }), express.raw({ type: 'text/xml', limit: '1mb' }), wxMessageController.handleMessage);

module.exports = router;
