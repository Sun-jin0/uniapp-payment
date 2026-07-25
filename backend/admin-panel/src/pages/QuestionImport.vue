<template>
  <div class="question-import">
    <!-- 方法选择 -->
    <div v-if="!selectedMethod" class="method-selector">
      <el-page-header @back="goBack" content="题目导入" />
      <div class="method-cards">
        <div class="method-card" @click="selectedMethod = 'simple'">
          <div class="method-icon">📝</div>
          <div class="method-title">简单导入</div>
          <div class="method-desc">仅上传题干、选项、答案、解析等必要信息，导入后再配置科目、章节等</div>
          <div class="method-tag">推荐 · 最简单</div>
        </div>
        <div class="method-card" @click="selectedMethod = 'excel'">
          <div class="method-icon">📊</div>
          <div class="method-title">完整Excel导入</div>
          <div class="method-desc">Excel中包含题库、分类、章节等完整信息，一次导入全部配置好</div>
          <div class="method-tag">功能最全</div>
        </div>
        <div class="method-card" @click="selectedMethod = 'json'">
          <div class="method-icon">📋</div>
          <div class="method-title">JSON批量导入</div>
          <div class="method-desc">上传JSON格式数据文件，支持题目、答案、结构化文件的批量导入</div>
          <div class="method-tag">高级</div>
        </div>
      </div>
    </div>

    <!-- ============ 简单导入 ============ -->
    <div v-if="selectedMethod === 'simple'" class="import-content">
      <el-page-header @back="resetMethod" content="简单导入">
        <template #extra>
          <el-button type="info" @click="downloadSimpleTemplate">
            <el-icon><Download /></el-icon> 下载模板
          </el-button>
        </template>
      </el-page-header>

      <!-- 步骤1: 上传Excel -->
      <el-card class="mb-15 mt-20">
        <template #header><span class="card-title">1. 上传题目</span></template>
        <el-upload
          class="upload-dragger"
          drag
          action="#"
          :auto-upload="false"
          :on-change="handleSimpleFileChange"
          :on-remove="handleSimpleFileRemove"
          accept=".xlsx,.xls"
          :limit="1"
        >
          <el-icon class="el-icon--upload"><upload-filled /></el-icon>
          <div class="el-upload__text">
            将 Excel 文件拖到此处，或 <em>点击上传</em>
          </div>
          <template #tip>
            <div class="el-upload__tip">
              只需包含：题目类型、题目内容、选项、正确答案、解析等必要字段
            </div>
          </template>
        </el-upload>

        <div v-if="simpleFile" class="mt-10">
          <el-button type="primary" size="large" :loading="simpleImporting" @click="startSimpleImport">
            开始导入
          </el-button>
        </div>
      </el-card>

      <!-- 简单导入结果 -->
      <el-card v-if="simpleResult" class="mb-15">
        <template #header><span class="card-title">导入结果</span></template>
        <el-result :icon="simpleResult.insertedCount > 0 ? 'success' : 'warning'" :title="simpleResult.insertedCount > 0 ? '题目导入成功' : '导入失败'">
          <template #extra>
            <el-descriptions :column="2" border>
              <el-descriptions-item label="总行数">{{ simpleResult.totalRows }}</el-descriptions-item>
              <el-descriptions-item label="成功导入">{{ simpleResult.insertedCount }}</el-descriptions-item>
              <el-descriptions-item label="跳过行数">{{ simpleResult.skippedCount }}</el-descriptions-item>
              <el-descriptions-item label="题库ID">{{ simpleResult.bookId }}</el-descriptions-item>
            </el-descriptions>
            <div v-if="simpleResult.errors?.length" class="mt-10">
              <el-alert type="warning" :closable="false">
                <template #title>部分题目导入出错：</template>
                <ul>
                  <li v-for="(err, idx) in simpleResult.errors" :key="idx">{{ err }}</li>
                </ul>
              </el-alert>
            </div>
            <div class="mt-15">
              <el-button type="success" @click="showConfigureDialog = true">
                配置科目和章节
              </el-button>
              <el-button @click="resetSimpleImport">继续导入</el-button>
            </div>
          </template>
        </el-result>
      </el-card>

      <!-- 配置对话框 -->
      <el-dialog v-model="showConfigureDialog" title="配置题库" width="700px" :close-on-click-modal="false">
        <el-form :model="configureForm" label-width="100px">
          <el-form-item label="题库名称" required>
            <el-input v-model="configureForm.bookTitle" placeholder="输入题库名称" />
          </el-form-item>
          <el-form-item label="题库类型">
            <el-select v-model="configureForm.bookType" style="width: 200px">
              <el-option label="题库" value="book" />
              <el-option label="试卷" value="exam" />
              <el-option label="知识卡" value="knowledge_card" />
            </el-select>
          </el-form-item>
          <el-form-item label="一级分类" required>
            <el-input v-model="configureForm.firstCategory" placeholder="如：考研政治、考研数学、医学" />
          </el-form-item>
          <el-form-item label="二级分类">
            <el-input v-model="configureForm.secondCategory" placeholder="如：习题册" />
          </el-form-item>
          <el-form-item label="三级分类">
            <el-input v-model="configureForm.thirdCategory" placeholder="如：肖系列" />
          </el-form-item>

          <el-divider>章节配置</el-divider>

          <!-- 章节列表 -->
          <div v-for="(ch, idx) in configureForm.chapters" :key="idx" class="chapter-row">
            <el-input v-model="ch.name" :placeholder="`章节名称 (第${idx + 1}级)`" style="width: 200px" />
            <el-select v-model="ch.level" style="width: 100px">
              <el-option label="一级" :value="1" />
              <el-option label="二级" :value="2" />
              <el-option label="三级" :value="3" />
            </el-select>
            <el-select v-model="ch.parentId" placeholder="父章节" clearable style="width: 150px" :disabled="ch.level === 1">
              <el-option v-for="(p, pidx) in configureForm.chapters.filter(c => c.level < ch.level)" :key="pidx" :label="p.name" :value="p.tempId" />
            </el-select>
            <el-button type="danger" link @click="configureForm.chapters.splice(idx, 1)">
              <el-icon><Delete /></el-icon>
            </el-button>
          </div>
          <el-button type="primary" link @click="addChapter">
            <el-icon><Plus /></el-icon> 添加章节
          </el-button>

          <el-divider>题目分配</el-divider>

          <el-form-item label="题目分配">
            <el-checkbox v-model="configureForm.assignAll">将所有题目分配到指定章节</el-checkbox>
          </el-form-item>
          <el-form-item v-if="configureForm.assignAll" label="目标章节">
            <el-select v-model="configureForm.assignToChapterId" placeholder="选择章节" style="width: 300px">
              <el-option v-for="ch in configureForm.chapters" :key="ch.tempId" :label="ch.name" :value="ch.tempId" />
            </el-select>
          </el-form-item>
        </el-form>
        <template #footer>
          <el-button @click="showConfigureDialog = false">取消</el-button>
          <el-button type="primary" :loading="configuring" @click="submitConfigure">确认配置</el-button>
        </template>
      </el-dialog>
    </div>

    <!-- ============ 完整Excel导入 ============ -->
    <div v-if="selectedMethod === 'excel'" class="import-content">
      <el-page-header @back="resetMethod" content="完整Excel导入">
        <template #extra>
          <el-button type="info" @click="downloadTemplate">
            <el-icon><Download /></el-icon> 下载模板
          </el-button>
        </template>
      </el-page-header>

      <div class="excel-import-content mt-20">
        <!-- 步骤1: 选择题库 -->
        <el-card class="mb-15">
          <template #header><span class="card-title">1. 选择目标题库</span></template>
          <el-form :model="excelForm" label-width="100px">
            <el-form-item label="导入方式">
              <el-radio-group v-model="excelForm.importMode">
                <el-radio value="existing">导入到已有题库</el-radio>
                <el-radio value="new">创建新题库</el-radio>
              </el-radio-group>
            </el-form-item>

            <template v-if="excelForm.importMode === 'existing'">
              <el-form-item label="选择题库" required>
                <el-select v-model="excelForm.bookId" placeholder="请选择题库" filterable style="width: 400px">
                  <el-option v-for="book in publicBooks" :key="book.id" :label="book.title" :value="book.id" />
                </el-select>
              </el-form-item>
            </template>

            <template v-if="excelForm.importMode === 'new'">
              <el-form-item label="题库名称" required>
                <el-input v-model="excelForm.bookTitle" placeholder="输入新题库名称" style="width: 400px" />
              </el-form-item>
              <el-form-item label="题库类型">
                <el-select v-model="excelForm.bookType" style="width: 200px">
                  <el-option label="题库" value="book" />
                  <el-option label="试卷" value="exam" />
                  <el-option label="知识卡" value="knowledge_card" />
                </el-select>
              </el-form-item>
              <el-form-item label="一级分类">
                <el-input v-model="excelForm.firstCategory" placeholder="如：考研政治" style="width: 300px" />
              </el-form-item>
              <el-form-item label="二级分类">
                <el-input v-model="excelForm.secondCategory" placeholder="如：选择题" style="width: 300px" />
              </el-form-item>
              <el-form-item label="三级分类">
                <el-input v-model="excelForm.thirdCategory" placeholder="如：肖系列" style="width: 300px" />
              </el-form-item>
            </template>
          </el-form>
        </el-card>

        <!-- 步骤2: 上传Excel -->
        <el-card class="mb-15">
          <template #header><span class="card-title">2. 上传Excel文件</span></template>
          <el-upload
            class="upload-dragger"
            drag
            action="#"
            :auto-upload="false"
            :on-change="handleExcelChange"
            :on-remove="handleExcelRemove"
            accept=".xlsx,.xls"
            :limit="1"
          >
            <el-icon class="el-icon--upload"><upload-filled /></el-icon>
            <div class="el-upload__text">
              将 Excel 文件拖到此处，或 <em>点击上传</em>
            </div>
            <template #tip>
              <div class="el-upload__tip">
                支持 .xlsx 和 .xls 格式，文件大小不超过50MB
              </div>
            </template>
          </el-upload>

          <div v-if="excelFile" class="mt-10">
            <el-button type="primary" @click="previewExcel" :loading="previewing">
              预览数据
            </el-button>
          </div>
        </el-card>

        <!-- 步骤3: 预览 -->
        <el-card v-if="excelPreview" class="mb-15">
          <template #header><span class="card-title">3. 数据预览</span></template>
          <el-descriptions :column="2" border>
            <el-descriptions-item label="总行数">{{ excelPreview.totalRows }}</el-descriptions-item>
            <el-descriptions-item label="包含图片">{{ excelPreview.hasImages ? '是（将上传到OSS）' : '否' }}</el-descriptions-item>
          </el-descriptions>

          <div class="mt-10">
            <strong>题目类型分布：</strong>
            <el-tag v-for="(count, type) in excelPreview.typeCount" :key="type" class="mr-10 mt-5">
              {{ type }}: {{ count }}题
            </el-tag>
          </div>

          <el-table :data="excelPreview.preview" border stripe class="mt-10" size="small">
            <el-table-column prop="type" label="类型" width="80" />
            <el-table-column prop="title" label="题目" min-width="300" show-overflow-tooltip />
            <el-table-column prop="answer" label="答案" width="80" />
            <el-table-column prop="hasImage" label="图片" width="60" align="center">
              <template #default="{ row }">
                {{ row.hasImage ? '是' : '-' }}
              </template>
            </el-table-column>
          </el-table>

          <div class="mt-15">
            <el-button type="success" size="large" :loading="excelImporting" @click="startExcelImport">
              确认导入 ({{ excelPreview.totalRows }}题)
            </el-button>
          </div>
        </el-card>

        <!-- 导入结果 -->
        <el-card v-if="importResult" class="mb-15">
          <template #header><span class="card-title">导入结果</span></template>
          <el-result :icon="importResult.errors?.length > 0 ? 'warning' : 'success'" :title="importResult.insertedCount > 0 ? '导入完成' : '导入失败'">
            <template #extra>
              <el-descriptions :column="2" border>
                <el-descriptions-item label="总行数">{{ importResult.totalRows }}</el-descriptions-item>
                <el-descriptions-item label="成功导入">{{ importResult.insertedCount }}</el-descriptions-item>
                <el-descriptions-item label="跳过行数">{{ importResult.skippedCount }}</el-descriptions-item>
                <el-descriptions-item label="图片上传">{{ importResult.imagesUploaded }}张</el-descriptions-item>
                <el-descriptions-item label="题库ID">{{ importResult.bookId }}</el-descriptions-item>
              </el-descriptions>
              <div v-if="importResult.errors?.length" class="mt-10">
                <el-alert type="warning" :closable="false">
                  <template #title>部分题目导入出错：</template>
                  <ul>
                    <li v-for="(err, idx) in importResult.errors" :key="idx">{{ err }}</li>
                  </ul>
                </el-alert>
              </div>
            </template>
          </el-result>
        </el-card>
      </div>
    </div>

    <!-- ============ JSON批量导入 ============ -->
    <div v-if="selectedMethod === 'json'" class="import-content">
      <el-page-header @back="resetMethod" content="JSON批量导入">
        <template #extra>
          <div class="header-actions">
            <el-select v-model="targetSubject" placeholder="选择目标科目" class="mr-10" style="width: 150px">
              <el-option label="西医综合" value="med" />
              <el-option label="数学" value="math" />
              <el-option label="政治" value="politics" />
              <el-option label="公共课" value="public" />
              <el-option label="计算机" value="computer" />
            </el-select>
            <el-button type="primary" :loading="importing" :disabled="selectedCount === 0" @click="importSelected">
              确认批量导入 ({{ selectedCount }})
            </el-button>
          </div>
        </template>
      </el-page-header>

      <div class="upload-area mt-20">
        <el-upload
          class="upload-dragger"
          drag
          action="#"
          multiple
          :auto-upload="false"
          :on-change="handleFileChange"
          accept=".json"
        >
          <el-icon class="el-icon--upload"><upload-filled /></el-icon>
          <div class="el-upload__text">
            将 JSON 文件拖到此处，或 <em>点击上传</em>
          </div>
          <template #tip>
            <div class="el-upload__tip">
              支持导入书籍、题目、答案及结构化 JSON 文件
            </div>
          </template>
        </el-upload>
      </div>

      <div class="file-list-header mt-20" v-if="files.length > 0">
        <div class="title">待处理文件 ({{ files.length }})</div>
        <el-checkbox :model-value="isAllSelected" :indeterminate="isIndeterminate" @change="toggleSelectAll">全选</el-checkbox>
      </div>

      <el-table v-if="files.length > 0" :data="files" border stripe class="mt-10">
        <el-table-column width="50" align="center">
          <template #default="{ row }">
            <el-checkbox v-model="row.selected" :disabled="row.status === 'success' || row.status === 'processing'" />
          </template>
        </el-table-column>
        <el-table-column prop="filename" label="文件名" min-width="200" />
        <el-table-column prop="size" label="大小" width="120" align="center" />
        <el-table-column label="识别类型" width="120" align="center">
          <template #default="{ row }">
            <el-tag :type="getFileTypeTag(row.type)">{{ getFileTypeText(row.type) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="150" align="center">
          <template #default="{ row }">
            <el-tag :type="getStatusTagType(row.status)">
              {{ getStatusText(row.status, row.errorMsg) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="120" align="center">
          <template #default="{ row, $index }">
            <el-button 
              link 
              type="primary" 
              :disabled="row.status === 'success' || row.status === 'processing'"
              @click="importSingleFile(row)"
            >
              导入
            </el-button>
            <el-button 
              link 
              type="danger" 
              @click="removeFile($index)"
              :disabled="row.status === 'processing'"
            >
              移除
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <div v-else class="empty-state mt-20">
        <el-empty description="暂无待导入文件，请点击上方区域上传" />
      </div>
    </div>

    <!-- 导入进度对话框 -->
    <el-dialog
      v-model="importing"
      title="正在导入数据"
      width="400px"
      :close-on-click-modal="false"
      :close-on-press-escape="false"
      :show-close="false"
    >
      <div class="progress-content">
        <div class="current-file">{{ currentFileName }}</div>
        <el-progress :percentage="progress" status="success" />
        <div class="stats mt-10">
          已完成: {{ currentIndex }} / {{ totalFiles }}
        </div>
      </div>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { adminApi, publicApi } from '@/api'
import { ElMessage, ElMessageBox } from 'element-plus'
import { UploadFilled, Download, Delete, Plus } from '@element-plus/icons-vue'

const router = useRouter()

// ============ 方法选择 ============
const selectedMethod = ref(null)
const resetMethod = () => { selectedMethod.value = null }
const goBack = () => router.back()

// ============ 简单导入 ============
const simpleFile = ref(null)
const simpleImporting = ref(false)
const simpleResult = ref(null)
const showConfigureDialog = ref(false)
const configuring = ref(false)
const chapterTempIdCounter = ref(1)

const configureForm = ref({
  bookTitle: '',
  bookType: 'book',
  firstCategory: '',
  secondCategory: '',
  thirdCategory: '',
  chapters: [],
  assignAll: false,
  assignToChapterId: ''
})

const handleSimpleFileChange = (file) => {
  const ext = file.name.toLowerCase()
  if (!ext.endsWith('.xlsx') && !ext.endsWith('.xls')) {
    ElMessage.error('只支持 .xlsx 和 .xls 格式')
    return false
  }
  simpleFile.value = file.raw
  simpleResult.value = null
}

const handleSimpleFileRemove = () => {
  simpleFile.value = null
}

const startSimpleImport = async () => {
  if (!simpleFile.value) {
    ElMessage.warning('请先上传Excel文件')
    return
  }

  simpleImporting.value = true
  try {
    const formData = new FormData()
    formData.append('file', simpleFile.value)

    const res = await publicApi.simpleImport(formData)
    if (res.code === 0) {
      simpleResult.value = res.data
      // 预填配置表单
      configureForm.value.bookTitle = res.data.bookName || ''
      ElMessage.success(`导入成功！共导入 ${res.data.insertedCount} 题`)
    } else {
      ElMessage.error(res.message || '导入失败')
    }
  } catch (error) {
    ElMessage.error('导入失败: ' + (error.response?.data?.message || error.message))
  } finally {
    simpleImporting.value = false
  }
}

const resetSimpleImport = () => {
  simpleFile.value = null
  simpleResult.value = null
}

const addChapter = () => {
  configureForm.value.chapters.push({
    tempId: `ch_${chapterTempIdCounter.value++}`,
    name: '',
    level: configureForm.value.chapters.length === 0 ? 1 : 2,
    parentId: '',
    sortOrder: configureForm.value.chapters.length,
    questionIds: []
  })
}

const submitConfigure = async () => {
  if (!simpleResult.value?.bookId) {
    ElMessage.error('请先完成题目导入')
    return
  }
  if (!configureForm.value.bookTitle) {
    ElMessage.warning('请输入题库名称')
    return
  }
  if (!configureForm.value.firstCategory) {
    ElMessage.warning('请输入一级分类')
    return
  }

  configuring.value = true
  try {
    const res = await publicApi.configureBook({
      bookId: simpleResult.value.bookId,
      bookTitle: configureForm.value.bookTitle,
      bookType: configureForm.value.bookType,
      firstCategory: configureForm.value.firstCategory,
      secondCategory: configureForm.value.secondCategory,
      thirdCategory: configureForm.value.thirdCategory,
      chapters: configureForm.value.chapters.filter(ch => ch.name),
      assignAll: configureForm.value.assignAll,
      assignToChapterId: configureForm.value.assignToChapterId
    })

    if (res.code === 0) {
      ElMessage.success('题库配置完成')
      showConfigureDialog.value = false
      simpleResult.value = null
      configureForm.value = {
        bookTitle: '', bookType: 'book',
        firstCategory: '', secondCategory: '', thirdCategory: '',
        chapters: [], assignAll: false, assignToChapterId: ''
      }
    } else {
      ElMessage.error(res.message || '配置失败')
    }
  } catch (error) {
    ElMessage.error('配置失败: ' + (error.response?.data?.message || error.message))
  } finally {
    configuring.value = false
  }
}

const downloadSimpleTemplate = () => {
  const token = localStorage.getItem('admin_token')
  const url = `/api/admin/question-bank/simple-import-template?token=${token}`
  window.open(url, '_blank')
}

// ============ 完整Excel导入 ============
const excelFile = ref(null)
const excelForm = ref({
  importMode: 'existing',
  bookId: null,
  bookTitle: '',
  bookType: 'book',
  firstCategory: '',
  secondCategory: '',
  thirdCategory: ''
})
const publicBooks = ref([])
const previewing = ref(false)
const excelPreview = ref(null)
const excelImporting = ref(false)
const importResult = ref(null)

const handleExcelChange = (file) => {
  const ext = file.name.toLowerCase()
  if (!ext.endsWith('.xlsx') && !ext.endsWith('.xls')) {
    ElMessage.error('只支持 .xlsx 和 .xls 格式')
    return false
  }
  excelFile.value = file.raw
  excelPreview.value = null
  importResult.value = null
}

const handleExcelRemove = () => {
  excelFile.value = null
  excelPreview.value = null
}

const previewExcel = async () => {
  if (!excelFile.value) {
    ElMessage.warning('请先上传Excel文件')
    return
  }
  previewing.value = true
  try {
    const formData = new FormData()
    formData.append('file', excelFile.value)
    const res = await publicApi.previewExcelImport(formData)
    if (res.code === 0) {
      excelPreview.value = res.data
      ElMessage.success(`预览成功，共 ${res.data.totalRows} 行数据`)
    } else {
      ElMessage.error(res.message || '预览失败')
    }
  } catch (error) {
    ElMessage.error('预览失败: ' + (error.response?.data?.message || error.message))
  } finally {
    previewing.value = false
  }
}

const startExcelImport = async () => {
  if (excelForm.value.importMode === 'existing' && !excelForm.value.bookId) {
    ElMessage.warning('请选择目标题库')
    return
  }
  if (excelForm.value.importMode === 'new' && !excelForm.value.bookTitle) {
    ElMessage.warning('请输入新题库名称')
    return
  }
  if (!excelFile.value) {
    ElMessage.warning('请先上传Excel文件')
    return
  }

  await ElMessageBox.confirm(
    `确认导入 ${excelPreview.value?.totalRows || '?'} 题到${excelForm.value.importMode === 'existing' ? '已选题库' : '新题库'}？`,
    '确认导入',
    { type: 'warning' }
  )

  excelImporting.value = true
  importResult.value = null
  try {
    const formData = new FormData()
    formData.append('file', excelFile.value)
    
    if (excelForm.value.importMode === 'existing') {
      formData.append('bookId', excelForm.value.bookId)
    } else {
      formData.append('bookTitle', excelForm.value.bookTitle)
      formData.append('bookType', excelForm.value.bookType)
      formData.append('subject', 'public')
      if (excelForm.value.firstCategory) formData.append('firstCategory', excelForm.value.firstCategory)
      if (excelForm.value.secondCategory) formData.append('secondCategory', excelForm.value.secondCategory)
      if (excelForm.value.thirdCategory) formData.append('thirdCategory', excelForm.value.thirdCategory)
    }

    const res = await publicApi.importFromExcel(formData)

    if (res.code === 0) {
      importResult.value = res.data
      if (res.data.insertedCount > 0) {
        ElMessage.success(`导入成功！共导入 ${res.data.insertedCount} 题`)
      }
    } else {
      ElMessage.error(res.message || '导入失败')
    }
  } catch (error) {
    ElMessage.error('导入失败: ' + (error.response?.data?.message || error.message))
  } finally {
    excelImporting.value = false
  }
}

const downloadTemplate = () => {
  const token = localStorage.getItem('admin_token')
  const url = `/api/admin/question-bank/excel-template?token=${token}`
  window.open(url, '_blank')
}

const loadPublicBooks = async () => {
  try {
    const res = await adminApi.getBooks({ pageSize: 500 })
    publicBooks.value = res.data?.list || res.data || []
  } catch (error) {
    console.error('加载题库列表失败:', error)
  }
}

// ============ JSON批量导入 ============
const targetSubject = ref('med')
const files = ref([])
const importing = ref(false)
const currentIndex = ref(0)
const progress = ref(0)
const currentFileName = ref('')

const selectedCount = computed(() => files.value.filter(f => f.selected).length)
const totalFiles = computed(() => selectedCount.value)
const isAllSelected = computed(() => files.value.length > 0 && files.value.every(f => f.selected || f.status === 'success'))
const isIndeterminate = computed(() => {
  const selected = files.value.filter(f => f.selected).length
  return selected > 0 && selected < files.value.length
})

const handleFileChange = (file) => {
  const isJson = file.raw.type === 'application/json' || file.name.endsWith('.json')
  if (!isJson) {
    ElMessage.error('只能上传 JSON 文件')
    return
  }

  let type = 'unknown'
  const name = file.name.toLowerCase()
  if (name.includes('question')) type = 'questions'
  else if (name.includes('answer')) type = 'answers'
  else if (name.includes('book')) type = 'book'
  else if (name.includes('struct')) type = 'structure'

  files.value.push({
    raw: file.raw,
    filename: file.name,
    size: (file.size / 1024).toFixed(2) + ' KB',
    status: 'pending',
    selected: true,
    type,
    errorMsg: ''
  })
}

const getFileTypeTag = (type) => {
  const map = { questions: 'primary', answers: 'success', book: 'warning', structure: 'info', unknown: '' }
  return map[type] || ''
}

const getFileTypeText = (type) => {
  const map = { questions: '题目数据', answers: '答案数据', book: '书籍信息', structure: '章节结构', unknown: '未知' }
  return map[type] || '未知'
}

const getStatusTagType = (status) => {
  const map = { pending: 'info', processing: 'warning', success: 'success', error: 'danger' }
  return map[status] || 'info'
}

const getStatusText = (status, errorMsg) => {
  const map = { pending: '等待导入', processing: '正在导入...', success: '导入成功', error: errorMsg || '导入失败' }
  return map[status] || '未知'
}

const toggleSelectAll = (val) => {
  files.value.forEach(f => {
    if (f.status !== 'success' && f.status !== 'processing') f.selected = val
  })
}

const removeFile = (index) => {
  files.value.splice(index, 1)
}

const importSingleFile = async (file) => {
  file.status = 'processing'
  try {
    const reader = new FileReader()
    const content = await new Promise((resolve, reject) => {
      reader.onload = (e) => resolve(JSON.parse(e.target.result))
      reader.onerror = reject
      reader.readAsText(file.raw)
    })

    const res = await adminApi.importQuestions(targetSubject.value, {
      type: file.type,
      data: content
    })

    if (res.code === 0) {
      file.status = 'success'
      ElMessage.success(`${file.filename} 导入成功`)
    } else {
      file.status = 'error'
      file.errorMsg = res.msg
    }
  } catch (error) {
    file.status = 'error'
    file.errorMsg = error.message
    ElMessage.error(`${file.filename} 导入失败: ${error.message}`)
  }
}

const importSelected = async () => {
  const selectedFiles = files.value.filter(f => f.selected && f.status !== 'success')
  if (selectedFiles.length === 0) return

  importing.value = true
  currentIndex.value = 0
  
  for (const file of selectedFiles) {
    currentFileName.value = file.filename
    await importSingleFile(file)
    currentIndex.value++
    progress.value = Math.round((currentIndex.value / totalFiles.value) * 100)
  }
  
  importing.value = false
  ElMessage.success('批量导入完成')
}

onMounted(() => {
  loadPublicBooks()
})
</script>

<style scoped>
.question-import {
  padding: 20px;
}

/* 方法选择器 */
.method-selector {
  max-width: 900px;
  margin: 0 auto;
}

.method-cards {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 20px;
  margin-top: 30px;
}

.method-card {
  border: 2px solid #e4e7ed;
  border-radius: 12px;
  padding: 30px 24px;
  cursor: pointer;
  transition: all 0.3s ease;
  text-align: center;
  background: #fff;
}

.method-card:hover {
  border-color: #409eff;
  box-shadow: 0 4px 16px rgba(64, 158, 255, 0.15);
  transform: translateY(-2px);
}

.method-icon {
  font-size: 40px;
  margin-bottom: 12px;
}

.method-title {
  font-size: 18px;
  font-weight: bold;
  margin-bottom: 10px;
  color: #303133;
}

.method-desc {
  font-size: 13px;
  color: #909399;
  line-height: 1.6;
  margin-bottom: 15px;
}

.method-tag {
  display: inline-block;
  padding: 3px 12px;
  border-radius: 20px;
  font-size: 12px;
  background: #ecf5ff;
  color: #409eff;
}

.method-card:first-child .method-tag {
  background: #f0f9eb;
  color: #67c23a;
}

/* 导入内容 */
.import-content {
  max-width: 900px;
  margin: 0 auto;
}

/* 章节配置 */
.chapter-row {
  display: flex;
  gap: 10px;
  align-items: center;
  margin-bottom: 10px;
}

/* 通用工具 */
.upload-area {
  max-width: 800px;
  margin: 0 auto;
}

.file-list-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 0;
}

.title {
  font-size: 16px;
  font-weight: bold;
}

.mt-20 { margin-top: 20px; }
.mt-15 { margin-top: 15px; }
.mt-10 { margin-top: 10px; }
.mt-5 { margin-top: 5px; }
.mr-10 { margin-right: 10px; }
.mb-15 { margin-bottom: 15px; }

.progress-content {
  text-align: center;
  padding: 20px 0;
}

.current-file {
  margin-bottom: 15px;
  font-size: 14px;
  color: #606266;
}

.card-title {
  font-weight: bold;
  font-size: 15px;
}

.excel-import-content {
  max-width: 900px;
  margin: 0 auto;
}

.header-actions {
  display: flex;
  align-items: center;
}
</style>
