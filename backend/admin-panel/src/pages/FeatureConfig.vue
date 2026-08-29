<template>
  <div class="feature-config">
    <div class="page-header">
      <div class="left">
        <h2>功能开关</h2>
        <p class="subtitle">控制小程序各功能入口的显示、置顶与排序，保存后立即生效，无需重新提交小程序审核</p>
      </div>
      <div class="right">
        <el-tag v-if="isPersonal" type="warning" size="large">个人版</el-tag>
        <el-tag v-else type="success" size="large">商业版</el-tag>
      </div>
    </div>

    <!-- 个人中心可置顶/排序菜单 -->
    <el-card shadow="never" v-loading="loading" class="section-card">
      <template #header>
        <div class="card-header">
          <span>个人中心 · 菜单区</span>
          <span class="header-hint">「置顶」的显示在顶部快捷区；未置顶且开启的显示在下方列表区。拖动可调整顺序。</span>
        </div>
      </template>

      <draggable
        v-model="menuList"
        item-key="key"
        handle=".drag-handle"
        ghost-class="ghost-item"
        @end="onDragEnd"
      >
        <template #item="{ element }">
          <div class="feature-item">
            <div class="drag-handle" title="拖动排序">⋮⋮</div>
            <div class="item-main">
              <div class="item-title">{{ element.label }}</div>
              <div class="item-desc">{{ element.description }}</div>
            </div>
            <el-tooltip content="开启后显示在个人中心顶部快捷区，超过4个自动换行" placement="top">
              <span class="pin-label">置顶</span>
            </el-tooltip>
            <el-switch
              v-model="element.pinned"
              :disabled="element.locked || !element.enabled"
              size="small"
              style="--el-switch-on-color: #f56c6c"
              @change="onItemChange"
            />
            <el-switch
              v-model="element.enabled"
              :disabled="element.locked"
              @change="onItemChange"
            />
            <el-tag v-if="element.locked" type="info" size="small">个人版固定</el-tag>
          </div>
        </template>
      </draggable>
    </el-card>

    <!-- 数学书架工具按钮 -->
    <el-card shadow="never" v-loading="loading" class="section-card">
      <template #header>
        <div class="card-header">
          <span>数学书架 · 工具按钮</span>
          <span class="header-hint">拖动可调整按钮顺序</span>
        </div>
      </template>

      <draggable
        v-model="mathList"
        item-key="key"
        handle=".drag-handle"
        ghost-class="ghost-item"
        @end="onDragEnd"
      >
        <template #item="{ element }">
          <div class="feature-item">
            <div class="drag-handle" title="拖动排序">⋮⋮</div>
            <div class="item-main">
              <div class="item-title">{{ element.label }}</div>
              <div class="item-desc">{{ element.description }}</div>
            </div>
            <el-switch
              v-model="element.enabled"
              :disabled="element.locked"
              @change="onItemChange"
            />
          </div>
        </template>
      </draggable>
    </el-card>

    <!-- 个人中心固定位置入口 -->
    <el-card shadow="never" v-loading="loading" class="section-card">
      <template #header>
        <div class="card-header">
          <span>个人中心 · 固定位置入口</span>
          <span class="header-hint">头像框 / 编辑资料 / 复制ID / 退出登录</span>
        </div>
      </template>

      <div
        v-for="element in fixedList"
        :key="element.key"
        class="feature-item"
      >
        <div class="item-main">
          <div class="item-title">{{ element.label }}</div>
          <div class="item-desc">{{ element.description }}</div>
        </div>
        <el-switch
          v-model="element.enabled"
          :disabled="element.locked"
          @change="onItemChange"
        />
        <el-tag v-if="element.locked" type="info" size="small">个人版固定</el-tag>
      </div>
    </el-card>

    <div class="save-bar">
      <el-button type="primary" size="large" @click="saveAll" :loading="saving">保存配置</el-button>
      <el-button size="large" @click="loadFeatures">重置</el-button>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, computed } from 'vue'
import draggable from 'vuedraggable'
import { adminApi } from '../api'
import { ElMessage } from 'element-plus'

const loading = ref(false)
const saving = ref(false)
const isPersonal = ref(false)
const featureList = ref([])

const menuList = computed({
  get: () => featureList.value.filter(i => i.group === 'menu'),
  set: (val) => {
    // 重建 featureList：替换 menu 组
    const others = featureList.value.filter(i => i.group !== 'menu')
    featureList.value = [...val, ...others]
  }
})
const mathList = computed({
  get: () => featureList.value.filter(i => i.group === 'math'),
  set: (val) => {
    const others = featureList.value.filter(i => i.group !== 'math')
    featureList.value = [...others, ...val]
  }
})
const fixedList = computed(() => featureList.value.filter(i => i.group === 'fixed'))

const loadFeatures = async () => {
  loading.value = true
  try {
    const res = await adminApi.getFeatureConfigs()
    if (res.code === 0 && res.data) {
      isPersonal.value = !!res.data.isPersonal
      // 使用后端按 order 排好序的 features
      featureList.value = res.data.features || []
    }
  } catch (error) {
    console.error('Failed to load feature configs:', error)
    ElMessage.error('加载功能开关配置失败')
  } finally {
    loading.value = false
  }
}

const onItemChange = () => {
  // 单项修改仅更新本地状态，统一保存
}

const onDragEnd = () => {
  // 拖拽结束仅更新本地顺序，统一保存
}

const saveAll = async () => {
  saving.value = true
  try {
    const enabled = {}
    const pinned = {}
    const order = { menu: [], math: [] }

    // 已按界面顺序排列，直接按组收集
    menuList.value.forEach(item => {
      order.menu.push(item.key)
      if (!item.locked) {
        enabled[item.key] = !!item.enabled
        pinned[item.key] = item.enabled ? !!item.pinned : false
      }
    })
    mathList.value.forEach(item => {
      order.math.push(item.key)
      if (!item.locked) {
        enabled[item.key] = !!item.enabled
      }
    })
    fixedList.value.forEach(item => {
      if (!item.locked) {
        enabled[item.key] = !!item.enabled
      }
    })

    const res = await adminApi.saveFeatureConfigs({ enabled, pinned, order })
    if (res.code === 0) {
      ElMessage.success('保存成功')
    }
  } catch (error) {
    console.error('Failed to save feature configs:', error)
    ElMessage.error('保存失败')
  } finally {
    saving.value = false
    loadFeatures()
  }
}

onMounted(() => {
  loadFeatures()
})
</script>

<style scoped>
.feature-config {
  padding: 10px;
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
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

.section-card {
  margin-bottom: 16px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-weight: bold;
}

.header-hint {
  font-weight: normal;
  font-size: 12px;
  color: #909399;
}

.feature-item {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 12px 8px;
  border-bottom: 1px solid #f0f0f0;
  background: #fff;
}

.feature-item:last-child {
  border-bottom: none;
}

.drag-handle {
  cursor: grab;
  color: #c0c4cc;
  font-size: 18px;
  letter-spacing: -3px;
  user-select: none;
  padding: 0 4px;
}

.drag-handle:active {
  cursor: grabbing;
}

.item-main {
  flex: 1;
  min-width: 0;
}

.item-title {
  font-size: 14px;
  color: #303133;
  font-weight: 500;
}

.item-desc {
  font-size: 12px;
  color: #909399;
  margin-top: 2px;
}

.pin-label {
  color: #f56c6c;
  font-size: 12px;
  cursor: help;
}

.ghost-item {
  opacity: 0.5;
  background: #f5f7fa;
  border: 1px dashed #c0c4cc;
}

.save-bar {
  margin-top: 20px;
  display: flex;
  gap: 12px;
}
</style>