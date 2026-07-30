<template>
  <div class="nav-manage">
    <div class="nav-layout">
      <!-- 左侧科目列表 -->
      <div class="subject-sidebar">
        <div class="section-header">
          <span class="title">左侧科目</span>
          <el-button type="primary" size="small" @click="openSubjectModal()">
            <el-icon><Plus /></el-icon>添加
          </el-button>
        </div>
        <el-scrollbar class="subject-list-scrollbar">
          <div
            v-for="subject in subjects"
            :key="subject.id"
            class="list-item"
            :class="{ active: selectedSubjectId === subject.id }"
            @click="selectSubject(subject.id)"
          >
            <div class="item-content">
              <div class="item-name">{{ subject.name }}</div>
              <div class="item-desc">{{ subject.page_path || '无路径' }}</div>
            </div>
            <div class="item-actions" v-if="selectedSubjectId === subject.id">
              <el-button size="small" circle @click.stop="openSubjectModal(subject)">
                <el-icon><Edit /></el-icon>
              </el-button>
              <el-button size="small" type="danger" circle @click.stop="confirmDeleteSubject(subject)">
                <el-icon><Delete /></el-icon>
              </el-button>
            </div>
          </div>
          <el-empty v-if="subjects.length === 0" description="暂无科目" :image-size="60" />
        </el-scrollbar>
      </div>

      <!-- 右侧子项列表 -->
      <div class="category-main">
        <div class="section-header">
          <span class="title">右侧子项 ({{ activeSubjectName }})</span>
          <div class="section-header-actions">
            <el-button
              v-if="!batchMode"
              size="small"
              :disabled="!selectedSubjectId || categories.length === 0"
              @click="enterBatchMode"
            >批量选择</el-button>
            <template v-else>
              <el-button size="small" type="warning" @click="selectZeroBooks">选择0本</el-button>
              <el-button size="small" @click="exitBatchMode">取消</el-button>
            </template>
            <el-button
              type="primary"
              size="small"
              :disabled="!selectedSubjectId || batchMode"
              @click="openCategoryModal()"
            >
              <el-icon><Plus /></el-icon>添加子项
            </el-button>
          </div>
        </div>
        <!-- 批量操作栏 -->
        <div v-if="batchMode" class="batch-bar">
          <span>已选 <strong>{{ batchSelectedIds.size }}</strong> 项</span>
          <el-button
            type="danger"
            size="small"
            :disabled="batchSelectedIds.size === 0"
            @click="batchDeleteSelected"
          >删除选中</el-button>
        </div>
        <el-scrollbar class="category-list-scrollbar">
          <div v-if="categories.length === 0 && selectedSubjectId" class="empty-tip">暂无分类</div>
          <!-- 二级分类 -->
          <div v-for="cat in categories" :key="cat.id" class="cat-group">
            <div class="cat-row cat-level-2" :class="{ 'is-public': cat.is_public }">
              <div class="cat-row-left">
                <el-checkbox
                  v-if="batchMode"
                  :model-value="batchSelectedIds.has(cat.id)"
                  @change="(val) => toggleBatchSelect(cat.id, val)"
                  class="batch-checkbox"
                />
                <el-icon v-if="cat.children && cat.children.length" class="expand-icon" @click="toggleExpand(cat)">
                  <ArrowDown v-if="expandedIds.has(cat.id)" />
                  <ArrowRight v-else />
                </el-icon>
                <span class="expand-placeholder" v-else-if="!batchMode"></span>
                <span class="cat-name">{{ cat.name }}</span>
                <el-tag v-if="cat.is_public" size="small" type="warning">公共</el-tag>
                <el-tag v-else size="small" type="info">非公共</el-tag>
                <el-tag
                  size="small"
                  :type="(cat.bookCount || 0) > 0 ? 'success' : 'danger'"
                  class="book-count-tag"
                >{{ cat.bookCount || 0 }}本</el-tag>
              </div>
              <div class="cat-row-right" v-if="!batchMode">
                <span class="cat-meta">ID: {{ cat.rawId || cat.id }}</span>
                <span class="cat-meta" v-if="cat.page_path">{{ cat.page_path }}</span>
                <el-button size="small" text type="primary" @click="openCategoryModal(cat)">编辑</el-button>
                <el-button
                  v-if="cat.is_public && cat.level === 2"
                  size="small" text type="success"
                  @click="openSubCategoryModal(cat)"
                >添加子分类</el-button>
                <el-button size="small" text type="danger" @click="confirmDeleteCategory(cat)">删除</el-button>
              </div>
            </div>
            <!-- 三级子分类 -->
            <div v-if="cat.children && cat.children.length && expandedIds.has(cat.id)" class="cat-children">
              <div v-for="child in cat.children" :key="child.id" class="cat-row cat-level-3">
                <div class="cat-row-left">
                  <el-checkbox
                    v-if="batchMode"
                    :model-value="batchSelectedIds.has(child.id)"
                    @change="(val) => toggleBatchSelect(child.id, val)"
                    class="batch-checkbox"
                  />
                  <span class="tree-line" v-if="!batchMode"></span>
                  <span class="cat-name">{{ child.name }}</span>
                  <el-tag size="small" type="success">三级</el-tag>
                  <el-tag
                    size="small"
                    :type="(child.bookCount || 0) > 0 ? 'success' : 'danger'"
                    class="book-count-tag"
                  >{{ child.bookCount || 0 }}本</el-tag>
                </div>
                <div class="cat-row-right" v-if="!batchMode">
                  <span class="cat-meta">ID: {{ String(child.id).replace('public_', '') }}</span>
                  <el-button size="small" text type="primary" @click="openCategoryModal(child)">编辑</el-button>
                  <el-button size="small" text type="danger" @click="confirmDeleteCategory(child)">删除</el-button>
                </div>
              </div>
            </div>
          </div>
        </el-scrollbar>
        <el-empty v-if="!selectedSubjectId" description="请先选择左侧科目" />
      </div>
    </div>

    <!-- 科目弹窗 -->
    <el-dialog
      v-model="subjectDialogVisible"
      :title="editingSubject.id ? '编辑科目' : '添加科目'"
      width="500px"
    >
      <el-form :model="editingSubject" label-width="100px">
        <el-form-item label="名称" required>
          <el-input v-model="editingSubject.name" placeholder="如：考研政治" />
        </el-form-item>
        <el-form-item label="代码" required>
          <el-input v-model="editingSubject.subject_code" placeholder="如：politics" />
        </el-form-item>
        <el-form-item label="跳转路径">
          <el-input v-model="editingSubject.page_path" placeholder="默认跳转路径" />
        </el-form-item>
        <el-form-item label="描述">
          <el-input v-model="editingSubject.description" placeholder="科目描述" />
        </el-form-item>
        <el-form-item label="图标">
          <el-input v-model="editingSubject.icon" placeholder="icon名称" />
        </el-form-item>
        <el-form-item label="文字图标">
          <el-input v-model="editingSubject.text_icon" maxlength="1" placeholder="1个字" />
        </el-form-item>
        <el-form-item label="背景颜色">
          <el-color-picker v-model="editingSubject.color" />
        </el-form-item>
        <el-form-item label="排序">
          <el-input-number v-model="editingSubject.sort" :min="0" />
        </el-form-item>
        <el-form-item label="公共题库">
          <el-switch v-model="editingSubject.is_public" active-text="是" inactive-text="否" />
          <div class="field-hint">公共题库使用 public_categories 表管理分类</div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="subjectDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveSubject">保存</el-button>
      </template>
    </el-dialog>

    <!-- 子项弹窗 -->
    <el-dialog
      v-model="categoryDialogVisible"
      :title="editingCategory.id ? '编辑子项' : '添加子项'"
      width="500px"
    >
      <el-form :model="editingCategory" label-width="100px">
        <el-form-item label="名称" required>
          <el-input v-model="editingCategory.name" placeholder="如：马原专题" />
        </el-form-item>
        <el-form-item label="跳转路径">
          <el-input v-model="editingCategory.page_path" placeholder="覆盖科目路径" />
        </el-form-item>
        <el-form-item label="排序">
          <el-input-number v-model="editingCategory.sort" :min="0" />
        </el-form-item>
        <el-form-item label="所属科目">
          <el-select v-model="editingCategory.subject_id" placeholder="选择科目">
            <el-option 
              v-for="sub in subjects" 
              :key="sub.id" 
              :label="sub.name" 
              :value="sub.id" 
            />
          </el-select>
        </el-form-item>
        <el-form-item label="公共库" v-if="editingCategory.id">
          <el-switch v-model="editingCategory.is_public" />
          <span class="ml-10 text-gray">慎重修改</span>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="categoryDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveCategory">保存</el-button>
      </template>
    </el-dialog>

    <!-- 子分类弹窗（三级分类） -->
    <el-dialog
      v-model="subCategoryDialogVisible"
      :title="editingSubCategory.id ? '编辑子分类' : '添加子分类'"
      width="500px"
    >
      <el-form :model="editingSubCategory" label-width="100px">
        <el-form-item label="父分类">
          <el-input :model-value="editingSubCategory.parentName" disabled />
        </el-form-item>
        <el-form-item label="名称" required>
          <el-input v-model="editingSubCategory.name" placeholder="如：2025考研英一" />
        </el-form-item>
        <el-form-item label="排序">
          <el-input-number v-model="editingSubCategory.sort" :min="0" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="subCategoryDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveSubCategory">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { Plus, Edit, Delete, ArrowDown, ArrowRight } from '@element-plus/icons-vue'
import { adminApi, publicApi } from '../api'
import { ElMessage, ElMessageBox } from 'element-plus'

const subjects = ref([])
const categories = ref([])
const selectedSubjectId = ref(null)
const loadingCategories = ref(false)
const expandedIds = ref(new Set())

// 批量选择模式
const batchMode = ref(false)
const batchSelectedIds = ref(new Set())

const subjectDialogVisible = ref(false)
const categoryDialogVisible = ref(false)
const subCategoryDialogVisible = ref(false)

const editingSubject = ref({
  id: null,
  name: '',
  subject_code: '',
  description: '',
  page_path: '',
  sort: 0,
  icon: 'books',
  text_icon: '',
  color: '#ffffff',
  is_public: true
})

const editingCategory = ref({
  id: null,
  name: '',
  page_path: '',
  sort: 0,
  is_public: false,
  subject_id: null
})

const editingSubCategory = ref({
  id: null,
  name: '',
  sort: 0,
  parentId: null,
  parentName: '',
  subject: ''
})

// 监控 editingCategory 的变化
watch(() => editingCategory.value, (newVal) => {
  console.log('editingCategory 变化:', newVal)
}, { deep: true })

const activeSubjectName = computed(() => {
  const sub = subjects.value.find(s => s.id === selectedSubjectId.value)
  return sub ? sub.name : '未选择'
})

const loadSubjects = async () => {
  try {
    const res = await adminApi.getNavSubjects()
    subjects.value = res.data || []
    if (subjects.value.length > 0 && !selectedSubjectId.value) {
      selectSubject(subjects.value[0].id)
    }
  } catch (error) {
    console.error('加载科目失败:', error)
  }
}

const selectSubject = async (id) => {
  selectedSubjectId.value = id
  loadCategories(id)
}

const loadCategories = async (subjectId) => {
  loadingCategories.value = true
  try {
    const res = await adminApi.getNavCategories({ subjectId })
    categories.value = res.data || []
    // 默认展开所有有子分类的项
    const ids = new Set()
    categories.value.forEach(cat => {
      if (cat.children && cat.children.length > 0) {
        ids.add(cat.id)
      }
    })
    expandedIds.value = ids
  } catch (error) {
    console.error('加载子项失败:', error)
  } finally {
    loadingCategories.value = false
  }
}

const toggleExpand = (cat) => {
  const ids = new Set(expandedIds.value)
  if (ids.has(cat.id)) {
    ids.delete(cat.id)
  } else {
    ids.add(cat.id)
  }
  expandedIds.value = ids
}

// 批量选择模式
const enterBatchMode = () => {
  batchMode.value = true
  batchSelectedIds.value = new Set()
}

const exitBatchMode = () => {
  batchMode.value = false
  batchSelectedIds.value = new Set()
}

const toggleBatchSelect = (id, val) => {
  const ids = new Set(batchSelectedIds.value)
  if (val) {
    ids.add(id)
    // 如果是二级分类，自动选中其所有子分类
    const cat = categories.value.find(c => c.id === id)
    if (cat && cat.children && cat.children.length) {
      cat.children.forEach(child => ids.add(child.id))
    }
  } else {
    ids.delete(id)
    // 如果是二级分类，自动取消其所有子分类
    const cat = categories.value.find(c => c.id === id)
    if (cat && cat.children && cat.children.length) {
      cat.children.forEach(child => ids.delete(child.id))
    }
  }
  batchSelectedIds.value = ids
}

const selectZeroBooks = () => {
  const ids = new Set()
  // 收集所有0本的二级和三级分类
  categories.value.forEach(cat => {
    if ((cat.bookCount || 0) === 0) {
      ids.add(cat.id)
    }
    if (cat.children && cat.children.length) {
      cat.children.forEach(child => {
        if ((child.bookCount || 0) === 0) {
          ids.add(child.id)
        }
      })
    }
  })
  batchSelectedIds.value = ids
}

const batchDeleteSelected = async () => {
  const ids = batchSelectedIds.value
  if (ids.size === 0) return

  try {
    await ElMessageBox.confirm(
      `确定要删除选中的 ${ids.size} 个分类吗？含子分类的分类将级联删除子分类。此操作不可撤销。`,
      '批量删除确认',
      { confirmButtonText: '确定删除', cancelButtonText: '取消', type: 'warning' }
    )
  } catch {
    return
  }

  let successCount = 0
  let failCount = 0
  const errors = []

  // 收集所有分类（二级+三级）的映射
  const allCats = []
  categories.value.forEach(cat => {
    allCats.push(cat)
    if (cat.children && cat.children.length) {
      allCats.push(...cat.children)
    }
  })

  // 找出父级也被选中的子分类ID（这些会被cascade删除，无需单独处理）
  const parentSelectedChildIds = new Set()
  categories.value.forEach(cat => {
    if (ids.has(cat.id) && cat.children && cat.children.length) {
      cat.children.forEach(child => parentSelectedChildIds.add(child.id))
    }
  })

  // 分离二级和三级分类
  const level2ToDelete = []
  const level3ToDelete = []
  for (const id of ids) {
    const cat = allCats.find(c => c.id === id)
    if (!cat) continue
    // 跳过父级也被选中的子分类（会被cascade自动删除）
    if (parentSelectedChildIds.has(id)) continue
    if (cat.level === 3) {
      level3ToDelete.push(cat)
    } else {
      level2ToDelete.push(cat)
    }
  }

  // 先删三级，再删二级
  const deleteList = [...level3ToDelete, ...level2ToDelete]

  for (const cat of deleteList) {
    try {
      if (cat.is_public) {
        const realId = String(cat.id).replace('public_', '')
        await adminApi.deleteNavPublicCategory(realId, { cascade: 'true' })
      } else {
        await adminApi.deleteNavCategory(cat.id)
      }
      successCount++
    } catch (error) {
      // 404 表示分类已不存在，视为成功
      if (error.response?.status === 404) {
        successCount++
        continue
      }
      failCount++
      const msg = error.response?.data?.message || error.message
      errors.push(`${cat.name}: ${msg}`)
    }
  }

  if (successCount > 0) {
    ElMessage.success(`成功删除 ${successCount} 个分类`)
  }
  if (failCount > 0) {
    ElMessage.warning(`${failCount} 个删除失败: ${errors.slice(0, 3).join('；')}`)
  }

  exitBatchMode()
  loadCategories(selectedSubjectId.value)
}

// Subject Actions
const openSubjectModal = (subject = null) => {
  if (subject) {
    editingSubject.value = { 
      ...subject,
      is_public: subject.is_public !== undefined ? subject.is_public : true
    }
  } else {
    editingSubject.value = {
      id: null,
      name: '',
      subject_code: '',
      description: '',
      page_path: '',
      sort: 0,
      icon: 'books',
      text_icon: '',
      color: '#ffffff',
      is_public: true
    }
  }
  subjectDialogVisible.value = true
}

const saveSubject = async () => {
  if (!editingSubject.value.name) {
    ElMessage.warning('请输入名称')
    return
  }
  if (!editingSubject.value.subject_code) {
    ElMessage.warning('请输入科目代码')
    return
  }
  try {
    if (editingSubject.value.id) {
      await adminApi.updateNavSubject(editingSubject.value.id, editingSubject.value)
      ElMessage.success('更新成功')
    } else {
      await adminApi.createNavSubject(editingSubject.value)
      ElMessage.success('创建成功')
    }
    subjectDialogVisible.value = false
    loadSubjects()
  } catch (error) {
    console.error('保存科目失败:', error)
  }
}

const confirmDeleteSubject = (subject) => {
  ElMessageBox.confirm(`确定要删除科目 "${subject.name}" 及其所有子项吗？`, '警告', {
    confirmButtonText: '确定',
    cancelButtonText: '取消',
    type: 'error'
  }).then(async () => {
    try {
      await adminApi.deleteNavSubject(subject.id)
      ElMessage.success('已删除')
      if (selectedSubjectId.value === subject.id) {
        selectedSubjectId.value = null
        categories.value = []
      }
      loadSubjects()
    } catch (error) {
      console.error('删除科目失败:', error)
    }
  })
}

// Category Actions
const openCategoryModal = (cat = null) => {
  if (cat) {
    // 如果是三级子分类，打开子分类弹窗
    if (cat.level === 3) {
      // 找到父分类
      const parent = categories.value.find(c => 
        c.children && c.children.some(ch => ch.id === cat.id)
      )
      if (parent) {
        openSubCategoryModal(parent, cat)
      }
      return
    }
    
    // 确保 is_public 是布尔值
    const isPublic = cat.is_public === 1 || cat.is_public === true
    editingCategory.value = { 
      ...cat,
      is_public: isPublic,
      subject_id: cat.subject_id || selectedSubjectId.value 
    }
  } else {
    editingCategory.value = { 
      id: null, 
      name: '', 
      page_path: '', 
      sort: 0, 
      is_public: false,
      subject_id: selectedSubjectId.value 
    }
  }
  categoryDialogVisible.value = true
}

const saveCategory = async () => {
  if (!editingCategory.value.name) {
    ElMessage.warning('请输入名称')
    return
  }
  try {
    // 获取当前选中的科目信息
    const currentSubject = subjects.value.find(s => s.id === selectedSubjectId.value)
    if (!currentSubject) {
      ElMessage.warning('请先选择科目')
      return
    }
    
    // 确保 is_public 是数字 0 或 1
    const isPublic = editingCategory.value.is_public ? 1 : 0
    const categoryData = {
      ...editingCategory.value,
      is_public: isPublic
    }
    
    console.log('保存分类数据:', categoryData)
    console.log('原始 source:', editingCategory.value.source)
    
    // 获取当前科目对应的一级分类ID
    let firstCategoryId = null
    try {
      const res = await publicApi.getPublicCategories({ level: 1 })
      const firstCategories = res.data || []
      const firstCat = firstCategories.find(cat => cat.subject === currentSubject.subject_code)
      if (firstCat) {
        firstCategoryId = firstCat.id
      }
    } catch (e) {
      console.error('获取一级分类失败:', e)
    }
    
    if (editingCategory.value.id) {
      // 检查是否在公共/非公共之间切换
      const originalIsPublic = editingCategory.value.source === 'public' || 
                               String(editingCategory.value.id).startsWith('public_')
      const newIsPublic = isPublic === 1
      
      console.log('originalIsPublic:', originalIsPublic, 'newIsPublic:', newIsPublic)
      
      if (originalIsPublic !== newIsPublic) {
        // 在公共和非公共之间切换
        if (newIsPublic) {
          // 从非公共切换到公共：先删除 nav_categories，再创建 public_categories
          await adminApi.deleteNavCategory(editingCategory.value.id)
          await adminApi.createNavPublicCategory({
            name: categoryData.name,
            level: 2,
            subject: currentSubject.subject_code,
            parent_id: firstCategoryId || 0,
            sort: categoryData.sort || 0,
            is_public: 1
          })
          ElMessage.success('已切换到公共题库')
        } else {
          // 从公共切换到非公共：先删除 public_categories，再创建 nav_categories
          const realId = String(editingCategory.value.id).replace('public_', '')
          await adminApi.deleteNavPublicCategory(realId)
          await adminApi.createNavCategory({
            name: categoryData.name,
            description: categoryData.description || '',
            page_path: categoryData.page_path || '',
            sort: categoryData.sort || 0,
            subject_id: selectedSubjectId.value
          })
          ElMessage.success('已切换到非公共题库')
        }
      } else {
        // 没有切换，只是更新
        if (newIsPublic) {
          const realId = String(editingCategory.value.id).replace('public_', '')
          // 使用 parentId 而不是 parent_id，确保字段名称一致
          const updateData = {
            name: categoryData.name,
            level: 2,
            sort: categoryData.sort || 0,
            subject: currentSubject.subject_code,
            is_public: 1,
            parentId: firstCategoryId || categoryData.parentId || 0
          }
          await adminApi.updateNavPublicCategory(realId, updateData)
        } else {
          await adminApi.updateNavCategory(editingCategory.value.id, categoryData)
        }
        ElMessage.success('更新成功')
      }
    } else {
      // 新建分类
      if (isPublic === 1) {
        await adminApi.createNavPublicCategory({
          name: categoryData.name,
          level: 2,
          subject: currentSubject.subject_code,
          parent_id: firstCategoryId,
          sort: categoryData.sort || 0,
          is_public: 1
        })
      } else {
        await adminApi.createNavCategory({
          name: categoryData.name,
          description: categoryData.description || '',
          page_path: categoryData.page_path || '',
          sort: categoryData.sort || 0,
          subject_id: selectedSubjectId.value
        })
      }
      ElMessage.success('创建成功')
    }
    categoryDialogVisible.value = false
    loadCategories(selectedSubjectId.value)
  } catch (error) {
    console.error('保存子项失败:', error)
    ElMessage.error('保存失败: ' + (error.response?.data?.message || error.message))
  }
}

const confirmDeleteCategory = (cat) => {
  // 检查是否有子分类
  if (cat.children && cat.children.length > 0) {
    ElMessageBox.confirm(
      `"${cat.name}" 下有 ${cat.children.length} 个子分类，将一并删除，确定继续吗？`,
      '级联删除确认',
      { confirmButtonText: '确定删除', cancelButtonText: '取消', type: 'warning' }
    ).then(async () => {
      try {
        if (cat.is_public) {
          const realId = String(cat.id).replace('public_', '')
          await adminApi.deleteNavPublicCategory(realId, { cascade: 'true' })
        } else {
          await adminApi.deleteNavCategory(cat.id)
        }
        ElMessage.success('已删除')
        loadCategories(selectedSubjectId.value)
      } catch (error) {
        console.error('删除子项失败:', error)
        ElMessage.error('删除失败: ' + (error.response?.data?.message || error.message))
      }
    })
    return
  }
  
  ElMessageBox.confirm(`确定要删除子项 "${cat.name}" 吗？`, '提示', {
    confirmButtonText: '确定',
    cancelButtonText: '取消',
    type: 'warning'
  }).then(async () => {
    try {
      if (cat.is_public) {
        // 公共题库分类的 ID 格式是 public_${id}，需要提取真实 ID
        const realId = String(cat.id).replace('public_', '')
        await adminApi.deleteNavPublicCategory(realId)
      } else {
        await adminApi.deleteNavCategory(cat.id)
      }
      ElMessage.success('已删除')
      loadCategories(selectedSubjectId.value)
    } catch (error) {
      console.error('删除子项失败:', error)
      ElMessage.error('删除失败: ' + (error.response?.data?.message || error.message))
    }
  })
}

// 子分类操作（三级分类）
const openSubCategoryModal = (parentCat, subCat = null) => {
  const parentRealId = String(parentCat.id).replace('public_', '')
  const currentSubject = subjects.value.find(s => s.id === selectedSubjectId.value)
  
  if (subCat) {
    // 编辑模式
    const realId = String(subCat.id).replace('public_', '')
    editingSubCategory.value = {
      id: realId,
      name: subCat.name,
      sort: subCat.sort || 0,
      parentId: parentRealId,
      parentName: parentCat.name,
      subject: currentSubject?.subject_code || ''
    }
  } else {
    // 新建模式
    editingSubCategory.value = {
      id: null,
      name: '',
      sort: 0,
      parentId: parentRealId,
      parentName: parentCat.name,
      subject: currentSubject?.subject_code || ''
    }
  }
  subCategoryDialogVisible.value = true
}

const saveSubCategory = async () => {
  if (!editingSubCategory.value.name) {
    ElMessage.warning('请输入名称')
    return
  }
  try {
    if (editingSubCategory.value.id) {
      // 更新三级分类
      await adminApi.updateNavPublicCategory(editingSubCategory.value.id, {
        name: editingSubCategory.value.name,
        sort: editingSubCategory.value.sort || 0,
        subject: editingSubCategory.value.subject
      })
      ElMessage.success('更新成功')
    } else {
      // 创建三级分类
      await adminApi.createNavPublicCategory({
        name: editingSubCategory.value.name,
        level: 3,
        parentId: editingSubCategory.value.parentId,
        subject: editingSubCategory.value.subject,
        sort: editingSubCategory.value.sort || 0,
        is_public: 1
      })
      ElMessage.success('创建成功')
    }
    subCategoryDialogVisible.value = false
    loadCategories(selectedSubjectId.value)
  } catch (error) {
    console.error('保存子分类失败:', error)
    ElMessage.error('保存失败: ' + (error.response?.data?.message || error.message))
  }
}

onMounted(() => {
  loadSubjects()
})
</script>

<style scoped>
.nav-manage {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.nav-layout {
  flex: 1;
  display: flex;
  background: #fff;
  border: 1px solid #e4e7ed;
  border-radius: 4px;
  overflow: hidden;
}

/* ========== 左侧科目 ========== */
.subject-sidebar {
  width: 280px;
  border-right: 1px solid #e4e7ed;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #fafbfc;
}

.section-header {
  padding: 12px 16px;
  border-bottom: 1px solid #e4e7ed;
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: #f5f7fa;
  flex-shrink: 0;
}

.section-header .title {
  font-weight: 600;
  font-size: 14px;
  color: #303133;
}

.section-header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* 批量操作栏 */
.batch-bar {
  padding: 8px 16px;
  background: #fdf6ec;
  border-bottom: 1px solid #f0d9b5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  color: #e6a23c;
}

.batch-checkbox {
  margin-right: 4px;
  flex-shrink: 0;
}

/* 书籍数量标签 */
.book-count-tag {
  margin-left: 4px;
}

.subject-list-scrollbar {
  flex: 1;
  overflow: hidden;
}

.list-item {
  padding: 10px 16px;
  border-bottom: 1px solid #f0f0f0;
  cursor: pointer;
  display: flex;
  justify-content: space-between;
  align-items: center;
  transition: background 0.15s;
}

.list-item:hover {
  background-color: #ecf5ff;
}

.list-item.active {
  background-color: #e1f0ff;
  border-right: 3px solid #409eff;
}

.item-content {
  flex: 1;
  min-width: 0;
}

.item-name {
  font-weight: 500;
  color: #303133;
  font-size: 14px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.item-desc {
  font-size: 12px;
  color: #909399;
  margin-top: 2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.item-actions {
  display: flex;
  gap: 2px;
  flex-shrink: 0;
}

/* ========== 右侧分类 ========== */
.category-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.category-list-scrollbar {
  flex: 1;
  overflow: hidden;
}

.empty-tip {
  padding: 40px 0;
  text-align: center;
  color: #909399;
  font-size: 14px;
}

/* --- 分类行 --- */
.cat-group {
  border-bottom: 1px solid #f0f0f0;
}

.cat-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0 16px;
  min-height: 44px;
  transition: background 0.15s;
}

.cat-row:hover {
  background: #f5f7fa;
}

.cat-row-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
}

.cat-row-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

/* 二级分类行 */
.cat-level-2 {
  background: #fff;
  border-left: 3px solid #409eff;
}

.cat-level-2.is-public {
  border-left-color: #e6a23c;
}

.cat-level-2 .cat-name {
  font-weight: 600;
  font-size: 14px;
  color: #303133;
}

/* 展开/收起图标 */
.expand-icon {
  cursor: pointer;
  color: #909399;
  font-size: 14px;
  transition: color 0.15s;
  flex-shrink: 0;
}

.expand-icon:hover {
  color: #409eff;
}

.expand-placeholder {
  width: 14px;
  flex-shrink: 0;
}

/* 三级子分类容器 */
.cat-children {
  background: #f9fafb;
  border-left: 3px solid transparent;
}

/* 三级分类行 */
.cat-level-3 {
  padding-left: 48px;
  position: relative;
}

.cat-level-3 .cat-name {
  font-weight: 400;
  font-size: 13px;
  color: #606266;
}

/* 树形连接线 */
.tree-line {
  position: relative;
  width: 20px;
  height: 20px;
  flex-shrink: 0;
}

.tree-line::before {
  content: '';
  position: absolute;
  left: 0;
  top: 50%;
  width: 16px;
  height: 1px;
  background: #c0c4cc;
}

.tree-line::after {
  content: '';
  position: absolute;
  left: 0;
  top: -22px;
  width: 1px;
  height: calc(50% + 22px);
  background: #c0c4cc;
}

.cat-level-3:last-child .tree-line::after {
  height: 50%;
}

/* 元数据文字 */
.cat-meta {
  font-size: 12px;
  color: #909399;
  white-space: nowrap;
}

/* ========== 通用工具 ========== */
.ml-5 { margin-left: 5px; }
.ml-10 { margin-left: 10px; }
.text-gray { color: #999; font-size: 12px; }
.field-hint { font-size: 12px; color: #999; margin-top: 4px; }
</style>
