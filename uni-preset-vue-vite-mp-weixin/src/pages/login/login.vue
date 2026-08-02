<template>
  <view class="page" :class="{ dark: isDarkMode }">
    <!-- 隐私协议弹窗 -->
    <view class="modal-mask" v-if="showPrivacyModal" @click="handleDisagree">
      <view class="modal-card" @click.stop>
        <view class="modal-title">隐私保护指引</view>
        <view class="modal-body">
          <text class="modal-text">在使用本小程序前，请仔细阅读并同意{{ privacyContractName }}。</text>
          <view class="modal-items">
            <view class="modal-item">
              <text class="item-dot">•</text>
              <text class="item-text">我们可能收集您的微信昵称、头像，用于身份识别</text>
            </view>
            <view class="modal-item">
              <text class="item-dot">•</text>
              <text class="item-text">我们可能收集您的学习记录，用于进度跟踪服务</text>
            </view>
          </view>
          <text class="modal-link" @click="openPrivacyContract">查看完整隐私协议</text>
        </view>
        <view class="modal-actions">
          <view class="modal-btn ghost" @click="handleDisagree">不同意</view>
          <button
            class="modal-btn primary"
            open-type="agreePrivacyAuthorization"
            @agreeprivacyauthorization="handleAgreePrivacy"
          >同意</button>
        </view>
      </view>
    </view>

    <!-- 完善资料弹窗（新用户登录后弹出） -->
    <view class="modal-mask" v-if="showProfileModal" @click="skipProfile">
      <view class="modal-card profile-card" @click.stop>
        <view class="modal-title">完善个人信息</view>
        <view class="modal-subtitle">设置头像和昵称，让大家认识你</view>

        <!-- 头像选择 -->
        <button class="avatar-pick" open-type="chooseAvatar" @chooseavatar="onChooseAvatar">
          <image v-if="wechatAvatar" class="avatar-img" :src="wechatAvatar" mode="aspectFill" />
          <view v-else class="avatar-empty">
            <text class="avatar-plus">+</text>
            <text class="avatar-empty-text">选头像</text>
          </view>
        </button>

        <!-- 昵称输入 -->
        <view class="nick-field">
          <input
            class="nick-input"
            type="nickname"
            v-model="wechatNickname"
            placeholder="请输入昵称"
            placeholder-class="nick-ph"
            @blur="onNicknameBlur"
          />
        </view>

        <view class="modal-btns">
          <view class="modal-btn ghost" @click="skipProfile">跳过</view>
          <view
            class="modal-btn primary"
            :class="{ disabled: savingProfile }"
            @click="saveProfile"
          >{{ savingProfile ? '保存中...' : '保存' }}</view>
        </view>
      </view>
    </view>

    <!-- 登录页面主体 -->
    <view class="body">
      <!-- 品牌 -->
      <view class="brand">
        <view class="brand-icon">
          <text class="brand-text">刷</text>
        </view>
        <text class="brand-name">考研刷题</text>
        <text class="brand-slogan">智能刷题 · 高效备考</text>
      </view>

      <!-- 微信登录 -->
      <view class="form" v-if="loginMode === 'wechat'">
        <button
          class="btn-wechat"
          :class="{ dimmed: !agreeAllPrivacy, logging: loggingIn }"
          @click="handleWechatLogin"
        >
          <text class="btn-wechat-icon">微</text>
          <text class="btn-wechat-text">{{ loggingIn ? '登录中...' : '微信一键登录' }}</text>
        </button>

        <view class="agree-row" @click="toggleAllPrivacy">
          <checkbox :checked="agreeAllPrivacy" color="#07c160" />
          <text class="agree-text">
            已阅读并同意
            <text class="agree-link" @click.stop="openAppPrivacy">《用户服务协议》</text>
            和
            <text class="agree-link" @click.stop="openMiniProgramPrivacy">《隐私保护指引》</text>
          </text>
        </view>
      </view>

      <!-- 账号密码登录 -->
      <view class="form" v-if="loginMode === 'account'">
        <view class="input-group">
          <view class="input-line">
            <text class="input-label">账号</text>
            <input
              class="input-el"
              v-model="accountUsername"
              placeholder="请输入用户名或学号"
              placeholder-class="input-ph"
            />
          </view>
          <view class="input-divider"></view>
          <view class="input-line">
            <text class="input-label">密码</text>
            <input
              class="input-el"
              v-model="accountPassword"
              password
              placeholder="请输入密码"
              placeholder-class="input-ph"
            />
          </view>
        </view>

        <button
          class="btn-account"
          :class="{ dimmed: !canAccountLogin, logging: loggingIn }"
          @click="handleAccountLogin"
        >{{ loggingIn ? '登录中...' : '登录' }}</button>

        <view class="account-links">
          <text class="link" @click="goToRegister">注册账号</text>
          <text class="link" @click="goToForgot">忘记密码</text>
        </view>
      </view>

      <!-- 切换登录方式 -->
      <view class="switch-row">
        <text class="switch-link" v-if="loginMode === 'wechat'" @click="loginMode = 'account'">账号密码登录</text>
        <text class="switch-link" v-else @click="loginMode = 'wechat'">微信一键登录</text>
      </view>

      <view class="footnote">未注册用户将自动创建账号</view>
    </view>
  </view>
</template>

<script setup>
import { ref, onMounted, computed } from 'vue';
import userApi from '@/api/user.js';
import { BASE_URL } from '@/api/request.js';
import { getHmacKey } from '@/utils/keyObfuscation.js';
import CryptoJS from 'crypto-js';

const isDarkMode = ref(false);
const agreeAllPrivacy = ref(false);
const showPrivacyModal = ref(false);
const privacyContractName = ref('《小程序隐私保护指引》');
const loggingIn = ref(false);

// 完善资料弹窗
const showProfileModal = ref(false);
const savingProfile = ref(false);

// 微信头像和昵称
const wechatAvatar = ref('');
const wechatNickname = ref('');

// 登录模式
const loginMode = ref('wechat');

// 账号登录数据
const accountUsername = ref('');
const accountPassword = ref('');

const canAccountLogin = computed(() => {
  return accountUsername.value.trim().length > 0 && accountPassword.value.length > 0;
});

/* ==================== 隐私协议 ==================== */

const toggleAllPrivacy = () => {
  agreeAllPrivacy.value = !agreeAllPrivacy.value;
};

const openPrivacyContract = () => {
  // #ifdef MP-WEIXIN
  wx.openPrivacyContract({
    success: () => console.log('打开隐私协议成功'),
    fail: (err) => console.error('打开隐私协议失败', err)
  });
  // #endif
};

const openMiniProgramPrivacy = () => {
  uni.navigateTo({ url: '/pages/privacy/mini-program-privacy' });
};

const openAppPrivacy = () => {
  uni.navigateTo({ url: '/pages/privacy/app-privacy' });
};

const checkPrivacySetting = () => {
  // #ifdef MP-WEIXIN
  if (wx.getPrivacySetting) {
    wx.getPrivacySetting({
      success: (res) => {
        if (res.needAuthorization) {
          showPrivacyModal.value = true;
        }
        privacyContractName.value = res.privacyContractName || '《小程序隐私保护指引》';
      },
      fail: (err) => console.error('获取隐私协议状态失败', err)
    });
  }
  // #endif
};

const handleDisagree = () => {
  uni.showModal({
    title: '提示',
    content: '您需要同意隐私保护指引才能继续使用本小程序。',
    showCancel: false,
    confirmText: '知道了'
  });
};

const handleAgreePrivacy = () => {
  showPrivacyModal.value = false;
  agreeAllPrivacy.value = true;
};

/* ==================== 微信一键登录 ==================== */

const handleWechatLogin = async () => {
  // #ifndef MP-WEIXIN
  uni.showToast({ title: '请在微信小程序中使用此功能', icon: 'none' });
  return;
  // #endif

  if (!agreeAllPrivacy.value) {
    uni.showToast({ title: '请先同意隐私协议', icon: 'none' });
    return;
  }
  if (loggingIn.value) return;
  loggingIn.value = true;

  uni.showLoading({ title: '登录中...', mask: true });

  try {
    // 1. 获取微信登录凭证
    const loginRes = await new Promise((resolve, reject) => {
      uni.login({ provider: 'weixin', success: resolve, fail: reject });
    });
    if (!loginRes.code) throw new Error('获取微信登录凭证失败');

    // 2. 调用后端登录（静默登录，不传 userInfo）
    const res = await userApi.wechatLogin({ code: loginRes.code });
    uni.hideLoading();

    if (res.code !== 0) {
      uni.showToast({ title: res.message || '登录失败', icon: 'none' });
      return;
    }

    const userData = res.data;

    // 3. 保存登录信息到本地
    uni.setStorageSync('token', userData.token);
    uni.setStorageSync('userId', userData.userId);
    uni.setStorageSync('username', userData.username);
    uni.setStorageSync('role', userData.role);
    if (userData.rawToken) uni.setStorageSync('rawToken', userData.rawToken);
    if (userData.avatar) uni.setStorageSync('avatar', userData.avatar);

    // 4. 判断是否需要完善资料（仅新用户弹出，老用户直接进首页）
    if (userData.isNewUser) {
      showProfileModal.value = true;
    } else {
      loginSuccess();
    }
  } catch (error) {
    uni.hideLoading();
    console.error('微信登录失败:', error);
    uni.showToast({ title: '登录异常，请重试', icon: 'none' });
  } finally {
    loggingIn.value = false;
  }
};

/* ==================== 完善资料 ==================== */

const onChooseAvatar = (e) => {
  if (e.detail.avatarUrl) {
    wechatAvatar.value = e.detail.avatarUrl;
  }
};

const onNicknameBlur = (e) => {
  if (e.detail.value) {
    wechatNickname.value = e.detail.value;
  }
};

// 获取上传URL（兼容H5代理和小程序直连）
const getUploadUrl = () => {
  // #ifdef H5
  return '/api/user/upload-avatar';
  // #endif
  // #ifndef H5
  return `${BASE_URL}/user/upload-avatar`;
  // #endif
};

// 生成 HMAC 加密 token（与 request.js 一致）
const generateEncryptedTokenForUpload = (rawToken) => {
  if (!rawToken) return '';
  const timestamp = Date.now();
  const message = `${rawToken}#${timestamp}`;
  const hmac = CryptoJS.HmacSHA256(message, getHmacKey());
  const sigHex = hmac.toString(CryptoJS.enc.Hex);
  const combined = `${sigHex}#${rawToken}#${timestamp}`;
  if (typeof btoa === 'function') return btoa(combined);
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let output = '';
  for (let i = 0; i < combined.length; i += 3) {
    const a = combined.charCodeAt(i);
    const b = combined.charCodeAt(i + 1);
    const c = combined.charCodeAt(i + 2);
    output += chars[(a >> 2)] + chars[((a & 3) << 4) | (b >> 4)];
    output += isNaN(b) ? '=' : chars[((b & 15) << 2) | (c >> 6)];
    output += isNaN(c) ? '=' : chars[c & 63];
  }
  return output;
};

const saveProfile = async () => {
  if (savingProfile.value) return;

  if (!wechatAvatar.value && !wechatNickname.value) {
    uni.showToast({ title: '请至少设置头像或昵称', icon: 'none' });
    return;
  }

  savingProfile.value = true;
  uni.showLoading({ title: '保存中...', mask: true });

  try {
    const token = uni.getStorageSync('token') || '';
    const rawToken = uni.getStorageSync('rawToken') || '';
    const encryptedToken = rawToken ? generateEncryptedTokenForUpload(rawToken) : '';

    // 1. 上传头像（如果用户选择了）
    if (wechatAvatar.value) {
      await new Promise((resolve, reject) => {
        uni.uploadFile({
          url: getUploadUrl(),
          filePath: wechatAvatar.value,
          name: 'avatar',
          header: {
            'Authorization': token ? `Bearer ${token}` : '',
            'x-encrypted-token': encryptedToken || ''
          },
          success: (uploadRes) => {
            try {
              const res = JSON.parse(uploadRes.data);
              if (res.code === 0 && res.data.avatar) {
                uni.setStorageSync('avatar', res.data.avatar);
                resolve(res.data.avatar);
              } else {
                console.warn('头像上传返回非0:', res);
                resolve(null); // 头像上传失败不阻塞流程
              }
            } catch (e) {
              console.error('解析头像上传响应失败:', e);
              resolve(null);
            }
          },
          fail: (err) => {
            console.error('头像上传失败:', err);
            resolve(null); // 头像上传失败不阻塞流程
          }
        });
      });
    }

    // 2. 更新昵称（如果用户输入了）
    if (wechatNickname.value) {
      try {
        await userApi.updateUserInfo({ nickname: wechatNickname.value });
        uni.setStorageSync('username', wechatNickname.value);
      } catch (e) {
        console.warn('昵称更新失败:', e);
      }
    }

    uni.hideLoading();
    showProfileModal.value = false;
    loginSuccess();
  } catch (error) {
    uni.hideLoading();
    console.error('保存资料失败:', error);
    uni.showToast({ title: '保存失败，请重试', icon: 'none' });
  } finally {
    savingProfile.value = false;
  }
};

const skipProfile = () => {
  showProfileModal.value = false;
  loginSuccess();
};

/* ==================== 账号密码登录 ==================== */

const handleAccountLogin = async () => {
  if (!accountUsername.value.trim() || !accountPassword.value) {
    uni.showToast({ title: '请输入账号和密码', icon: 'none' });
    return;
  }
  if (loggingIn.value) return;
  loggingIn.value = true;

  uni.showLoading({ title: '登录中...', mask: true });

  try {
    const res = await userApi.login({
      username: accountUsername.value.trim(),
      password: accountPassword.value
    });

    uni.hideLoading();

    if (res.code === 0) {
      handleLoginSuccess(res.data);
    } else {
      uni.showToast({ title: res.message || '登录失败', icon: 'none' });
    }
  } catch (error) {
    uni.hideLoading();
    console.error('账号登录失败:', error);
    uni.showToast({ title: '登录异常，请重试', icon: 'none' });
  } finally {
    loggingIn.value = false;
  }
};

const goToRegister = () => {
  uni.navigateTo({ url: '/pages/register/register' });
};

const goToForgot = () => {
  uni.showToast({ title: '功能开发中', icon: 'none' });
};

/* ==================== 登录成功 ==================== */

const handleLoginSuccess = (userData) => {
  uni.setStorageSync('token', userData.token);
  uni.setStorageSync('userId', userData.userId);
  uni.setStorageSync('username', userData.username);
  uni.setStorageSync('role', userData.role);
  if (userData.rawToken) uni.setStorageSync('rawToken', userData.rawToken);
  if (userData.avatar) uni.setStorageSync('avatar', userData.avatar);
  loginSuccess();
};

const loginSuccess = () => {
  uni.showToast({ title: '登录成功', icon: 'success' });
  setTimeout(() => {
    uni.switchTab({ url: '/pages/index/index' });
  }, 1000);
};

/* ==================== 生命周期 ==================== */

onMounted(() => {
  const token = uni.getStorageSync('token');
  if (token) {
    uni.switchTab({ url: '/pages/index/index' });
    return;
  }

  checkPrivacySetting();

  const currentTheme = uni.getStorageSync('themeMode') || 'light';
  isDarkMode.value = currentTheme === 'dark';

  uni.$on('themeChange', (darkMode) => {
    isDarkMode.value = darkMode;
  });
});
</script>

<style>
/* ==================== 基础布局 ==================== */
.page {
  background: #f7f7f7;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.page.dark {
  background: #121212;
}

.body {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 0 56rpx;
  padding-top: 160rpx;
}

/* ==================== 品牌 ==================== */
.brand {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-bottom: 80rpx;
}

.brand-icon {
  width: 120rpx;
  height: 120rpx;
  background: #ff9800;
  border-radius: 28rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 24rpx;
}

.brand-text {
  font-size: 48rpx;
  font-weight: bold;
  color: #fff;
}

.brand-name {
  font-size: 40rpx;
  font-weight: bold;
  color: #222;
  margin-bottom: 8rpx;
}

.brand-slogan {
  font-size: 24rpx;
  color: #999;
}

.dark .brand-name {
  color: #eee;
}

.dark .brand-slogan {
  color: #777;
}

/* ==================== 表单区域 ==================== */
.form {
  width: 100%;
}

/* 微信登录按钮 */
.btn-wechat {
  width: 100%;
  height: 92rpx;
  background: #07c160;
  border-radius: 46rpx;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  border: none;
  margin-bottom: 32rpx;
  line-height: 92rpx;
}

.btn-wechat::after {
  border: none;
}

.btn-wechat.dimmed {
  opacity: 0.85;
}

.btn-wechat.logging {
  opacity: 0.7;
}

.btn-wechat-icon {
  width: 40rpx;
  height: 40rpx;
  line-height: 40rpx;
  text-align: center;
  background: rgba(255, 255, 255, 0.25);
  border-radius: 50%;
  font-size: 24rpx;
  color: #fff;
  font-weight: bold;
  margin-right: 12rpx;
}

.btn-wechat-text {
  font-size: 32rpx;
  color: #fff;
  font-weight: 500;
}

/* 隐私协议勾选 */
.agree-row {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  padding: 0 8rpx;
}

.agree-row checkbox {
  transform: scale(0.8);
  margin-top: -4rpx;
}

.agree-text {
  font-size: 24rpx;
  color: #999;
  line-height: 1.6;
  flex: 1;
}

.agree-link {
  color: #576b95;
}

.dark .agree-text {
  color: #777;
}

/* ==================== 账号登录 ==================== */
.input-group {
  background: #fff;
  border-radius: 20rpx;
  padding: 8rpx 28rpx;
  margin-bottom: 40rpx;
}

.dark .input-group {
  background: #1e1e1e;
}

.input-line {
  display: flex;
  flex-direction: row;
  align-items: center;
  height: 96rpx;
}

.input-label {
  font-size: 28rpx;
  color: #333;
  width: 72rpx;
  flex-shrink: 0;
}

.dark .input-label {
  color: #ccc;
}

.input-el {
  flex: 1;
  font-size: 30rpx;
  color: #222;
}

.dark .input-el {
  color: #eee;
}

.input-ph {
  color: #bbb;
}

.input-divider {
  height: 1rpx;
  background: #f0f0f0;
}

.dark .input-divider {
  background: #333;
}

.btn-account {
  width: 100%;
  height: 92rpx;
  background: #ff9800;
  border-radius: 46rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  font-size: 32rpx;
  color: #fff;
  font-weight: 500;
  line-height: 92rpx;
  margin-bottom: 32rpx;
}

.btn-account::after {
  border: none;
}

.btn-account.dimmed {
  opacity: 0.85;
}

.btn-account.logging {
  opacity: 0.7;
}

.account-links {
  display: flex;
  justify-content: space-between;
  padding: 0 8rpx;
}

.link {
  font-size: 26rpx;
  color: #576b95;
}

/* ==================== 切换 / 底部 ==================== */
.switch-row {
  margin-top: 48rpx;
}

.switch-link {
  font-size: 28rpx;
  color: #576b95;
}

.footnote {
  position: absolute;
  bottom: 60rpx;
  font-size: 24rpx;
  color: #bbb;
}

.dark .footnote {
  color: #555;
}

/* ==================== 弹窗通用 ==================== */
.modal-mask {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
}

.modal-card {
  width: 600rpx;
  background: #fff;
  border-radius: 24rpx;
  padding: 40rpx 36rpx;
}

.dark .modal-card {
  background: #1e1e1e;
}

.modal-title {
  font-size: 34rpx;
  font-weight: bold;
  color: #222;
  text-align: center;
  margin-bottom: 16rpx;
}

.dark .modal-title {
  color: #eee;
}

.modal-subtitle {
  font-size: 26rpx;
  color: #999;
  text-align: center;
  margin-bottom: 36rpx;
}

/* 隐私协议弹窗内容 */
.modal-body {
  margin-bottom: 32rpx;
}

.modal-text {
  font-size: 26rpx;
  color: #666;
  line-height: 1.7;
}

.modal-items {
  margin: 20rpx 0;
}

.modal-item {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  margin-bottom: 12rpx;
}

.item-dot {
  color: #ff9800;
  margin-right: 12rpx;
  font-size: 26rpx;
}

.item-text {
  font-size: 26rpx;
  color: #666;
  flex: 1;
  line-height: 1.6;
}

.modal-link {
  font-size: 26rpx;
  color: #576b95;
  display: block;
  margin-top: 12rpx;
}

/* 弹窗按钮 */
.modal-actions,
.modal-btns {
  display: flex;
  flex-direction: row;
  gap: 20rpx;
}

.modal-btn {
  flex: 1;
  height: 84rpx;
  line-height: 84rpx;
  text-align: center;
  border-radius: 42rpx;
  font-size: 30rpx;
  margin: 0;
  padding: 0;
  border: none;
}

.modal-btn::after {
  border: none;
}

.modal-btn.ghost {
  background: #f5f5f5;
  color: #666;
}

.dark .modal-btn.ghost {
  background: #333;
  color: #ccc;
}

.modal-btn.primary {
  background: #ff9800;
  color: #fff;
}

.modal-btn.primary.disabled {
  opacity: 0.6;
}

/* ==================== 完善资料弹窗 ==================== */
.profile-card {
  padding-top: 36rpx;
}

/* 头像选择 */
.avatar-pick {
  width: 140rpx;
  height: 140rpx;
  border-radius: 50%;
  padding: 0;
  margin: 0 auto 28rpx;
  border: none;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  overflow: hidden;
}

.avatar-pick::after {
  border: none;
}

.avatar-img {
  width: 140rpx;
  height: 140rpx;
  border-radius: 50%;
}

.avatar-empty {
  width: 140rpx;
  height: 140rpx;
  border-radius: 50%;
  background: #f0f0f0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

.dark .avatar-empty {
  background: #333;
}

.avatar-plus {
  font-size: 48rpx;
  color: #ccc;
  line-height: 1;
}

.avatar-empty-text {
  font-size: 20rpx;
  color: #aaa;
  margin-top: 4rpx;
}

/* 昵称输入 */
.nick-field {
  background: #f5f5f5;
  border-radius: 16rpx;
  padding: 0 24rpx;
  margin-bottom: 36rpx;
  height: 88rpx;
  display: flex;
  align-items: center;
}

.dark .nick-field {
  background: #2a2a2a;
}

.nick-input {
  flex: 1;
  height: 88rpx;
  font-size: 30rpx;
  color: #222;
}

.dark .nick-input {
  color: #eee;
}

.nick-ph {
  color: #bbb;
}
</style>
