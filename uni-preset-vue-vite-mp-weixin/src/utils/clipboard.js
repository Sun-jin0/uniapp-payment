/**
 * 剪贴板工具函数
 * 处理微信小程序剪贴板 API，包括隐私协议未声明时的降级处理
 * 
 * 注意：从2026年起，隐私授权已通过 App.vue 中的全局 wx.onNeedPrivacyAuthorization 处理
 * 调用隐私相关 API 时会自动弹出隐私协议弹窗，无需手动检查
 */

// 全局隐私协议弹窗引用
let privacyAgreementRef = null;

/**
 * 设置隐私协议弹窗引用
 * @param {Object} ref - PrivacyAgreement 组件引用
 */
export const setPrivacyAgreementRef = (ref) => {
  privacyAgreementRef = ref;
};

/**
 * 检查隐私协议状态
 * @returns {Promise<{needAuthorization: boolean, privacyContractName: string}>}
 */
const checkPrivacySetting = () => {
  return new Promise((resolve) => {
    // #ifdef MP-WEIXIN
    if (wx.getPrivacySetting) {
      wx.getPrivacySetting({
        success: (res) => {
          resolve({
            needAuthorization: res.needAuthorization,
            privacyContractName: res.privacyContractName || '《小程序隐私保护指引》'
          });
        },
        fail: () => {
          resolve({ needAuthorization: false, privacyContractName: '' });
        }
      });
    } else {
      resolve({ needAuthorization: false, privacyContractName: '' });
    }
    // #endif
    // #ifndef MP-WEIXIN
    resolve({ needAuthorization: false, privacyContractName: '' });
    // #endif
  });
};

/**
 * 打开隐私协议页面
 */
const openPrivacyContract = () => {
  // #ifdef MP-WEIXIN
  if (wx.openPrivacyContract) {
    wx.openPrivacyContract({
      success: () => {
        console.log('打开隐私协议成功');
      },
      fail: (err) => {
        console.error('打开隐私协议失败', err);
      }
    });
  }
  // #endif
};

/**
 * 显示隐私协议同意弹窗
 * @param {string} privacyContractName - 隐私协议名称
 * @returns {Promise<boolean>} - 用户是否同意
 */
const showPrivacyAgreementModal = (privacyContractName) => {
  return new Promise((resolve) => {
    // 如果有全局弹窗引用，使用它
    if (privacyAgreementRef) {
      privacyAgreementRef.show({ privacyContractName }).then(resolve);
      return;
    }

    // 否则使用简单的提示
    uni.showModal({
      title: '需要同意隐私协议',
      content: `您需要同意${privacyContractName}才能使用该功能。`,
      confirmText: '去设置',
      cancelText: '取消',
      success: (res) => {
        if (res.confirm) {
          openPrivacyContract();
        }
        resolve(false);
      }
    });
  });
};

/**
 * 复制文本到剪贴板
 * @param {string} text - 要复制的文本
 * @param {Object} options - 配置选项
 * @param {string} options.successMsg - 复制成功提示文本
 * @param {string} options.failMsg - 复制失败提示文本
 * @param {boolean} options.showModal - 失败时是否显示弹窗手动复制
 * @param {string} options.modalTitle - 弹窗标题
 * @returns {Promise<boolean>} - 是否复制成功
 */
export const copyToClipboard = async (text, options = {}) => {
  const {
    successMsg = '复制成功',
    failMsg = '复制失败',
    showModal = true,
    modalTitle = '请手动复制'
  } = options;

  // 先检查隐私协议状态
  const privacySetting = await checkPrivacySetting();

  // 如果需要授权且用户未同意，显示隐私协议弹窗
  if (privacySetting.needAuthorization) {
    const agreed = await showPrivacyAgreementModal(privacySetting.privacyContractName);
    if (!agreed) {
      return false;
    }
  }

  return new Promise((resolve) => {
    uni.setClipboardData({
      data: text,
      success: () => {
        uni.showToast({
          title: successMsg,
          icon: 'success',
          duration: 2000
        });
        resolve(true);
      },
      fail: (err) => {
        console.error('复制失败:', err);

        // 检查是否是隐私协议未声明的错误
        const isPrivacyError = err.errMsg && (
          err.errMsg.includes('privacy agreement') ||
          err.errMsg.includes('scope is not declared')
        );

        if (isPrivacyError) {
          console.warn('剪贴板 API 未在隐私协议中声明，请在小程序后台添加剪贴板权限声明');
          showPrivacyAgreementModal(privacySetting.privacyContractName || '《小程序隐私保护指引》');
        } else if (showModal) {
          // 显示弹窗让用户手动复制
          uni.showModal({
            title: modalTitle,
            content: text,
            showCancel: false,
            confirmText: '知道了',
            success: () => {
              resolve(false);
            }
          });
        } else {
          uni.showToast({
            title: failMsg,
            icon: 'none',
            duration: 2000
          });
          resolve(false);
        }
        resolve(false);
      }
    });
  });
};

/**
 * 获取剪贴板内容
 * @returns {Promise<string|null>} - 剪贴板内容
 */
export const getClipboardData = () => {
  return new Promise((resolve) => {
    uni.getClipboardData({
      success: (res) => {
        resolve(res.data);
      },
      fail: (err) => {
        console.error('获取剪贴板失败:', err);
        resolve(null);
      }
    });
  });
};

/**
 * 选择图片（带隐私授权处理）
 * 在微信小程序中，使用 chooseMedia（chooseImage 已废弃）选择图片需要用户同意隐私协议
 * 
 * 注意：从2026年起，App.vue 中已注册全局 wx.onNeedPrivacyAuthorization 处理器
 * 当调用隐私相关 API 时会自动弹出隐私协议弹窗
 * 此函数作为额外保障，处理隐私协议未正确触发的边界情况
 * 
 * chooseMedia 返回格式与 chooseImage 不同：
 * - chooseMedia: { tempFiles: [{ tempFilePath, size, ... }] }
 * - chooseImage: { tempFilePaths: [...], tempFiles: [{ path, size }] }
 * 此函数会统一返回 chooseImage 兼容格式，方便调用方使用
 * 
 * @param {Object} options - 选择图片参数
 * @param {number} options.count - 最多选择图片数量，默认1
 * @param {string[]} options.sizeType - 压缩方式，默认['compressed']
 * @param {string[]} options.sourceType - 来源，默认['album', 'camera']
 * @returns {Promise<Object>} - 兼容 chooseImage 格式的结果 { tempFilePaths, tempFiles }
 */
export const chooseImageWithPrivacy = async (options = {}) => {
  const count = options.count || 1;
  const sizeType = options.sizeType || ['compressed'];
  const sourceType = options.sourceType || ['album', 'camera'];

  // 将 sourceType 映射为 chooseMedia 的 mediaType
  // chooseMedia 的 mediaType: ['image', 'video', 'mix']
  const mediaType = ['image'];

  return new Promise((resolve) => {
    // #ifdef MP-WEIXIN
    // 优先使用 wx.chooseMedia（微信推荐，不触发 requiredPrivateInfos 校验）
    if (wx.chooseMedia) {
      wx.chooseMedia({
        count,
        mediaType,
        sourceType,
        sizeType,
        success: (res) => {
          // 将 chooseMedia 格式转换为 chooseImage 兼容格式
          const tempFilePaths = res.tempFiles.map(f => f.tempFilePath);
          const tempFiles = res.tempFiles.map(f => ({
            path: f.tempFilePath,
            tempFilePath: f.tempFilePath,
            size: f.size
          }));
          resolve({ tempFilePaths, tempFiles });
        },
        fail: (err) => {
          // 如果是隐私协议相关错误，显示提示
          const isPrivacyError = err.errMsg && (
            err.errMsg.includes('privacy agreement') ||
            err.errMsg.includes('scope is not declared')
          );
          if (isPrivacyError) {
            console.warn('[chooseImageWithPrivacy] 隐私协议错误:', err.errMsg);
            // 尝试通过全局弹窗处理
            if (privacyAgreementRef) {
              privacyAgreementRef.show({
                privacyContractName: '《小程序隐私保护指引》',
                privacyItems: ['我们需要使用您的相册/相机权限，用于上传图片']
              }).then(agreed => {
                if (agreed) {
                  // 用户同意后重试
                  wx.chooseMedia({
                    count,
                    mediaType,
                    sourceType,
                    sizeType,
                    success: (retryRes) => {
                      const tempFilePaths2 = retryRes.tempFiles.map(f => f.tempFilePath);
                      const tempFiles2 = retryRes.tempFiles.map(f => ({
                        path: f.tempFilePath,
                        tempFilePath: f.tempFilePath,
                        size: f.size
                      }));
                      resolve({ tempFilePaths: tempFilePaths2, tempFiles: tempFiles2 });
                    },
                    fail: (retryErr) => resolve({ errMsg: retryErr.errMsg || 'chooseMedia:fail' })
                  });
                } else {
                  // 用户拒绝隐私协议，静默返回（App.vue全局处理器已弹过窗）
                  resolve({ errMsg: 'chooseImage:fail privacy denied' });
                }
              });
            } else {
              // 没有弹窗引用时，静默返回（App.vue全局处理器会处理）
              resolve({ errMsg: 'chooseImage:fail privacy denied' });
            }
          } else {
            // 用户取消或其他错误
            resolve({ errMsg: err.errMsg || 'chooseMedia:fail' });
          }
        }
      });
    } else {
      // 降级到 uni.chooseImage（旧版本微信基础库）
      uni.chooseImage({
        count,
        sizeType,
        sourceType,
        success: (res) => resolve(res),
        fail: (err) => {
          const isPrivacyError = err.errMsg && (
            err.errMsg.includes('privacy agreement') ||
            err.errMsg.includes('scope is not declared')
          );
          if (isPrivacyError) {
            // 静默返回，App.vue全局处理器会处理隐私弹窗
          }
          resolve({ errMsg: err.errMsg || 'chooseImage:fail' });
        }
      });
    }
    // #endif
    // #ifndef MP-WEIXIN
    uni.chooseImage({
      count,
      sizeType,
      sourceType,
      success: (res) => resolve(res),
      fail: (err) => resolve({ errMsg: err.errMsg || 'chooseImage:fail' })
    });
    // #endif
  });
};

export default {
  copyToClipboard,
  getClipboardData,
  setPrivacyAgreementRef,
  chooseImageWithPrivacy
};
