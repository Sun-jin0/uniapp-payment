const express = require('express');
const router = express.Router();
const wxMessageController = require('../controllers/wxMessageController');

// GET: 微信消息推送URL验证（微信配置推送URL时调用）
router.get('/', wxMessageController.verifyUrl);

// POST: 接收微信消息推送事件（包括虚拟支付发货通知等）
router.post('/', wxMessageController.handleMessage);

module.exports = router;
