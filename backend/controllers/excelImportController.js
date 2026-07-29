const xlsx = require('xlsx');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const pool = require('../config/mysql');
const PublicQuestion = require('../models/PublicQuestion');
const PublicBook = require('../models/PublicBook');
const PublicCategory = require('../models/PublicCategory');
const { uploadBufferToOSS } = require('../utils/ossUpload');

/**
 * 生成不重复的长ID，使用 UUID 去掉横线，转为数字前缀 + UUID
 */
function generateQuestionId() {
  // 使用时间戳 + 随机数生成一个长整型ID，避免与现有数字ID冲突
  const prefix = 900000; // 前缀900xxx，与现有的73xxx-74xxx区分
  const timestamp = Date.now() % 100000000; // 取后8位
  const random = Math.floor(Math.random() * 10000);
  return prefix * 1000000000000 + timestamp * 10000 + random;
}

/**
 * 从HTML内容中提取图片并上传到OSS
 */
async function processImagesInContent(content) {
  if (!content || typeof content !== 'string') return content;
  
  const imgRegex = /<img[^>]+src\s*=\s*["']([^"']+)["'][^>]*>/gi;
  let result = content;
  const matches = [...content.matchAll(imgRegex)];
  
  for (const match of matches) {
    const imgTag = match[0];
    const src = match[1];
    
    // 已经是http链接的跳过
    if (src.startsWith('http://') || src.startsWith('https://')) continue;
    
    try {
      // 读取本地图片文件
      if (fs.existsSync(src)) {
        const buffer = fs.readFileSync(src);
        const ext = path.extname(src) || '.png';
        const ossKey = `questions/${Date.now()}-${Math.random().toString(36).substr(2, 8)}${ext}`;
        const contentType = getContentType(ext);
        const ossUrl = await uploadBufferToOSS(buffer, ossKey, contentType);
        result = result.replace(src, ossUrl);
      }
    } catch (err) {
      console.warn(`图片上传失败: ${src}`, err.message);
    }
  }
  
  return result;
}

function getContentType(ext) {
  const map = {
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
    '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp'
  };
  return map[ext.toLowerCase()] || 'application/octet-stream';
}

/**
 * 解析Excel中的选项
 * 支持格式: "A.xxx\nB.xxx" 或 JSON数组
 */
function parseOptions(optionsStr) {
  if (!optionsStr) return null;
  
  // 已经是JSON数组
  if (typeof optionsStr === 'object' && Array.isArray(optionsStr)) return optionsStr;
  
  const str = String(optionsStr).trim();
  
  try {
    const parsed = JSON.parse(str);
    if (Array.isArray(parsed)) return parsed;
  } catch (e) {}
  
  // 按换行或 A. B. 格式分割
  const optionRegex = /([A-Z])[.、．]\s*(.*)/g;
  const options = [];
  let match;
  while ((match = optionRegex.exec(str)) !== null) {
    options.push(match[2].trim());
  }
  
  if (options.length > 0) return options;
  
  // 按换行分割
  const lines = str.split(/[\n\r]+/).map(l => l.trim()).filter(Boolean);
  if (lines.length > 0) return lines;
  
  return null;
}

/**
 * Excel导入接口
 * POST /admin/question-bank/import-excel
 * 
 * Excel列名映射:
 * - 题目类型* (必填): 单选/多选/判断/知识卡/填空
 * - 题目内容* (必填): 题干
 * - 选项A / 选项B / 选项C / 选项D / 选项E / 选项F: 选项内容
 * - 正确答案* (必填): 如 A / AB / 对 / 错
 * - 解析: 解析内容
 * - 难度: 1-5
 * - 口诀/记忆技巧: 助记
 * - 图片路径: 题目图片（本地路径或URL，会自动上传OSS）
 * - 音频路径: 题目音频
 * - 题目来源: 如 "真题"/"模拟题"
 * - 年份: 如 "2024"
 * - 编号: 题号
 * 
 * 额外参数（通过form-data或query传入）:
 * - bookId: 目标题库ID（已有题库）
 * - bookTitle: 新题库名称（创建新题库）
 * - subject: 科目 (public/med/math/politics/computer)
 * - bookType: 题库类型 (book/exam/knowledge_card)
 * - firstCategory: 一级分类
 * - secondCategory: 二级分类  
 * - thirdCategory: 三级分类
 */
exports.importFromExcel = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ code: 1, message: '请上传Excel文件' });
    }

    const { 
      bookId, bookTitle, subject, bookType = 'book',
      firstCategory, secondCategory, thirdCategory 
    } = req.body;

    // 解析Excel
    const workbook = xlsx.readFile(req.file.path);
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const rows = xlsx.utils.sheet_to_json(worksheet, { defval: '' });

    if (!rows.length) {
      return res.status(400).json({ code: 1, message: 'Excel文件为空' });
    }

    // 确定目标题库
    let targetBookId = bookId ? parseInt(bookId) : null;

    // 检查Excel中是否有题库标题列
    const firstRow = rows[0] || {};
    const excelBookTitle = col(firstRow, ['题库标题', 'book_title', 'bookTitle']);
    const excelBookType = col(firstRow, ['题库类型', 'book_type', 'bookType']);
    const excelBookDesc = col(firstRow, ['题库描述', 'book_description', 'bookDescription', 'description']);
    const excelBookIcon = col(firstRow, ['题库图标', 'book_icon', 'pic_url']);
    const excelBookTips = col(firstRow, ['题库提示', 'book_tips', 'tips']);
    const excelTime = col(firstRow, ['考试时长(分)', 'time', 'exam_time']);
    const excelPass = col(firstRow, ['及格分数', 'pass', 'pass_score']);
    const excelRScore = col(firstRow, ['单选分数', 'r_score', 'radio_score']);
    const excelMScore = col(firstRow, ['多选分数', 'm_score', 'multiple_score']);
    const excelJScore = col(firstRow, ['判断分数', 'j_score', 'judge_score']);
    const excelFScore = col(firstRow, ['填空分数', 'f_score', 'fill_score']);
    const excelFirstCat = col(firstRow, ['一级分类', 'first_category', 'firstCategory']);
    const excelSecondCat = col(firstRow, ['二级分类', 'second_category', 'secondCategory']);
    const excelThirdCat = col(firstRow, ['三级分类', 'third_category', 'thirdCategory']);

    if (!targetBookId) {
      const finalBookTitle = bookTitle || excelBookTitle;
      if (!finalBookTitle) {
        return res.status(400).json({ code: 1, message: '请指定目标题库ID或新题库名称（可在页面选择或Excel中填写"题库标题"列）' });
      }

      // 创建分类（优先使用表单传入，其次使用Excel列值）
      let firstCat, secondCat, thirdCat;
      const fc = firstCategory || excelFirstCat;
      const sc = secondCategory || excelSecondCat;
      const tc = thirdCategory || excelThirdCat;

      // 根据一级分类名称自动推断subject
      let finalSubject = subject || null;
      if (fc) {
        const subjectNameMap = {
          '考研政治': 'politics', '政治': 'politics',
          '考研英语': 'english', '英语': 'english',
          '考研数学': 'math', '数学': 'math',
          '医学': 'med', '计算机': 'computer',
          '考研专业课': 'public',
        };
        if (subjectNameMap[fc]) {
          finalSubject = subjectNameMap[fc];
        } else {
          // 查询数据库中是否已有同名一级分类，使用其subject
          const existingCat = await PublicCategory.findOne({ name: fc, level: 1 });
          if (existingCat && existingCat.subject) {
            finalSubject = existingCat.subject;
          }
        }
      }
      // 最终兜底：如果仍未确定subject，使用'public'
      if (!finalSubject) {
        finalSubject = 'public';
      }

      if (fc) {
        firstCat = await PublicCategory.getOrCreate({
          name: fc, level: 1, parentId: 0, subject: finalSubject
        });
      }
      if (sc) {
        secondCat = await PublicCategory.getOrCreate({
          name: sc, level: 2, parentId: firstCat?.id || 0, subject: finalSubject
        });
      }
      if (tc) {
        thirdCat = await PublicCategory.getOrCreate({
          name: tc, level: 3, parentId: secondCat?.id || firstCat?.id || 0, subject: finalSubject
        });
      }

      // 创建题库
      const finalBookType = bookType || (excelBookType === '知识卡' ? 'knowledge_card' : excelBookType === '试卷' ? 'exam' : 'book');
      const book = await PublicBook.create({
        title: finalBookTitle,
        short_name: finalBookTitle,
        type: finalBookType,
        subject: finalSubject,
        first_category_id: firstCat?.id,
        second_category_id: secondCat?.id,
        third_category_id: thirdCat?.id,
        description: excelBookDesc || '',
        pic_url: excelBookIcon || '',
        status: 1,
        sort: 0,
        remark: `Excel导入 ${new Date().toLocaleString()}`,
        tips: excelBookTips || '',
        time: excelTime ? parseInt(excelTime) : 60,
        pass: excelPass ? parseInt(excelPass) : 25,
        r_score: excelRScore ? parseInt(excelRScore) : 1,
        m_score: excelMScore ? parseInt(excelMScore) : 2,
        j_score: excelJScore ? parseInt(excelJScore) : 0,
        f_score: excelFScore ? parseInt(excelFScore) : 0
      });
      targetBookId = book.id;
    }

    // 章节缓存：避免重复创建同名章节
    const chapterCache = {}; // "一级/二级/三级" -> chapterId

    // 转换行数据为题目格式
    const questions = [];
    const errors = [];
    let imagesUploaded = 0;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowNum = i + 2; // Excel行号（第1行是表头）

      try {
        // 映射字段 - 支持多种列名，包含所有字段
        const typeStr = col(row, ['题目类型', '题型', 'type', 'Type']) || '';
        const title = col(row, ['题目内容', '题目', '题干', 'title', 'Title']) || '';
        const optionA = col(row, ['选项A', 'A', 'optionA']);
        const optionB = col(row, ['选项B', 'B', 'optionB']);
        const optionC = col(row, ['选项C', 'C', 'optionC']);
        const optionD = col(row, ['选项D', 'D', 'optionD']);
        const optionE = col(row, ['选项E', 'E', 'optionE']);
        const optionF = col(row, ['选项F', 'F', 'optionF']);
        const answer = col(row, ['正确答案', '答案', 'answer', 'Answer']) || '';
        const explanation = col(row, ['解析', '答案解析', 'explanation', 'Explanation']);
        const difficulty = col(row, ['难度', 'difficulty']) || 3;
        const mnemonic = col(row, ['口诀', '记忆技巧', '口诀/记忆技巧', 'mnemonic']);
        const imagePath = col(row, ['图片路径', '图片', 'image', 'pic_url']);
        const audioPath = col(row, ['音频路径', '音频', 'audio', 'media']);
        const questionSource = col(row, ['题目来源', '来源', 'source']);
        const year = col(row, ['年份', 'year']);
        const number = col(row, ['编号', '序号', 'number', 'no']);
        // 新增字段
        const optionType = col(row, ['选项类型', 'option_type', 'optionType']);
        const cid = col(row, ['分类ID', 'cid', 'category_id']);
        const eid = col(row, ['章节ID', 'eid', 'chapter_id']);
        const mediaStyleWidth = col(row, ['媒体样式宽度', 'media_style_width', 'mediaStyleWidth']);
        const commentsImg = col(row, ['解析图片', 'comments_img', 'commentsImg']);
        const answersCorrectNumber = col(row, ['正确人数', 'answers_correct_number', 'answersCorrectNumber']);
        const answersNumber = col(row, ['作答人数', 'answers_number', 'answersNumber']);
        const originalBookNumber = col(row, ['原书题号', 'original_book_number', 'originalBookNumber']);
        const originalBookTitlePage = col(row, ['原书题干页码', 'original_book_title_page', 'originalBookTitlePage']);
        const originalBookCommentPage = col(row, ['原书解析页码', 'original_book_comment_page', 'originalBookCommentPage']);
        const titleRichtext = col(row, ['题干富文本', 'title_richtext', 'titleRichtext']);
        const answerRichtext = col(row, ['答案富文本', 'answer_richtext', 'answerRichtext']);
        const titleTextFormat = col(row, ['题干文本格式', 'title_text_format', 'titleTextFormat']);
        const answerTextFormat = col(row, ['答案文本格式', 'answer_text_format', 'answerTextFormat']);
        // 分类名称
        const firstCatName = col(row, ['一级分类', 'first_category', 'firstCategory']);
        const secondCatName = col(row, ['二级分类', 'second_category', 'secondCategory']);
        const thirdCatName = col(row, ['三级分类', 'third_category', 'thirdCategory']);
        // 章节名称
        const chapterL1 = col(row, ['章节一级', 'chapter_l1', 'chapterL1']);
        const chapterL2 = col(row, ['章节二级', 'chapter_l2', 'chapterL2']);
        const chapterL3 = col(row, ['章节三级', 'chapter_l3', 'chapterL3']);

        // 根据章节名称自动创建章节并获取eid
        let resolvedEid = null;
        // 如果Excel中有eid列，先验证该章节是否存在且属于当前书籍
        if (eid) {
          const parsedEid = parseInt(eid);
          if (!isNaN(parsedEid)) {
            const [existCh] = await pool.query(
              'SELECT id FROM public_chapters WHERE id = ? AND book_id = ? LIMIT 1',
              [parsedEid, targetBookId]
            );
            if (existCh.length > 0) {
              resolvedEid = parsedEid;
            }
            // eid不存在或不属于当前书籍时，不清零，继续尝试从章节名称创建
          }
        }
        if (!resolvedEid && (chapterL1 || chapterL2 || chapterL3)) {
          const chapterKey = `${chapterL1}/${chapterL2}/${chapterL3}`;
          if (chapterCache[chapterKey]) {
            resolvedEid = chapterCache[chapterKey];
          } else {
            try {
              // 创建或查找一级章节
              // 如果 chapterL1 为空但 chapterL2 有值，则 chapterL2 作为顶级章节（level=1）
              let l1Chapter = null;
              if (chapterL1) {
                const [existing1] = await pool.query(
                  'SELECT id FROM public_chapters WHERE book_id = ? AND name = ? AND level = 1 LIMIT 1',
                  [targetBookId, chapterL1]
                );
                if (existing1.length > 0) {
                  l1Chapter = existing1[0];
                } else {
                  const [r1] = await pool.query(
                    'INSERT INTO public_chapters (book_id, name, level, parent_id, sort_order) VALUES (?, ?, 1, NULL, 0)',
                    [targetBookId, chapterL1]
                  );
                  l1Chapter = { id: r1.insertId };
                }
              }

              // 创建或查找二级章节
              // 灵活处理：如果 chapterL2 有值但 chapterL1 为空，则 L2 作为顶级章节
              // 如果 chapterL2 有值且 L1 存在，则 L2 的 parent_id 为 L1
              let l2Chapter = null;
              let l2Level = 0; // 记录L2实际level，供L3使用
              if (chapterL2) {
                const l2ParentId = l1Chapter ? l1Chapter.id : null;
                l2Level = l1Chapter ? 2 : 1; // 没有L1时，L2作为顶级（level=1）
                const [existing2] = await pool.query(
                  'SELECT id FROM public_chapters WHERE book_id = ? AND name = ? AND level = ? AND (parent_id = ? OR (parent_id IS NULL AND ? IS NULL)) LIMIT 1',
                  [targetBookId, chapterL2, l2Level, l2ParentId, l2ParentId]
                );
                if (existing2.length > 0) {
                  l2Chapter = existing2[0];
                } else {
                  const [r2] = await pool.query(
                    'INSERT INTO public_chapters (book_id, name, level, parent_id, sort_order) VALUES (?, ?, ?, ?, 0)',
                    [targetBookId, chapterL2, l2Level, l2ParentId]
                  );
                  l2Chapter = { id: r2.insertId };
                }
              }

              // 创建或查找三级章节
              // 灵活处理：如果 chapterL3 有值但 chapterL2 为空，则 L3 挂在 L1 下（如果有）
              // 如果 L1 和 L2 都为空，则 L3 作为顶级章节
              let l3Chapter = null;
              if (chapterL3) {
                let l3ParentId, l3Level;
                if (l2Chapter) {
                  // L3 的 parent 是 L2，level = L2.level + 1
                  l3ParentId = l2Chapter.id;
                  l3Level = l2Level + 1;
                } else if (l1Chapter) {
                  // 没有 L2，L3 直接挂在 L1 下
                  l3ParentId = l1Chapter.id;
                  l3Level = 2;
                } else {
                  // L1 和 L2 都没有，L3 作为顶级章节
                  l3ParentId = null;
                  l3Level = 1;
                }
                const [existing3] = await pool.query(
                  'SELECT id FROM public_chapters WHERE book_id = ? AND name = ? AND level = ? AND (parent_id = ? OR (parent_id IS NULL AND ? IS NULL)) LIMIT 1',
                  [targetBookId, chapterL3, l3Level, l3ParentId, l3ParentId]
                );
                if (existing3.length > 0) {
                  l3Chapter = existing3[0];
                } else {
                  const [r3] = await pool.query(
                    'INSERT INTO public_chapters (book_id, name, level, parent_id, sort_order) VALUES (?, ?, ?, ?, 0)',
                    [targetBookId, chapterL3, l3Level, l3ParentId]
                  );
                  l3Chapter = { id: r3.insertId };
                }
              }

              // 使用最深层的章节ID作为eid
              resolvedEid = l3Chapter?.id || l2Chapter?.id || l1Chapter?.id || null;
              chapterCache[chapterKey] = resolvedEid;
            } catch (chapterErr) {
              console.warn(`章节创建失败: ${chapterKey}`, chapterErr.message);
            }
          }
        }

        if (!title) {
          errors.push(`第${rowNum}行: 题目内容为空，已跳过`);
          continue;
        }

        // 解析题目类型
        let type = 1; // 默认单选
        if (/多选/.test(typeStr)) type = 2;
        else if (/判断/.test(typeStr)) type = 3;
        else if (/填空/.test(typeStr)) type = 4;
        else if (/知识卡/.test(typeStr)) type = 10;
        else if (/单选/.test(typeStr)) type = 1;

        // 构建选项数组
        const options = [];
        if (optionA) options.push(optionA);
        if (optionB) options.push(optionB);
        if (optionC) options.push(optionC);
        if (optionD) options.push(optionD);
        if (optionE) options.push(optionE);
        if (optionF) options.push(optionF);

        // 处理图片上传
        let media = '';
        let mediaType = 1;
        if (imagePath) {
          if (imagePath.startsWith('http://') || imagePath.startsWith('https://')) {
            media = imagePath;
            mediaType = 1;
          } else {
            try {
              const imgPath = path.resolve(imagePath);
              if (fs.existsSync(imgPath)) {
                const buffer = fs.readFileSync(imgPath);
                const ext = path.extname(imgPath) || '.png';
                const ossKey = `questions/img/${Date.now()}-${Math.random().toString(36).substr(2, 8)}${ext}`;
                media = await uploadBufferToOSS(buffer, ossKey, getContentType(ext));
                mediaType = 1;
                imagesUploaded++;
              } else {
                console.warn(`图片文件不存在: ${imgPath}`);
              }
            } catch (err) {
              console.warn(`图片上传失败: ${imagePath}`, err.message);
            }
          }
        }

        if (audioPath) {
          if (audioPath.startsWith('http://') || audioPath.startsWith('https://')) {
            media = audioPath;
            mediaType = 2;
          } else {
            try {
              const audPath = path.resolve(audioPath);
              if (fs.existsSync(audPath)) {
                const buffer = fs.readFileSync(audPath);
                const ext = path.extname(audPath) || '.mp3';
                const ossKey = `questions/audio/${Date.now()}-${Math.random().toString(36).substr(2, 8)}${ext}`;
                media = await uploadBufferToOSS(buffer, ossKey, getContentType(ext));
                mediaType = 2;
                imagesUploaded++;
              }
            } catch (err) {
              console.warn(`音频上传失败: ${audioPath}`, err.message);
            }
          }
        }

        // 处理解析中的图片
        let processedExplanation = explanation || '';
        if (processedExplanation && /<img/.test(processedExplanation)) {
          processedExplanation = await processImagesInContent(processedExplanation);
        }

        // 处理题目内容中的图片
        let processedTitle = title;
        if (processedTitle && /<img/.test(processedTitle)) {
          processedTitle = await processImagesInContent(processedTitle);
        }

        // 处理题干富文本中的图片
        let processedTitleRichtext = titleRichtext || '';
        if (processedTitleRichtext && /<img/.test(processedTitleRichtext)) {
          processedTitleRichtext = await processImagesInContent(processedTitleRichtext);
        }

        // 处理答案富文本中的图片
        let processedAnswerRichtext = answerRichtext || '';
        if (processedAnswerRichtext && /<img/.test(processedAnswerRichtext)) {
          processedAnswerRichtext = await processImagesInContent(processedAnswerRichtext);
        }

        // 处理解析图片
        let processedCommentsImg = commentsImg || '';
        if (processedCommentsImg && !processedCommentsImg.startsWith('http')) {
          try {
            const imgPath = path.resolve(processedCommentsImg);
            if (fs.existsSync(imgPath)) {
              const buffer = fs.readFileSync(imgPath);
              const ext = path.extname(imgPath) || '.png';
              const ossKey = `questions/comments/${Date.now()}-${Math.random().toString(36).substr(2, 8)}${ext}`;
              processedCommentsImg = await uploadBufferToOSS(buffer, ossKey, getContentType(ext));
              imagesUploaded++;
            }
          } catch (err) {
            console.warn(`解析图片上传失败: ${commentsImg}`, err.message);
          }
        }

        questions.push({
          bookId: targetBookId,
          title: processedTitle,
          title_richtext: processedTitleRichtext,
          title_text_format: parseInt(titleTextFormat) || 1,
          type,
          options: options.length > 0 ? options : null,
          option_type: parseInt(optionType) || 1,
          answer: answer,
          answer_richtext: processedAnswerRichtext,
          answer_text_format: parseInt(answerTextFormat) || 1,
          explanation: processedExplanation,
          difficulty: parseInt(difficulty) || 3,
          cid: cid ? parseInt(cid) : null,
          eid: resolvedEid,
          chapterId: resolvedEid,
          original_book_number: originalBookNumber || number || `${typeStr}-${i + 1}`,
          original_book_title_page: originalBookTitlePage || '',
          original_book_comment_page: originalBookCommentPage || '',
          media,
          media_type: mediaType,
          media_style_width: mediaStyleWidth || '100%',
          comments_img: processedCommentsImg,
          isKnowledgeCard: type === 10,
          mnemonic: mnemonic || '',
          sort: number ? parseInt(number) : (i + 1),
          answers_correct_number: parseInt(answersCorrectNumber) || 0,
          answers_number: parseInt(answersNumber) || 0,
          answer_accuracy: (parseInt(answersNumber) > 0 && parseInt(answersCorrectNumber) > 0)
            ? Math.round(parseInt(answersCorrectNumber) / parseInt(answersNumber) * 10000) / 100
            : 0,
          question_source: questionSource ? parseQuestionSource(questionSource) : 0,
          year: year || null
        });
      } catch (err) {
        errors.push(`第${rowNum}行: ${err.message}`);
      }
    }

    // 批量插入（分批，避免超出MySQL包大小限制）
    let insertedCount = 0;
    if (questions.length > 0) {
      const result = await PublicQuestion.bulkCreateBatched(questions);
      insertedCount = result.affectedRows;
    }

    // 导入成功后，更新章节的题目计数
    if (insertedCount > 0 && targetBookId) {
      try {
        // 更新叶子章节的 question_count（直接关联题目的章节）
        await pool.query(`
          UPDATE public_chapters c
          INNER JOIN (
            SELECT chapterId, COUNT(*) as cnt FROM public_questions 
            WHERE bookId = ? GROUP BY chapterId
          ) sub ON c.id = sub.chapterId
          SET c.question_count = sub.cnt
        `, [targetBookId]);

        // 没有直接关联题目的章节设为0
        await pool.query(`
          UPDATE public_chapters SET question_count = 0
          WHERE book_id = ? AND id NOT IN (
            SELECT DISTINCT chapterId FROM public_questions WHERE chapterId IS NOT NULL AND bookId = ?
          )
        `, [targetBookId, targetBookId]);

        // 更新父级章节的 question_count（汇总子章节数量）- 使用 JOIN 避免 MySQL 子查询限制
        // 先处理 level 3 -> level 2
        await pool.query(`
          UPDATE public_chapters pc
          INNER JOIN (
            SELECT parent_id, SUM(question_count) as total 
            FROM public_chapters WHERE book_id = ? AND level = 3 AND parent_id IS NOT NULL GROUP BY parent_id
          ) sub ON pc.id = sub.parent_id
          SET pc.question_count = pc.question_count + sub.total
          WHERE pc.book_id = ? AND pc.level = 2
        `, [targetBookId, targetBookId]);

        // 再处理 level 2 -> level 1
        await pool.query(`
          UPDATE public_chapters pc
          INNER JOIN (
            SELECT parent_id, SUM(question_count) as total 
            FROM public_chapters WHERE book_id = ? AND level = 2 AND parent_id IS NOT NULL GROUP BY parent_id
          ) sub ON pc.id = sub.parent_id
          SET pc.question_count = pc.question_count + sub.total
          WHERE pc.book_id = ? AND pc.level = 1
        `, [targetBookId, targetBookId]);

        // 更新章节的 start_index / end_index（包括父级章节的范围汇总）
        const [chapters] = await pool.query(
          'SELECT id, level, parent_id FROM public_chapters WHERE book_id = ? ORDER BY level DESC, sort_order ASC, id ASC',
          [targetBookId]
        );
        // 先更新叶子章节的范围
        for (const chapter of chapters) {
          const [rangeResult] = await pool.query(
            'SELECT MIN(sort) as minSort, MAX(sort) as maxSort FROM public_questions WHERE chapterId = ?',
            [chapter.id]
          );
          if (rangeResult[0] && rangeResult[0].minSort !== null) {
            await pool.query(
              'UPDATE public_chapters SET start_index = ?, end_index = ? WHERE id = ?',
              [rangeResult[0].minSort, rangeResult[0].maxSort, chapter.id]
            );
          }
        }
        // 再更新父级章节的范围（取所有后代章节的最小/最大值）
        // 从最深层开始向上汇总
        const maxLevel = chapters.length > 0 ? Math.max(...chapters.map(c => c.level)) : 1;
        for (let lvl = maxLevel; lvl >= 1; lvl--) {
          const [parentChapters] = await pool.query(
            'SELECT id FROM public_chapters WHERE book_id = ? AND level = ? AND parent_id IS NOT NULL',
            [targetBookId, lvl - 1 > 0 ? lvl - 1 : 0]
          );
          for (const parent of parentChapters) {
            // 获取所有后代章节ID
            const descendantIds = [parent.id];
            const collectIds = async (pid) => {
              const [children] = await pool.query(
                'SELECT id FROM public_chapters WHERE parent_id = ?',
                [pid]
              );
              for (const child of children) {
                descendantIds.push(child.id);
                await collectIds(child.id);
              }
            };
            await collectIds(parent.id);
            
            const placeholders = descendantIds.map(() => '?').join(',');
            const [rangeResult] = await pool.query(
              `SELECT MIN(sort) as minSort, MAX(sort) as maxSort FROM public_questions WHERE chapterId IN (${placeholders})`,
              descendantIds
            );
            if (rangeResult[0] && rangeResult[0].minSort !== null) {
              await pool.query(
                'UPDATE public_chapters SET start_index = ?, end_index = ? WHERE id = ?',
                [rangeResult[0].minSort, rangeResult[0].maxSort, parent.id]
              );
            }
          }
        }
      } catch (countErr) {
        console.warn('更新章节计数失败:', countErr.message);
      }
    }

    // 清理临时文件
    try {
      if (req.file && req.file.path && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
    } catch (e) {}

    res.json({
      code: 0,
      message: '导入完成',
      data: {
        bookId: targetBookId,
        totalRows: rows.length,
        insertedCount,
        skippedCount: rows.length - questions.length,
        imagesUploaded,
        errors: errors.slice(0, 20) // 最多返回20条错误
      }
    });
  } catch (error) {
    console.error('Excel import error:', error);
    res.status(500).json({ code: 1, message: `导入失败: ${error.message}` });
  }
};

/**
 * 下载Excel导入模板
 */
exports.downloadTemplate = async (req, res) => {
  try {
    const templateData = [
      {
        '题库标题': '示例题库',
        '题库类型': '题库',
        '题库描述': '题库描述信息',
        '题库图标': '📘',
        '题库提示': '提示文字',
        '考试时长(分)': 60,
        '及格分数': 25,
        '单选分数': 1,
        '多选分数': 2,
        '判断分数': 0,
        '填空分数': 0,
        '一级分类': '考研政治',
        '二级分类': '习题册',
        '三级分类': '肖系列',
        '章节一级': '马原',
        '章节二级': '第一章',
        '章节三级': '单选',
        '题目类型': '单选',
        '题目内容': '这是一道示例题目？',
        '选项A': '选项A内容',
        '选项B': '选项B内容',
        '选项C': '选项C内容',
        '选项D': '选项D内容',
        '选项E': '',
        '选项F': '',
        '选项类型': 1,
        '正确答案': 'A',
        '解析': '这是解析内容',
        '难度': 3,
        '口诀/记忆技巧': '',
        '图片路径': '',
        '音频路径': '',
        '媒体样式宽度': '100%',
        '解析图片': '',
        '分类ID': '',
        '章节ID': '',
        '原书题号': '单选题-1',
        '原书题干页码': '试题册-1',
        '原书解析页码': '解析册-1',
        '题干富文本': '',
        '答案富文本': '',
        '题干文本格式': 1,
        '答案文本格式': 1,
        '正确人数': 0,
        '作答人数': 0,
        '题目来源': '真题',
        '年份': '2024',
        '编号': '1'
      },
      {
        '题库标题': '示例题库',
        '题库类型': '题库',
        '题库描述': '',
        '题库图标': '',
        '题库提示': '',
        '考试时长(分)': '',
        '及格分数': '',
        '单选分数': '',
        '多选分数': '',
        '判断分数': '',
        '填空分数': '',
        '一级分类': '考研政治',
        '二级分类': '习题册',
        '三级分类': '肖系列',
        '章节一级': '马原',
        '章节二级': '第一章',
        '章节三级': '多选',
        '题目类型': '多选',
        '题目内容': '以下哪些是正确的？',
        '选项A': '选项1',
        '选项B': '选项2',
        '选项C': '选项3',
        '选项D': '选项4',
        '选项E': '',
        '选项F': '',
        '选项类型': 1,
        '正确答案': 'ABC',
        '解析': '多选题解析',
        '难度': 4,
        '口诀/记忆技巧': '',
        '图片路径': '',
        '音频路径': '',
        '媒体样式宽度': '100%',
        '解析图片': '',
        '分类ID': '',
        '章节ID': '',
        '原书题号': '多选题-1',
        '原书题干页码': '',
        '原书解析页码': '',
        '题干富文本': '',
        '答案富文本': '',
        '题干文本格式': 1,
        '答案文本格式': 1,
        '正确人数': 0,
        '作答人数': 0,
        '题目来源': '模拟题',
        '年份': '',
        '编号': '2'
      },
      {
        '题库标题': '示例题库',
        '题库类型': '题库',
        '题库描述': '',
        '题库图标': '',
        '题库提示': '',
        '考试时长(分)': '',
        '及格分数': '',
        '单选分数': '',
        '多选分数': '',
        '判断分数': '',
        '填空分数': '',
        '一级分类': '考研政治',
        '二级分类': '习题册',
        '三级分类': '肖系列',
        '章节一级': '毛中特',
        '章节二级': '',
        '章节三级': '',
        '题目类型': '判断',
        '题目内容': '地球是圆的',
        '选项A': '',
        '选项B': '',
        '选项C': '',
        '选项D': '',
        '选项E': '',
        '选项F': '',
        '选项类型': '',
        '正确答案': '对',
        '解析': '判断题解析',
        '难度': 1,
        '口诀/记忆技巧': '',
        '图片路径': '',
        '音频路径': '',
        '媒体样式宽度': '',
        '解析图片': '',
        '分类ID': '',
        '章节ID': '',
        '原书题号': '',
        '原书题干页码': '',
        '原书解析页码': '',
        '题干富文本': '',
        '答案富文本': '',
        '题干文本格式': '',
        '答案文本格式': '',
        '正确人数': '',
        '作答人数': '',
        '题目来源': '',
        '年份': '',
        '编号': '3'
      },
      {
        '题库标题': '英语词汇',
        '题库类型': '知识卡',
        '题库描述': '高频熟词僻义',
        '题库图标': '',
        '题库提示': '',
        '考试时长(分)': 60,
        '及格分数': 60,
        '单选分数': 1,
        '多选分数': 0,
        '判断分数': 0,
        '填空分数': 0,
        '一级分类': '考研英语',
        '二级分类': '单词/词组',
        '三级分类': '单词',
        '章节一级': '考频5颗星',
        '章节二级': '',
        '章节三级': '',
        '题目类型': '知识卡',
        '题目内容': 'address',
        '选项A': '',
        '选项B': '',
        '选项C': '',
        '选项D': '',
        '选项E': '',
        '选项F': '',
        '选项类型': 1,
        '正确答案': 'v.对付；处理；设法了解并解决',
        '解析': '',
        '难度': 3,
        '口诀/记忆技巧': '',
        '图片路径': '',
        '音频路径': '',
        '媒体样式宽度': '100%',
        '解析图片': '',
        '分类ID': '',
        '章节ID': '',
        '原书题号': '',
        '原书题干页码': '',
        '原书解析页码': '',
        '题干富文本': '',
        '答案富文本': '<p>富文本内容示例</p>',
        '题干文本格式': 1,
        '答案文本格式': 4,
        '正确人数': 536,
        '作答人数': 870,
        '题目来源': '',
        '年份': '',
        '编号': '4'
      }
    ];

    const wb = xlsx.utils.book_new();
    const ws = xlsx.utils.json_to_sheet(templateData);
    
    // 设置列宽
    ws['!cols'] = [
      { wch: 20 }, // 题库标题
      { wch: 10 }, // 题库类型
      { wch: 30 }, // 题库描述
      { wch: 6 },  // 题库图标
      { wch: 20 }, // 题库提示
      { wch: 12 }, // 考试时长(分)
      { wch: 10 }, // 及格分数
      { wch: 10 }, // 单选分数
      { wch: 10 }, // 多选分数
      { wch: 10 }, // 判断分数
      { wch: 10 }, // 填空分数
      { wch: 12 }, { wch: 12 }, { wch: 12 }, // 一级/二级/三级分类
      { wch: 12 }, { wch: 20 }, { wch: 12 }, // 章节一级/二级/三级
      { wch: 10 }, // 题目类型
      { wch: 40 }, // 题目内容
      { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 15 }, { wch: 15 }, // 选项A-F
      { wch: 8 },  // 选项类型
      { wch: 15 }, // 正确答案
      { wch: 40 }, // 解析
      { wch: 6 },  // 难度
      { wch: 20 }, // 口诀
      { wch: 30 }, // 图片路径
      { wch: 30 }, // 音频路径
      { wch: 15 }, // 媒体样式宽度
      { wch: 30 }, // 解析图片
      { wch: 10 }, // 分类ID
      { wch: 10 }, // 章节ID
      { wch: 15 }, // 原书题号
      { wch: 15 }, // 原书题干页码
      { wch: 15 }, // 原书解析页码
      { wch: 30 }, // 题干富文本
      { wch: 30 }, // 答案富文本
      { wch: 12 }, // 题干文本格式
      { wch: 12 }, // 答案文本格式
      { wch: 10 }, // 正确人数
      { wch: 10 }, // 作答人数
      { wch: 10 }, // 题目来源
      { wch: 8 },  // 年份
      { wch: 6 },  // 编号
    ];

    xlsx.utils.book_append_sheet(wb, ws, '题目导入模板');

    // 添加说明sheet
    const instructions = [
      { '字段': '题库标题', '说明': '题库名称。如果选择"创建新题库"，该列值会作为新题库名；如果所有行相同则创建1个题库', '示例': '27消1000题' },
      { '字段': '题库类型', '说明': '题库类型：题库、试卷、知识卡。默认"题库"', '示例': '题库' },
      { '字段': '题库描述', '说明': '题库的描述信息，可为空', '示例': '1000题刷透选择题' },
      { '字段': '题库图标', '说明': '题库图标，支持emoji或图片URL', '示例': '📘' },
      { '字段': '题库提示', '说明': '题库提示信息，显示在题目列表', '示例': '必刷' },
      { '字段': '考试时长(分)', '说明': '考试模式下的答题时长（分钟），默认60', '示例': '60' },
      { '字段': '及格分数', '说明': '考试及格分数，默认25', '示例': '25' },
      { '字段': '单选分数', '说明': '每道单选题分值，默认1', '示例': '1' },
      { '字段': '多选分数', '说明': '每道多选题分值，默认2', '示例': '2' },
      { '字段': '判断分数', '说明': '每道判断题分值，默认0', '示例': '0' },
      { '字段': '填空分数', '说明': '每道填空题分值，默认0', '示例': '0' },
      { '字段': '一级分类', '说明': '题库的一级分类名称，如"考研政治"、"考研英语"', '示例': '考研政治' },
      { '字段': '二级分类', '说明': '题库的二级分类名称', '示例': '习题册' },
      { '字段': '三级分类', '说明': '题库的三级分类名称', '示例': '肖系列' },
      { '字段': '章节一级', '说明': '题目所属章节一级名称，如"马原"、"毛中特"', '示例': '马原' },
      { '字段': '章节二级', '说明': '题目所属章节二级名称，如章节名', '示例': '第一章' },
      { '字段': '章节三级', '说明': '题目所属章节三级名称，如题型分类', '示例': '单选' },
      { '字段': '题目类型', '说明': '必填。可选值：单选、多选、判断、知识卡、填空', '示例': '单选' },
      { '字段': '题目内容', '说明': '必填。题目题干文本，支持HTML', '示例': '马克思主义的基本特征是？' },
      { '字段': '选项A-F', '说明': '选择题的选项内容，判断题和知识卡可为空', '示例': '科学性与革命性的统一' },
      { '字段': '选项类型', '说明': '选项展示类型：1=普通文本，2=图片选项。默认1', '示例': '1' },
      { '字段': '正确答案', '说明': '必填（知识卡可为空）。单选填A/B/C/D，多选填ABC，判断填对/错', '示例': 'A' },
      { '字段': '解析', '说明': '题目解析/答案解析，支持HTML，图片会自动上传OSS', '示例': '选项A正确因为...' },
      { '字段': '难度', '说明': '1-5，默认3', '示例': '3' },
      { '字段': '口诀/记忆技巧', '说明': '助记口诀', '示例': '科革统一' },
      { '字段': '图片路径', '说明': '本地图片文件路径或URL，本地图片会自动上传到OSS', '示例': 'D:/images/q1.png' },
      { '字段': '音频路径', '说明': '本地音频文件路径或URL', '示例': '' },
      { '字段': '媒体样式宽度', '说明': '媒体显示宽度，默认100%', '示例': '100%' },
      { '字段': '解析图片', '说明': '解析中的图片URL', '示例': '' },
      { '字段': '分类ID', '说明': '题目所属分类ID，可为空（优先使用章节名称自动创建）', '示例': '' },
      { '字段': '章节ID', '说明': '题目所属章节ID，可为空（优先使用章节名称自动创建）', '示例': '' },
      { '字段': '原书题号', '说明': '原书中的题号，如"单选题-1"', '示例': '单选题-1' },
      { '字段': '原书题干页码', '说明': '原书题干所在页码', '示例': '试题册-1' },
      { '字段': '原书解析页码', '说明': '原书解析所在页码', '示例': '解析册-1' },
      { '字段': '题干富文本', '说明': '题干的富文本内容（含公式、图片等HTML），会自动上传图片到OSS', '示例': '' },
      { '字段': '答案富文本', '说明': '答案的富文本内容', '示例': '' },
      { '字段': '题干文本格式', '说明': '1=纯文本，2=富文本。默认1', '示例': '1' },
      { '字段': '答案文本格式', '说明': '1=纯文本，2=富文本。默认1', '示例': '1' },
      { '字段': '正确人数', '说明': '答对人数，默认0', '示例': '0' },
      { '字段': '作答人数', '说明': '总作答人数，默认0', '示例': '0' },
      { '字段': '题目来源', '说明': '真题/模拟题/储备题/练习题', '示例': '真题' },
      { '字段': '年份', '说明': '题目年份', '示例': '2024' },
      { '字段': '编号', '说明': '题号，用于排序', '示例': '1' },
    ];
    const ws2 = xlsx.utils.json_to_sheet(instructions);
    ws2['!cols'] = [{ wch: 15 }, { wch: 60 }, { wch: 30 }];
    xlsx.utils.book_append_sheet(wb, ws2, '填写说明');

    const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
    
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=question_import_template.xlsx');
    res.send(buffer);
  } catch (error) {
    console.error('Download template error:', error);
    res.status(500).json({ code: 1, message: '生成模板失败' });
  }
};

/**
 * 预览Excel数据（不写入数据库）
 */
exports.previewExcelImport = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ code: 1, message: '请上传Excel文件' });
    }

    const workbook = xlsx.readFile(req.file.path);
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const rows = xlsx.utils.sheet_to_json(worksheet, { defval: '' });

    // 统计预览
    const typeCount = {};
    let hasImages = false;
    const previewQuestions = [];
    const firstRow = rows[0] || {};

    // 提取题库元数据（从第一行读取）
    const bookMeta = {
      bookTitle: col(firstRow, ['题库标题', 'book_title', 'bookTitle']),
      bookType: col(firstRow, ['题库类型', 'book_type', 'bookType']),
      bookDesc: col(firstRow, ['题库描述', 'book_description', 'bookDescription', 'description']),
      firstCategory: col(firstRow, ['一级分类', 'first_category', 'firstCategory']),
      secondCategory: col(firstRow, ['二级分类', 'second_category', 'secondCategory']),
      thirdCategory: col(firstRow, ['三级分类', 'third_category', 'thirdCategory']),
    };

    for (let i = 0; i < Math.min(rows.length, 10); i++) {
      const row = rows[i];
      const typeStr = col(row, ['题目类型', '题型', 'type', 'Type']) || '未知';
      const title = col(row, ['题目内容', '题目', '题干', 'title', 'Title']) || '';
      const answer = col(row, ['正确答案', '答案', 'answer', 'Answer']) || '';
      const imgPath = col(row, ['图片路径', '图片', 'image', 'pic_url']);
      
      typeCount[typeStr] = (typeCount[typeStr] || 0) + 1;
      if (imgPath) hasImages = true;

      previewQuestions.push({
        type: typeStr,
        title: title.substring(0, 80) + (title.length > 80 ? '...' : ''),
        answer,
        hasImage: !!imgPath
      });
    }

    // 统计所有行类型
    const allTypeCount = {};
    for (const row of rows) {
      const typeStr = col(row, ['题目类型', '题型', 'type', 'Type']) || '未知';
      allTypeCount[typeStr] = (allTypeCount[typeStr] || 0) + 1;
    }

    // 统计章节数
    const chapterSet = new Set();
    for (const row of rows) {
      const l1 = col(row, ['章节一级', 'chapter_l1', 'chapterL1']);
      const l2 = col(row, ['章节二级', 'chapter_l2', 'chapterL2']);
      const l3 = col(row, ['章节三级', 'chapter_l3', 'chapterL3']);
      if (l1 || l2 || l3) chapterSet.add(`${l1}/${l2}/${l3}`);
    }

    // 清理临时文件
    try {
      if (req.file && req.file.path && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
    } catch (e) {}

    res.json({
      code: 0,
      data: {
        totalRows: rows.length,
        typeCount: allTypeCount,
        hasImages,
        chapterCount: chapterSet.size,
        bookMeta,
        preview: previewQuestions,
        columns: rows.length > 0 ? Object.keys(rows[0]) : []
      }
    });
  } catch (error) {
    console.error('Preview Excel error:', error);
    res.status(500).json({ code: 1, message: `预览失败: ${error.message}` });
  }
};

/**
 * 重新计算指定题库（或所有题库）的章节题目计数
 * POST /admin/question-bank/recalculate-chapter-counts
 * body: { bookId?: number }  不传则重算所有题库
 */
exports.recalculateChapterCounts = async (req, res) => {
  try {
    const { bookId } = req.body;
    const bookFilter = bookId ? parseInt(bookId) : null;
    const bookWhere = bookFilter ? ' WHERE book_id = ?' : '';
    const bookParams = bookFilter ? [bookFilter] : [];

    // 1. 直接统计每个章节的题目数
    if (bookFilter) {
      await pool.query(`
        UPDATE public_chapters c
        INNER JOIN (
          SELECT chapterId, COUNT(*) as cnt FROM public_questions 
          WHERE bookId = ? GROUP BY chapterId
        ) sub ON c.id = sub.chapterId
        SET c.question_count = sub.cnt
      `, [bookFilter]);

      // 没有直接关联题目的章节设为0
      await pool.query(`
        UPDATE public_chapters SET question_count = 0
        WHERE book_id = ? AND id NOT IN (
          SELECT DISTINCT chapterId FROM public_questions WHERE chapterId IS NOT NULL AND bookId = ?
        )
      `, [bookFilter, bookFilter]);
    } else {
      await pool.query(`
        UPDATE public_chapters c
        INNER JOIN (
          SELECT chapterId, COUNT(*) as cnt FROM public_questions 
          WHERE chapterId IS NOT NULL GROUP BY chapterId
        ) sub ON c.id = sub.chapterId
        SET c.question_count = sub.cnt
      `);

      await pool.query(`
        UPDATE public_chapters SET question_count = 0
        WHERE id NOT IN (
          SELECT DISTINCT chapterId FROM public_questions WHERE chapterId IS NOT NULL
        )
      `);
    }

    // 2. 更新父级章节的 question_count（汇总子章节数量）- 使用 JOIN 避免 MySQL 子查询限制
    // level 3 -> level 2
    await pool.query(`
      UPDATE public_chapters pc
      INNER JOIN (
        SELECT parent_id, SUM(question_count) as total 
        FROM public_chapters${bookWhere.replace('WHERE', 'WHERE level = 3 AND parent_id IS NOT NULL AND')} 
        ${bookFilter ? 'WHERE level = 3 AND parent_id IS NOT NULL AND book_id = ? GROUP BY parent_id' : 'WHERE level = 3 AND parent_id IS NOT NULL GROUP BY parent_id'}
      ) sub ON pc.id = sub.parent_id
      SET pc.question_count = pc.question_count + sub.total
      WHERE pc.level = 2${bookFilter ? ' AND pc.book_id = ?' : ''}
    `, bookFilter ? [bookFilter, bookFilter] : []);

    // level 2 -> level 1
    await pool.query(`
      UPDATE public_chapters pc
      INNER JOIN (
        SELECT parent_id, SUM(question_count) as total 
        FROM public_chapters 
        ${bookFilter ? 'WHERE level = 2 AND parent_id IS NOT NULL AND book_id = ? GROUP BY parent_id' : 'WHERE level = 2 AND parent_id IS NOT NULL GROUP BY parent_id'}
      ) sub ON pc.id = sub.parent_id
      SET pc.question_count = pc.question_count + sub.total
      WHERE pc.level = 1${bookFilter ? ' AND pc.book_id = ?' : ''}
    `, bookFilter ? [bookFilter, bookFilter] : []);

    // 3. 更新章节的 start_index / end_index（包括父级章节的范围汇总）
    const [chapters] = await pool.query(
      `SELECT id, level, parent_id FROM public_chapters${bookWhere} ORDER BY level DESC, sort_order ASC, id ASC`,
      bookParams
    );
    // 先更新叶子章节的范围
    for (const chapter of chapters) {
      const [rangeResult] = await pool.query(
        'SELECT MIN(sort) as minSort, MAX(sort) as maxSort FROM public_questions WHERE chapterId = ?',
        [chapter.id]
      );
      if (rangeResult[0] && rangeResult[0].minSort !== null) {
        await pool.query(
          'UPDATE public_chapters SET start_index = ?, end_index = ? WHERE id = ?',
          [rangeResult[0].minSort, rangeResult[0].maxSort, chapter.id]
        );
      }
    }
    // 再更新父级章节的范围（取所有后代章节的最小/最大值）
    const maxLevel = chapters.length > 0 ? Math.max(...chapters.map(c => c.level)) : 1;
    for (let lvl = maxLevel; lvl >= 1; lvl--) {
      const whereClause = bookFilter
        ? 'WHERE book_id = ? AND level = ? AND parent_id IS NOT NULL'
        : 'WHERE level = ? AND parent_id IS NOT NULL';
      const whereParams = bookFilter
        ? [bookFilter, lvl - 1 > 0 ? lvl - 1 : 0]
        : [lvl - 1 > 0 ? lvl - 1 : 0];
      const [parentChapters] = await pool.query(
        `SELECT id FROM public_chapters ${whereClause}`,
        whereParams
      );
      for (const parent of parentChapters) {
        const descendantIds = [parent.id];
        const collectIds = async (pid) => {
          const [children] = await pool.query(
            'SELECT id FROM public_chapters WHERE parent_id = ?',
            [pid]
          );
          for (const child of children) {
            descendantIds.push(child.id);
            await collectIds(child.id);
          }
        };
        await collectIds(parent.id);
        
        const placeholders = descendantIds.map(() => '?').join(',');
        const [rangeResult] = await pool.query(
          `SELECT MIN(sort) as minSort, MAX(sort) as maxSort FROM public_questions WHERE chapterId IN (${placeholders})`,
          descendantIds
        );
        if (rangeResult[0] && rangeResult[0].minSort !== null) {
          await pool.query(
            'UPDATE public_chapters SET start_index = ?, end_index = ? WHERE id = ?',
            [rangeResult[0].minSort, rangeResult[0].maxSort, parent.id]
          );
        }
      }
    }

    // 4. 更新题库的总题数（如果 public_books 有 question_count 列）
    try {
      if (bookFilter) {
        const [countResult] = await pool.query(
          'SELECT COUNT(*) as total FROM public_questions WHERE bookId = ?',
          [bookFilter]
        );
        await pool.query(
          'UPDATE public_books SET question_count = ? WHERE id = ?',
          [countResult[0].total, bookFilter]
        );
      } else {
        await pool.query(`
          UPDATE public_books b
          INNER JOIN (
            SELECT bookId, COUNT(*) as cnt FROM public_questions GROUP BY bookId
          ) sub ON b.id = sub.bookId
          SET b.question_count = sub.cnt
        `);
      }
    } catch (bookCountErr) {
      console.warn('更新题库计数跳过（可能无此列）:', bookCountErr.message);
    }

    res.json({
      code: 0,
      message: '章节计数重算完成',
      data: { updatedChapters: chapters.length }
    });
  } catch (error) {
    console.error('Recalculate chapter counts error:', error);
    res.status(500).json({ code: 1, message: `重算失败: ${error.message}` });
  }
};

/**
 * 重建孤立章节
 * POST /admin/question-bank/rebuild-orphan-chapters
 * 查找题目引用了不存在的chapterId，为这些题目创建对应的章节
 */
exports.rebuildOrphanChapters = async (req, res) => {
  try {
    const { bookId } = req.body;
    if (!bookId) {
      return res.status(400).json({ code: 1, message: '请指定题库ID' });
    }
    const parsedBookId = parseInt(bookId);

    // 找到所有引用了不存在章节的题目
    const [orphanQuestions] = await pool.query(`
      SELECT q.chapterId, q.eid, COUNT(*) as questionCount
      FROM public_questions q
      LEFT JOIN public_chapters c ON q.chapterId = c.id
      WHERE q.bookId = ? AND q.chapterId IS NOT NULL AND c.id IS NULL
      GROUP BY q.chapterId, q.eid
    `, [parsedBookId]);

    if (orphanQuestions.length === 0) {
      return res.json({ code: 0, message: '没有孤立章节', data: { created: 0 } });
    }

    let created = 0;
    for (const orphan of orphanQuestions) {
      // 为每个孤立的chapterId创建一个章节
      const chapterName = `章节 ${orphan.chapterId}`;
      try {
        const [result] = await pool.query(
          'INSERT INTO public_chapters (book_id, name, level, parent_id, sort_order, question_count) VALUES (?, ?, 1, NULL, 0, ?)',
          [parsedBookId, chapterName, orphan.questionCount]
        );
        const newChapterId = result.insertId;

        // 更新题目的chapterId和eid指向新章节
        await pool.query(
          'UPDATE public_questions SET chapterId = ?, eid = ? WHERE bookId = ? AND chapterId = ?',
          [newChapterId, newChapterId, parsedBookId, orphan.chapterId]
        );
        created++;
      } catch (insertErr) {
        console.warn(`创建章节失败 (${chapterName}):`, insertErr.message);
      }
    }

    // 更新所有章节计数
    await pool.query(`
      UPDATE public_chapters c
      INNER JOIN (
        SELECT chapterId, COUNT(*) as cnt FROM public_questions 
        WHERE bookId = ? GROUP BY chapterId
      ) sub ON c.id = sub.chapterId
      SET c.question_count = sub.cnt
    `, [parsedBookId]);

    res.json({
      code: 0,
      message: `已重建 ${created} 个孤立章节`,
      data: { created }
    });
  } catch (error) {
    console.error('Rebuild orphan chapters error:', error);
    res.status(500).json({ code: 1, message: `重建失败: ${error.message}` });
  }
};

/**
 * 简单导入：仅上传题干、选项、答案、解析等必要字段的Excel
 * POST /admin/question-bank/simple-import
 * 
 * Excel列名：题目类型、题目内容、选项A-F、正确答案、解析、难度、口诀/记忆技巧
 * 导入后所有题目暂时放在一个未分类题库中，后续通过 configureBook 接口配置分类和章节
 */
exports.simpleImport = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ code: 1, message: '请上传Excel文件' });
    }

    // 从表单中获取可选的分类参数
    const bookTitle = req.body.bookTitle || '';
    const subject = req.body.subject || 'public';
    const firstCategoryId = req.body.firstCategoryId ? parseInt(req.body.firstCategoryId) : null;
    const secondCategoryId = req.body.secondCategoryId ? parseInt(req.body.secondCategoryId) : null;
    const thirdCategoryId = req.body.thirdCategoryId ? parseInt(req.body.thirdCategoryId) : null;

    // 解析Excel
    const workbook = xlsx.readFile(req.file.path);
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const rows = xlsx.utils.sheet_to_json(worksheet, { defval: '' });

    if (!rows.length) {
      return res.status(400).json({ code: 1, message: 'Excel文件为空' });
    }

    // 创建题库（如果有传入标题则使用，否则用临时名称）
    const tempBookName = bookTitle || `待分类题库_${new Date().toLocaleDateString()}_${Date.now()}`;
    const book = await PublicBook.create({
      title: tempBookName,
      short_name: tempBookName,
      type: 'book',
      subject: subject,
      first_category_id: firstCategoryId,
      second_category_id: secondCategoryId,
      third_category_id: thirdCategoryId,
      description: bookTitle ? '简单导入' : '简单导入 - 待配置分类和章节',
      pic_url: '',
      status: 1,
      sort: 0,
      remark: `简单导入 ${new Date().toLocaleString()}`,
      tips: '',
      time: 60,
      pass: 25,
      r_score: 1,
      m_score: 2,
      j_score: 0,
      f_score: 0
    });
    const targetBookId = book.id;

    // 转换行数据为题目格式
    const questions = [];
    const errors = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowNum = i + 2;

      try {
        const typeStr = col(row, ['题目类型', '题型', 'type', 'Type']) || '单选';
        const title = col(row, ['题目内容', '题目', '题干', 'title', 'Title']) || '';
        const optionA = col(row, ['选项A', 'A', 'optionA']);
        const optionB = col(row, ['选项B', 'B', 'optionB']);
        const optionC = col(row, ['选项C', 'C', 'optionC']);
        const optionD = col(row, ['选项D', 'D', 'optionD']);
        const optionE = col(row, ['选项E', 'E', 'optionE']);
        const optionF = col(row, ['选项F', 'F', 'optionF']);
        const answer = col(row, ['正确答案', '答案', 'answer', 'Answer']) || '';
        const explanation = col(row, ['解析', '答案解析', 'explanation', 'Explanation']);
        const difficulty = col(row, ['难度', 'difficulty']) || 3;
        const mnemonic = col(row, ['口诀', '记忆技巧', '口诀/记忆技巧', 'mnemonic']);

        if (!title) {
          errors.push(`第${rowNum}行: 题目内容为空，已跳过`);
          continue;
        }

        // 解析题目类型
        let type = 1;
        if (/多选/.test(typeStr)) type = 2;
        else if (/判断/.test(typeStr)) type = 3;
        else if (/填空/.test(typeStr)) type = 4;
        else if (/知识卡/.test(typeStr)) type = 10;
        else if (/单选/.test(typeStr)) type = 1;

        // 构建选项数组
        const options = [];
        if (optionA) options.push(optionA);
        if (optionB) options.push(optionB);
        if (optionC) options.push(optionC);
        if (optionD) options.push(optionD);
        if (optionE) options.push(optionE);
        if (optionF) options.push(optionF);

        questions.push({
          bookId: targetBookId,
          title,
          type,
          options: options.length > 0 ? options : null,
          option_type: 1,
          answer,
          explanation: explanation || '',
          difficulty: parseInt(difficulty) || 3,
          mnemonic: mnemonic || '',
          cid: null,
          eid: null,
          chapterId: null,
          original_book_number: `${typeStr}-${i + 1}`,
          sort: i + 1,
          media: '',
          media_type: 1,
          media_style_width: '100%',
          comments_img: '',
          isKnowledgeCard: type === 10,
          title_text_format: 1,
          answer_text_format: 1,
          answers_correct_number: 0,
          answers_number: 0,
          answer_accuracy: 0,
          question_source: 0,
          year: null
        });
      } catch (err) {
        errors.push(`第${rowNum}行: ${err.message}`);
      }
    }

    // 批量插入
    let insertedCount = 0;
    if (questions.length > 0) {
      const result = await PublicQuestion.bulkCreateBatched(questions);
      insertedCount = result.affectedRows;
    }

    // 更新题库总题数
    if (insertedCount > 0) {
      await pool.query(
        'UPDATE public_books SET question_count = ? WHERE id = ?',
        [insertedCount, targetBookId]
      );
    }

    // 清理临时文件
    try {
      if (req.file && req.file.path && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
    } catch (e) {}

    res.json({
      code: 0,
      message: '简单导入完成',
      data: {
        bookId: targetBookId,
        bookName: tempBookName,
        totalRows: rows.length,
        insertedCount,
        skippedCount: rows.length - questions.length,
        errors: errors.slice(0, 20)
      }
    });
  } catch (error) {
    console.error('Simple import error:', error);
    res.status(500).json({ code: 1, message: `导入失败: ${error.message}` });
  }
};

/**
 * 下载简单导入模板
 * GET /admin/question-bank/simple-import-template
 */
exports.downloadSimpleTemplate = async (req, res) => {
  try {
    const templateData = [
      {
        '题目类型': '单选',
        '题目内容': '这是一道示例单选题？',
        '选项A': '选项A内容',
        '选项B': '选项B内容',
        '选项C': '选项C内容',
        '选项D': '选项D内容',
        '选项E': '',
        '选项F': '',
        '正确答案': 'A',
        '解析': '这是解析内容',
        '难度': 3,
        '口诀/记忆技巧': ''
      },
      {
        '题目类型': '多选',
        '题目内容': '以下哪些是正确的？',
        '选项A': '选项1',
        '选项B': '选项2',
        '选项C': '选项3',
        '选项D': '选项4',
        '选项E': '',
        '选项F': '',
        '正确答案': 'ABC',
        '解析': '多选题解析',
        '难度': 4,
        '口诀/记忆技巧': ''
      },
      {
        '题目类型': '判断',
        '题目内容': '地球是圆的',
        '选项A': '',
        '选项B': '',
        '选项C': '',
        '选项D': '',
        '选项E': '',
        '选项F': '',
        '正确答案': '对',
        '解析': '判断题解析',
        '难度': 1,
        '口诀/记忆技巧': ''
      }
    ];

    const wb = xlsx.utils.book_new();
    const ws = xlsx.utils.json_to_sheet(templateData);
    ws['!cols'] = [
      { wch: 10 }, // 题目类型
      { wch: 40 }, // 题目内容
      { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 15 }, { wch: 15 }, // 选项A-F
      { wch: 15 }, // 正确答案
      { wch: 40 }, // 解析
      { wch: 6 },  // 难度
      { wch: 20 }, // 口诀
    ];
    xlsx.utils.book_append_sheet(wb, ws, '题目');

    // 添加说明sheet
    const instructions = [
      { '字段': '题目类型', '说明': '必填。可选值：单选、多选、判断、知识卡、填空', '示例': '单选' },
      { '字段': '题目内容', '说明': '必填。题目题干文本', '示例': '马克思主义的基本特征是？' },
      { '字段': '选项A-F', '说明': '选择题的选项内容，判断题可为空', '示例': '科学性与革命性的统一' },
      { '字段': '正确答案', '说明': '必填。单选填A/B/C/D，多选填ABC，判断填对/错', '示例': 'A' },
      { '字段': '解析', '说明': '题目解析，可为空', '示例': '选项A正确因为...' },
      { '字段': '难度', '说明': '1-5，默认3，可为空', '示例': '3' },
      { '字段': '口诀/记忆技巧', '说明': '助记口诀，可为空', '示例': '' },
    ];
    const ws2 = xlsx.utils.json_to_sheet(instructions);
    ws2['!cols'] = [{ wch: 15 }, { wch: 50 }, { wch: 30 }];
    xlsx.utils.book_append_sheet(wb, ws2, '填写说明');

    const buffer = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
    
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=simple_import_template.xlsx');
    res.send(buffer);
  } catch (error) {
    console.error('Download simple template error:', error);
    res.status(500).json({ code: 1, message: '生成模板失败' });
  }
};

/**
 * 配置题库：将简单导入的题库配置分类、章节、科目等
 * POST /admin/question-bank/configure-book
 * body: { 
 *   bookId, bookTitle?, subject?, bookType?,
 *   firstCategory?, secondCategory?, thirdCategory?,
 *   chapters?: [{ name, level, parentId, sortOrder, questions?: [questionId] }],
 *   assignAll?: boolean (是否将所有题目分配到某个章节)
 * }
 */
exports.configureBook = async (req, res) => {
  try {
    const {
      bookId,
      bookTitle,
      subject,
      bookType,
      firstCategory,
      secondCategory,
      thirdCategory,
      chapters = [],
      assignAll = false,
      assignToChapterId
    } = req.body;

    if (!bookId) {
      return res.status(400).json({ code: 1, message: '请指定题库ID' });
    }

    const parsedBookId = parseInt(bookId);

    // 1. 更新题库基本信息
    const bookUpdates = {};
    if (bookTitle) bookUpdates.title = bookTitle;
    if (bookType) bookUpdates.type = bookType;
    if (subject) bookUpdates.subject = subject;

    // 2. 创建/查找分类
    let firstCat, secondCat, thirdCat;
    let finalSubject = subject || null;

    if (firstCategory) {
      const fc = firstCategory;
      // 根据一级分类名称自动推断subject
      const subjectNameMap = {
        '考研政治': 'politics', '政治': 'politics',
        '考研英语': 'english', '英语': 'english',
        '考研数学': 'math', '数学': 'math',
        '医学': 'med', '计算机': 'computer',
        '考研专业课': 'public',
      };
      if (subjectNameMap[fc]) {
        finalSubject = subjectNameMap[fc];
      } else {
        const existingCat = await PublicCategory.findOne({ name: fc, level: 1 });
        if (existingCat && existingCat.subject) {
          finalSubject = existingCat.subject;
        }
      }
      if (!finalSubject) finalSubject = 'public';
      bookUpdates.subject = finalSubject;

      firstCat = await PublicCategory.getOrCreate({
        name: fc, level: 1, parentId: 0, subject: finalSubject
      });
      bookUpdates.first_category_id = firstCat.id;
    }

    if (secondCategory) {
      secondCat = await PublicCategory.getOrCreate({
        name: secondCategory, level: 2, parentId: firstCat?.id || 0, subject: finalSubject || 'public'
      });
      bookUpdates.second_category_id = secondCat.id;
    }

    if (thirdCategory) {
      thirdCat = await PublicCategory.getOrCreate({
        name: thirdCategory, level: 3, parentId: secondCat?.id || firstCat?.id || 0, subject: finalSubject || 'public'
      });
      bookUpdates.third_category_id = thirdCat.id;
    }

    // 更新题库
    if (Object.keys(bookUpdates).length > 0) {
      await pool.query(
        'UPDATE public_books SET ? WHERE id = ?',
        [bookUpdates, parsedBookId]
      );
    }

    // 3. 创建章节
    const chapterIdMap = {}; // 临时ID -> 真实ID
    for (const ch of chapters) {
      let parentId = ch.parentId ? (chapterIdMap[ch.parentId] || ch.parentId) : null;
      if (parentId === 'null' || parentId === '') parentId = null;
      
      const [existing] = await pool.query(
        'SELECT id FROM public_chapters WHERE book_id = ? AND name = ? AND level = ? AND (parent_id = ? OR (parent_id IS NULL AND ? IS NULL)) LIMIT 1',
        [parsedBookId, ch.name, ch.level, parentId, parentId]
      );

      if (existing.length > 0) {
        chapterIdMap[ch.tempId || ch.name] = existing[0].id;
        if (ch.sortOrder !== undefined) {
          await pool.query('UPDATE public_chapters SET sort_order = ? WHERE id = ?', [ch.sortOrder, existing[0].id]);
        }
      } else {
        const [result] = await pool.query(
          'INSERT INTO public_chapters (book_id, name, level, parent_id, sort_order, question_count) VALUES (?, ?, ?, ?, ?, 0)',
          [parsedBookId, ch.name, ch.level, parentId, ch.sortOrder || 0]
        );
        chapterIdMap[ch.tempId || ch.name] = result.insertId;
      }
    }

    // 4. 将题目分配到章节
    if (assignAll && assignToChapterId) {
      const realChapterId = chapterIdMap[assignToChapterId] || parseInt(assignToChapterId);
      await pool.query(
        'UPDATE public_questions SET chapterId = ?, eid = ? WHERE bookId = ? AND (chapterId IS NULL OR chapterId = 0)',
        [realChapterId, realChapterId, parsedBookId]
      );
    }

    // 5. 如果有指定题目分配到章节
    for (const ch of chapters) {
      if (ch.questionIds && ch.questionIds.length > 0) {
        const realChapterId = chapterIdMap[ch.tempId || ch.name];
        if (realChapterId) {
          await pool.query(
            'UPDATE public_questions SET chapterId = ?, eid = ? WHERE id IN (?) AND bookId = ?',
            [realChapterId, realChapterId, ch.questionIds, parsedBookId]
          );
        }
      }
    }

    // 6. 重新计算章节计数
    // 更新直接关联题目的章节
    await pool.query(`
      UPDATE public_chapters c
      INNER JOIN (
        SELECT chapterId, COUNT(*) as cnt FROM public_questions 
        WHERE bookId = ? GROUP BY chapterId
      ) sub ON c.id = sub.chapterId
      SET c.question_count = sub.cnt
    `, [parsedBookId]);

    // 没有直接关联题目的章节设为0
    await pool.query(`
      UPDATE public_chapters SET question_count = 0
      WHERE book_id = ? AND id NOT IN (
        SELECT DISTINCT chapterId FROM public_questions WHERE chapterId IS NOT NULL AND bookId = ?
      )
    `, [parsedBookId, parsedBookId]);

    // 更新父级章节 - level 3 -> level 2
    await pool.query(`
      UPDATE public_chapters pc
      INNER JOIN (
        SELECT parent_id, SUM(question_count) as total 
        FROM public_chapters WHERE book_id = ? AND level = 3 AND parent_id IS NOT NULL GROUP BY parent_id
      ) sub ON pc.id = sub.parent_id
      SET pc.question_count = pc.question_count + sub.total
      WHERE pc.book_id = ? AND pc.level = 2
    `, [parsedBookId, parsedBookId]);

    // level 2 -> level 1
    await pool.query(`
      UPDATE public_chapters pc
      INNER JOIN (
        SELECT parent_id, SUM(question_count) as total 
        FROM public_chapters WHERE book_id = ? AND level = 2 AND parent_id IS NOT NULL GROUP BY parent_id
      ) sub ON pc.id = sub.parent_id
      SET pc.question_count = pc.question_count + sub.total
      WHERE pc.book_id = ? AND pc.level = 1
    `, [parsedBookId, parsedBookId]);

    // 更新章节的 start_index / end_index（包括父级章节的范围汇总）
    const [allChapters] = await pool.query(
      'SELECT id, level, parent_id FROM public_chapters WHERE book_id = ? ORDER BY level DESC, sort_order ASC, id ASC',
      [parsedBookId]
    );
    // 先更新叶子章节的范围
    for (const chapter of allChapters) {
      const [rangeResult] = await pool.query(
        'SELECT MIN(sort) as minSort, MAX(sort) as maxSort FROM public_questions WHERE chapterId = ?',
        [chapter.id]
      );
      if (rangeResult[0] && rangeResult[0].minSort !== null) {
        await pool.query(
          'UPDATE public_chapters SET start_index = ?, end_index = ? WHERE id = ?',
          [rangeResult[0].minSort, rangeResult[0].maxSort, chapter.id]
        );
      }
    }
    // 再更新父级章节的范围（取所有后代章节的最小/最大值）
    const maxLevel = allChapters.length > 0 ? Math.max(...allChapters.map(c => c.level)) : 1;
    for (let lvl = maxLevel; lvl >= 1; lvl--) {
      const [parentChapters] = await pool.query(
        'SELECT id FROM public_chapters WHERE book_id = ? AND level = ? AND parent_id IS NOT NULL',
        [parsedBookId, lvl - 1 > 0 ? lvl - 1 : 0]
      );
      for (const parent of parentChapters) {
        const descendantIds = [parent.id];
        const collectIds = async (pid) => {
          const [children] = await pool.query(
            'SELECT id FROM public_chapters WHERE parent_id = ?',
            [pid]
          );
          for (const child of children) {
            descendantIds.push(child.id);
            await collectIds(child.id);
          }
        };
        await collectIds(parent.id);
        
        const placeholders = descendantIds.map(() => '?').join(',');
        const [rangeResult] = await pool.query(
          `SELECT MIN(sort) as minSort, MAX(sort) as maxSort FROM public_questions WHERE chapterId IN (${placeholders})`,
          descendantIds
        );
        if (rangeResult[0] && rangeResult[0].minSort !== null) {
          await pool.query(
            'UPDATE public_chapters SET start_index = ?, end_index = ? WHERE id = ?',
            [rangeResult[0].minSort, rangeResult[0].maxSort, parent.id]
          );
        }
      }
    }

    // 更新题库总题数
    const [countResult] = await pool.query(
      'SELECT COUNT(*) as total FROM public_questions WHERE bookId = ?',
      [parsedBookId]
    );
    await pool.query(
      'UPDATE public_books SET question_count = ? WHERE id = ?',
      [countResult[0].total, parsedBookId]
    );

    res.json({
      code: 0,
      message: '题库配置完成',
      data: { bookId: parsedBookId, totalQuestions: countResult[0].total }
    });
  } catch (error) {
    console.error('Configure book error:', error);
    res.status(500).json({ code: 1, message: `配置失败: ${error.message}` });
  }
};

// 辅助函数：从行数据中获取列值（支持多种列名）
function col(row, names) {
  for (const name of names) {
    if (row[name] !== undefined && row[name] !== '') return row[name];
  }
  return '';
}

// 辅助函数：解析题目来源
function parseQuestionSource(source) {
  const map = { '真题': 1, '模拟题': 2, '储备题': 3, '练习题': 4 };
  return map[source] || 0;
}
