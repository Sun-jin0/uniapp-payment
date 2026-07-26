<template>
  <div class="system-config">
    <div class="page-header">
      <div class="left">
        <h2>系统配置</h2>
        <p class="subtitle">配置图床(OSS)、微信支付等核心服务参数（仅超级管理员可见）</p>
      </div>
    </div>

    <el-tabs v-model="activeTab" type="border-card">
      <!-- 阿里云 OSS 配置 -->
      <el-tab-pane label="图床配置 (OSS)" name="oss">
        <el-form :model="ossConfig" label-width="160px" v-loading="loading">
          <el-card shadow="never" class="config-card">
            <template #header>
              <div class="card-header">
                <span>阿里云 OSS 配置</span>
                <el-tag type="info" size="small">用于图片上传和存储</el-tag>
              </div>
            </template>

            <el-form-item label="Access Key ID">
              <el-input v-model="ossConfig.oss_access_key_id" placeholder="LTAI..." show-password />
            </el-form-item>

            <el-form-item label="Access Key Secret">
              <el-input v-model="ossConfig.oss_access_key_secret" placeholder="请输入 Secret" show-password />
            </el-form-item>

            <el-form-item label="Bucket 名称">
              <el-input v-model="ossConfig.oss_bucket" placeholder="例如：ojld1" />
            </el-form-item>

            <el-form-item label="Endpoint">
              <el-input v-model="ossConfig.oss_endpoint" placeholder="例如：oss-cn-beijing.aliyuncs.com" />
            </el-form-item>

            <el-form-item label="Region">
              <el-input v-model="ossConfig.oss_region" placeholder="例如：oss-cn-beijing" />
            </el-form-item>

            <el-form-item label="自定义域名">
              <el-input v-model="ossConfig.oss_custom_domain" placeholder="例如：ojld1.oss-cn-beijing.aliyuncs.com" />
            </el-form-item>

            <el-form-item>
              <el-button type="primary" @click="saveOssConfig" :loading="saving">保存 OSS 配置</el-button>
              <el-button @click="loadConfigs">重置</el-button>
            </el-form-item>
          </el-card>
        </el-form>
      </el-tab-pane>

      <!-- 微信虚拟支付配置 -->
      <el-tab-pane label="虚拟支付" name="virtualPay">
        <el-form :model="wxPayConfig" label-width="180px" v-loading="loading">
          <!-- 小程序基础配置 -->
          <el-card shadow="never" class="config-card">
            <template #header>
              <div class="card-header">
                <span>微信小程序配置</span>
                <el-tag type="success" size="small">小程序登录</el-tag>
              </div>
            </template>

            <el-form-item label="App ID">
              <el-input v-model="wxPayConfig.wx_app_id" placeholder="wx..." />
            </el-form-item>

            <el-form-item label="App Secret">
              <el-input v-model="wxPayConfig.wx_app_secret" placeholder="请输入 App Secret" show-password />
            </el-form-item>
          </el-card>

          <!-- 虚拟支付配置（最核心，放最前面） -->
          <el-card shadow="never" class="config-card" style="margin-top: 20px;">
            <template #header>
              <div class="card-header">
                <span>虚拟支付配置</span>
                <el-tag type="danger" size="small">2026-04-01后虚拟商品必须使用</el-tag>
              </div>
            </template>

            <el-form-item label="Offer ID">
              <el-input v-model="wxPayConfig.wx_virtual_pay_offer_id" placeholder="虚拟支付基础配置中的offerId" />
            </el-form-item>

            <el-form-item label="现网 App Key">
              <el-input v-model="wxPayConfig.wx_virtual_pay_app_key" placeholder="虚拟支付现网环境(appKey)" show-password />
            </el-form-item>

            <el-form-item label="沙箱 App Key">
              <el-input v-model="wxPayConfig.wx_virtual_pay_app_key_sandbox" placeholder="虚拟支付沙箱环境(appKeySandbox)" show-password />
            </el-form-item>

            <el-form-item label="环境">
              <el-radio-group v-model="wxPayConfig.wx_virtual_pay_env">
                <el-radio label="0">正式环境</el-radio>
                <el-radio label="1">沙箱环境</el-radio>
              </el-radio-group>
              <div class="cert-tip" style="margin-left: 12px;">测试时请选择沙箱环境并填入沙箱AppKey</div>
            </el-form-item>
          </el-card>

          <!-- 消息推送配置（虚拟支付发货回调） -->
          <el-card shadow="never" class="config-card" style="margin-top: 20px;">
            <template #header>
              <div class="card-header">
                <span>消息推送配置</span>
                <el-tag type="warning" size="small">虚拟支付发货回调（必配）</el-tag>
              </div>
            </template>

            <el-form-item label="推送URL">
              <el-input :value="`${otherConfig.frontend_url || 'https://yizhancs.cn'}/api/wx/message`" readonly>
                <template #append>
                  <el-button @click="() => { navigator.clipboard?.writeText(`${otherConfig.frontend_url || 'https://yizhancs.cn'}/api/wx/message`) }">复制</el-button>
                </template>
              </el-input>
              <div class="cert-tip">请在微信公众平台 → 开发管理 → 消息推送中配置此URL</div>
            </el-form-item>

            <el-form-item label="Token">
              <el-input v-model="wxMsgConfig.wx_msg_token" placeholder="消息推送Token" show-password />
            </el-form-item>

            <el-form-item label="EncodingAESKey">
              <el-input v-model="wxMsgConfig.wx_msg_encoding_aes_key" placeholder="消息加密密钥(43位)" show-password />
            </el-form-item>

            <el-form-item>
              <el-button type="primary" @click="saveWxMsgConfig" :loading="saving">保存消息推送配置</el-button>
              <el-button @click="loadConfigs">重置</el-button>
            </el-form-item>
          </el-card>

          <!-- 微信支付 V3 配置（旧版普通支付，放最后） -->
          <el-card shadow="never" class="config-card" style="margin-top: 20px;">
            <template #header>
              <div class="card-header">
                <span>微信支付 V3 配置（旧版）</span>
                <el-tag type="info" size="small">实物商品支付用，虚拟商品已改用上方虚拟支付</el-tag>
              </div>
            </template>

            <el-form-item label="商户号 (MchID)">
              <el-input v-model="wxPayConfig.wx_pay_mch_id" placeholder="请输入微信支付商户号" />
            </el-form-item>

            <el-form-item label="APIv3 密钥">
              <el-input v-model="wxPayConfig.wx_pay_api_v3_key" placeholder="请在微信支付商户平台设置" show-password />
            </el-form-item>

            <el-form-item label="证书序列号">
              <el-input v-model="wxPayConfig.wx_pay_cert_serial_no" placeholder="商户API证书序列号" />
            </el-form-item>

            <el-form-item label="证书文件 (Cert)">
              <div style="display: flex; align-items: center; gap: 10px; width: 100%;">
                <el-input v-model="wxPayConfig.wx_pay_cert_path" placeholder="上传后自动填充" readonly style="flex: 1;" />
                <el-upload
                  :auto-upload="true"
                  :show-file-list="false"
                  :before-upload="(file) => beforeCertUpload(file, 'cert')"
                  :http-request="(opts) => uploadCertFile(opts, 'wx_pay_cert_path', 'apiclient_cert.pem')"
                  accept=".pem"
                >
                  <el-button type="primary" size="small">上传证书</el-button>
                </el-upload>
              </div>
              <div class="cert-tip" v-if="wxPayConfig.wx_pay_cert_path">
                <el-tag size="small" type="success">已上传</el-tag>
              </div>
            </el-form-item>

            <el-form-item label="私钥文件 (Key)">
              <div style="display: flex; align-items: center; gap: 10px; width: 100%;">
                <el-input v-model="wxPayConfig.wx_pay_key_path" placeholder="上传后自动填充" readonly style="flex: 1;" />
                <el-upload
                  :auto-upload="true"
                  :show-file-list="false"
                  :before-upload="(file) => beforeCertUpload(file, 'key')"
                  :http-request="(opts) => uploadCertFile(opts, 'wx_pay_key_path', 'apiclient_key.pem')"
                  accept=".pem"
                >
                  <el-button type="primary" size="small">上传私钥</el-button>
                </el-upload>
              </div>
              <div class="cert-tip" v-if="wxPayConfig.wx_pay_key_path">
                <el-tag size="small" type="success">已上传</el-tag>
              </div>
            </el-form-item>

            <el-form-item>
              <el-button type="primary" @click="saveWxPayConfig" :loading="saving">保存微信支付配置</el-button>
              <el-button @click="loadConfigs">重置</el-button>
            </el-form-item>
          </el-card>
        </el-form>
      </el-tab-pane>

      <!-- 其他配置 -->
      <el-tab-pane label="其他配置" name="other">
        <el-form :model="otherConfig" label-width="160px" v-loading="loading">
          <el-card shadow="never" class="config-card">
            <template #header>
              <div class="card-header">
                <span>前端地址与其他</span>
              </div>
            </template>

            <el-form-item label="前端 URL">
              <el-input v-model="otherConfig.frontend_url" placeholder="例如：https://yizhansa.cn" />
            </el-form-item>

            <el-form-item>
              <el-button type="primary" @click="saveOtherConfig" :loading="saving">保存配置</el-button>
              <el-button @click="loadConfigs">重置</el-button>
            </el-form-item>
          </el-card>
        </el-form>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { adminApi } from '../api'
import { ElMessage } from 'element-plus'

const activeTab = ref('oss')
const loading = ref(false)
const saving = ref(false)

const ossConfig = ref({
  oss_access_key_id: '',
  oss_access_key_secret: '',
  oss_bucket: '',
  oss_endpoint: '',
  oss_region: '',
  oss_custom_domain: ''
})

const wxPayConfig = ref({
  wx_app_id: '',
  wx_app_secret: '',
  wx_pay_mch_id: '',
  wx_pay_api_v3_key: '',
  wx_pay_cert_serial_no: '',
  wx_pay_cert_path: '',
  wx_pay_key_path: '',
  // 虚拟支付配置
  wx_virtual_pay_offer_id: '',
  wx_virtual_pay_app_key: '',
  wx_virtual_pay_app_key_sandbox: '',
  wx_virtual_pay_env: '0'
})

const wxMsgConfig = ref({
  wx_msg_token: '',
  wx_msg_encoding_aes_key: ''
})

const otherConfig = ref({
  frontend_url: ''
})

const loadConfigs = async () => {
  loading.value = true
  try {
    const res = await adminApi.getSystemConfigs()
    if (res.code === 0 && res.data) {
      const configs = {}
      res.data.forEach(item => {
        configs[item.config_key] = item.config_value
      })

      // 填充 OSS
      Object.keys(ossConfig.value).forEach(key => {
        if (configs[key] !== undefined) ossConfig.value[key] = configs[key]
      })

      // 填充微信支付
      Object.keys(wxPayConfig.value).forEach(key => {
        if (configs[key] !== undefined) wxPayConfig.value[key] = configs[key]
      })

      // 填充消息推送
      Object.keys(wxMsgConfig.value).forEach(key => {
        if (configs[key] !== undefined) wxMsgConfig.value[key] = configs[key]
      })

      // 填充其他
      Object.keys(otherConfig.value).forEach(key => {
        if (configs[key] !== undefined) otherConfig.value[key] = configs[key]
      })
    }
  } catch (error) {
    console.error('Failed to load system configs:', error)
    ElMessage.error('加载配置失败')
  } finally {
    loading.value = false
  }
}

const saveOssConfig = async () => {
  saving.value = true
  try {
    const descriptions = {
      oss_access_key_id: '阿里云 OSS AccessKey ID',
      oss_access_key_secret: '阿里云 OSS AccessKey Secret',
      oss_bucket: '阿里云 OSS Bucket',
      oss_endpoint: '阿里云 OSS Endpoint',
      oss_region: '阿里云 OSS Region',
      oss_custom_domain: '阿里云 OSS 自定义域名'
    }
    for (const [key, value] of Object.entries(ossConfig.value)) {
      await adminApi.saveSystemConfig({ key, value, description: descriptions[key] || key })
    }
    ElMessage.success('OSS 配置保存成功')
  } catch (error) {
    console.error('Failed to save OSS config:', error)
    ElMessage.error('保存失败')
  } finally {
    saving.value = false
  }
}

const saveWxPayConfig = async () => {
  saving.value = true
  try {
    const descriptions = {
      wx_app_id: '微信小程序 AppID',
      wx_app_secret: '微信小程序 AppSecret',
      wx_pay_mch_id: '微信支付商户号',
      wx_pay_api_v3_key: '微信支付 APIv3 密钥',
      wx_pay_cert_serial_no: '微信支付证书序列号',
      wx_pay_cert_path: '微信支付证书路径',
      wx_pay_key_path: '微信支付私钥路径',
      wx_virtual_pay_offer_id: '虚拟支付 OfferId',
      wx_virtual_pay_app_key: '虚拟支付现网 AppKey',
      wx_virtual_pay_app_key_sandbox: '虚拟支付沙箱 AppKey',
      wx_virtual_pay_env: '虚拟支付环境(0=正式/1=沙箱)'
    }
    for (const [key, value] of Object.entries(wxPayConfig.value)) {
      await adminApi.saveSystemConfig({ key, value, description: descriptions[key] || key })
    }
    ElMessage.success('微信支付配置保存成功')
  } catch (error) {
    console.error('Failed to save wx pay config:', error)
    ElMessage.error('保存失败')
  } finally {
    saving.value = false
  }
}

const saveWxMsgConfig = async () => {
  saving.value = true
  try {
    const descriptions = {
      wx_msg_token: '消息推送 Token',
      wx_msg_encoding_aes_key: '消息推送 EncodingAESKey'
    }
    for (const [key, value] of Object.entries(wxMsgConfig.value)) {
      await adminApi.saveSystemConfig({ key, value, description: descriptions[key] || key })
    }
    ElMessage.success('消息推送配置保存成功')
  } catch (error) {
    console.error('Failed to save wx msg config:', error)
    ElMessage.error('保存失败')
  } finally {
    saving.value = false
  }
}

const saveOtherConfig = async () => {
  saving.value = true
  try {
    const descriptions = {
      frontend_url: '前端 URL 地址'
    }
    for (const [key, value] of Object.entries(otherConfig.value)) {
      await adminApi.saveSystemConfig({ key, value, description: descriptions[key] || key })
    }
    ElMessage.success('配置保存成功')
  } catch (error) {
    console.error('Failed to save other config:', error)
    ElMessage.error('保存失败')
  } finally {
    saving.value = false
  }
}

const certUploading = ref({ cert: false, key: false })

const beforeCertUpload = (file, type) => {
  if (!file.name.endsWith('.pem')) {
    ElMessage.warning('请选择 .pem 格式的证书文件')
    return false
  }
  return true
}

const uploadCertFile = async (options, configKey, filename) => {
  const type = configKey === 'wx_pay_cert_path' ? 'cert' : 'key'
  certUploading.value[type] = true
  try {
    const formData = new FormData()
    formData.append('file', options.file)
    formData.append('filename', filename)
    formData.append('configKey', configKey)

    const res = await adminApi.uploadCert(formData)
    console.log('[uploadCert] 响应:', res)
    if (res && res.code === 0) {
      ElMessage.success(type === 'cert' ? '证书上传成功' : '私钥上传成功')
      // 自动填充路径
      if (configKey === 'wx_pay_cert_path') {
        wxPayConfig.value.wx_pay_cert_path = res.data.path
      } else {
        wxPayConfig.value.wx_pay_key_path = res.data.path
      }
    } else {
      ElMessage.error(res?.message || '上传失败')
    }
  } catch (error) {
    console.error('Upload cert error:', error)
    ElMessage.error('证书上传失败')
  } finally {
    certUploading.value[type] = false
  }
}

onMounted(() => {
  loadConfigs()
})
</script>

<style scoped>
.system-config {
  padding: 10px;
}

.page-header {
  margin-bottom: 20px;
}

.page-header h2 {
  margin: 0;
  font-size: 20px;
  color: #303133;
}

.subtitle {
  margin: 5px 0 0;
  color: #909399;
  font-size: 14px;
}

.config-card {
  margin-bottom: 20px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.cert-tip {
  margin-top: 4px;
}
</style>
