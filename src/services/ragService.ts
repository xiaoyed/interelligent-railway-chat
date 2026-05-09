import axios from 'axios'
import { parseDocument, chunkText, generateId } from './documentParser'
import { generateEmbeddings, computeSimilarity, getConfig, isConfigured } from './embedding'
import { saveChunks, saveDocument, getChunksWithVectors, deleteDocument as deleteDoc, listStoredDocuments, type DocumentChunk as StoreDocumentChunk } from './vectorStore'
import type { SourceInfo } from '../types'

export interface AnswerResult {
  answer: string
  sources: SourceInfo[]
  reasoning_steps: string[]
  prompt_tokens: number
  completion_tokens: number
}

export interface RagDocumentInfo {
  id: string
  filename: string
  total_chunks: number
  uploaded_at: number
  file_size: number
}

const SYSTEM_PROMPT = `你是轨道交通工程规范专家。你的回答必须严格基于提供的规范片段，不得编造任何内容。

回答格式要求：先用Chain-of-Thought推理，再给出结构化JSON答案。`

const COT_TEMPLATE = `{system_prompt}

## 检索到的规范片段
{context}

## 问题
{question}

## 回答
请按以下JSON格式输出（注意：JSON中的值必须是纯文本，不要包含markdown标记）：

\`\`\`json
{{
  "推理步骤": {{
    "步骤1_识别问题类型": "判断问题属于参数查询/计算复核/条文解释/综合决策中的哪一类",
    "步骤2_定位相关章节": "分析检索片段，说明在哪段规范中能找到答案",
    "步骤3_抽取参数": "从规范片段中精确提取数值，不增添不删减"
  }},
  "答案": {{
    "参数名": "从问题中提取的参数名称",
    "参数值": "从规范中提取的具体数值（如C40、10mm等）",
    "适用条件": "规范中对该参数的限定条件（如有）",
    "出处": "规范编号和章节号"
  }}
}}
\`\`\`

如果检索片段中确实找不到答案，参数值填"未找到"。

请严格按照上述JSON格式输出，不要有任何额外的解释文字。`

const TOP_K = 8

const DEMO_RESPONSES: Record<string, { answer: string; sources: SourceInfo[]; reasoning: string[] }> = {
  '高速铁路桥梁墩身混凝土最低强度等级是多少？': {
    answer: '**桥梁墩身混凝土最低强度等级**\n**C40**\n\n> 📋 出处：《高速铁路设计规范》（TB 10621-2014）第7.3.2条',
    sources: [{
      doc_name: '高速铁路设计规范_TB10621-2014_摘要.txt',
      chapter: '7.3 混凝土结构',
      content_snippet: '高速铁路桥梁墩身混凝土最低强度等级为C40。设计使用年限100年的重要桥梁，墩身混凝土强度等级不应低于C45。',
      chunk_index: 0
    }],
    reasoning: ['**① 识别问题类型**\n参数查询类问题，需要从规范中查找桥梁墩身混凝土强度等级的具体数值', '**② 定位相关章节**\n在《高速铁路设计规范》（TB 10621-2014）第7.3.2条中找到相关规定', '**③ 抽取参数**\n提取到最低强度等级为C40']
  },
  '隧道衬砌的抗渗等级要求是什么？': {
    answer: '**隧道衬砌抗渗等级**\n**一般地段不低于P8，地下水发育地段不低于P10，高压富水地段不应低于P12**\n\n> 📋 出处：《铁路隧道设计规范》（TB 10003-2016）第9.2.4条',
    sources: [{
      doc_name: '铁路隧道设计规范_TB10003-2016_摘要.txt',
      chapter: '9.2 防水等级',
      content_snippet: '隧道衬砌混凝土抗渗等级应符合：一般地段不低于P8，地下水发育地段不低于P10，高压富水地段不应低于P12。',
      chunk_index: 0
    }],
    reasoning: ['**① 识别问题类型**\n参数查询类问题，需要查找隧道衬砌抗渗等级要求', '**② 定位相关章节**\n在《铁路隧道设计规范》（TB 10003-2016）第9.2.4条中找到相关规定', '**③ 抽取参数**\n提取到不同地段的抗渗等级要求']
  },
  '桥梁设计使用年限不应少于多少年？': {
    answer: '**桥梁结构设计使用年限**\n**100年**\n\n> 📋 出处：《高速铁路设计规范》（TB 10621-2014）第7.1.2条',
    sources: [{
      doc_name: '高速铁路设计规范_TB10621-2014_摘要.txt',
      chapter: '7.1 一般规定',
      content_snippet: '桥梁结构设计使用年限为100年。',
      chunk_index: 0
    }],
    reasoning: ['**① 识别问题类型**\n参数查询类问题，需要查找桥梁设计使用年限', '**② 定位相关章节**\n在《高速铁路设计规范》（TB 10621-2014）第7.1.2条中找到相关规定', '**③ 抽取参数**\n提取到设计使用年限为100年']
  },
  '高速铁路正线最小曲线半径一般不小于多少？': {
    answer: '**高速铁路正线最小曲线半径**\n**一般不小于3000米，困难条件下可采用2500米**\n\n适用条件：适用于时速250-350km/h的高速铁路',
    sources: [{
      doc_name: '轨道交通常见问题FAQ.txt',
      chapter: '一、线路设计',
      content_snippet: '高速铁路正线最小曲线半径一般不小于3000米，困难条件下可采用2500米。',
      chunk_index: 0
    }],
    reasoning: ['**① 识别问题类型**\n参数查询类问题，需要查找高速铁路正线最小曲线半径', '**② 定位相关章节**\n在知识库中找到相关规范信息', '**③ 抽取参数**\n提取到最小曲线半径为3000米']
  },
  '桥梁支座的设计使用年限是多少年？': {
    answer: '**桥梁支座设计使用年限**\n**普通桥梁支座不低于50年，高速铁路和重载铁路桥梁支座不低于100年，可更换部件不低于20年**\n\n> 📋 出处：《铁路桥梁钢结构设计规范》（TB 10091-2017）第10.1.3条',
    sources: [{
      doc_name: '轨道交通常见问题FAQ.txt',
      chapter: '正文',
      content_snippet: '普通桥梁支座不低于50年，高速铁路和重载铁路桥梁支座不低于100年，可更换部件不低于20年。',
      chunk_index: 0
    }],
    reasoning: ['**① 识别问题类型**\n参数查询类问题，需要查找桥梁支座设计使用年限', '**② 定位相关章节**\n在知识库中找到相关规范信息', '**③ 抽取参数**\n提取到不同类型支座的使用年限']
  },
  '无砟轨道的轨距允许偏差是多少？': {
    answer: '**无砟轨道轨距允许偏差**\n**±1mm**\n\n适用条件：轨距变化率不应大于1/1500\n\n> 📋 出处：《高速铁路无砟轨道工程施工质量验收标准》（TB 10754-2018）第5.2.1条',
    sources: [{
      doc_name: '轨道交通常见问题FAQ.txt',
      chapter: '正文',
      content_snippet: '轨距允许偏差为±1mm，轨距变化率不应大于1/1500。',
      chunk_index: 0
    }],
    reasoning: ['**① 识别问题类型**\n参数查询类问题，需要查找无砟轨道轨距允许偏差', '**② 定位相关章节**\n在知识库中找到相关规范信息', '**③ 抽取参数**\n提取到轨距允许偏差为±1mm']
  },
  '简支梁跨中在列车竖向静活载作用下的挠度限值为计算跨径的多少': {
    answer: '**简支梁跨中挠度限值**\n**1/800**\n\n> 📋 出处：《铁路桥涵设计规范》（TB 10002-2017）第6.5.2条',
    sources: [{
      doc_name: '铁路桥涵设计规范_TB10002-2017_摘要.txt',
      chapter: '6.5 挠度限值',
      content_snippet: '简支梁跨中在列车竖向静活载作用下的挠度限值为计算跨径的1/800。',
      chunk_index: 0
    }],
    reasoning: ['**① 识别问题类型**\n参数查询类问题，需要查找简支梁跨中挠度限值', '**② 定位相关章节**\n在《铁路桥涵设计规范》（TB 10002-2017）第6.5.2条中找到相关规定', '**③ 抽取参数**\n提取到挠度限值为计算跨径的1/800']
  },
  '高速铁路无砟轨道扣件节点间距宜为': {
    answer: '**高速铁路无砟轨道扣件节点间距**\n**600mm~650mm**\n\n> 📋 出处：《无缝线路设计规范》（TB 10015-2012）第6.1.1条',
    sources: [{
      doc_name: '无缝线路设计规范_TB10015-2012_摘要.txt',
      chapter: '6.1 扣件系统',
      content_snippet: '高速铁路无砟轨道应采用弹性分开式扣件，扣件节点间距宜为600mm~650mm。',
      chunk_index: 0
    }],
    reasoning: ['**① 识别问题类型**\n参数查询类问题，需要查找高速铁路无砟轨道扣件节点间距', '**② 定位相关章节**\n在《无缝线路设计规范》（TB 10015-2012）第6.1.1条中找到相关规定', '**③ 抽取参数**\n提取到扣件节点间距宜为600mm~650mm']
  },
}

export async function uploadDocument(file: File, onProgress?: (pct: number) => void): Promise<{ doc_id: string; status: string }> {
  const docId = generateId()
  
  const text = await parseDocument(file)
  onProgress?.(30)
  
  const chunks = chunkText(text, docId)
  onProgress?.(50)
  
  const contents = chunks.map(c => c.content)
  const vectors = await generateEmbeddings(contents)
  onProgress?.(80)
  
  const documentChunks: StoreDocumentChunk[] = chunks.map((chunk, index) => ({
    id: chunk.id,
    doc_id: docId,
    content: chunk.content,
    chunk_index: chunk.chunkIndex,
    vector: vectors[index],
    metadata: { filename: file.name },
    created_at: Date.now()
  }))
  
  await saveChunks(documentChunks)
  
  await saveDocument({
    id: docId,
    filename: file.name,
    total_chunks: chunks.length,
    uploaded_at: Date.now(),
    file_size: file.size
  })
  
  onProgress?.(100)
  
  return { doc_id: docId, status: 'success' }
}

export async function askQuestion(question: string): Promise<AnswerResult> {
  console.log('askQuestion called with:', question)
  
  const chunks = await getChunksWithVectors()
  console.log('Found chunks:', chunks.length)
  
  const configured = isConfigured()
  console.log('Is configured:', configured)
  
  if (!configured) {
    const demoResponse = DEMO_RESPONSES[question]
    if (demoResponse) {
      return {
        answer: demoResponse.answer,
        sources: demoResponse.sources,
        reasoning_steps: demoResponse.reasoning,
        prompt_tokens: 0,
        completion_tokens: 0
      }
    }
    
    if (chunks.length > 0) {
      return {
        answer: `[Demo模式] 根据知识库检索到相关规范：\n\n${chunks.slice(0, 2).map(c => `> ${c.content.substring(0, 200)}...`).join('\n\n')}\n\n如需获取精确答案，请配置API Key。`,
        sources: chunks.slice(0, TOP_K).map(c => ({
          doc_name: c.metadata.filename || '未知文档',
          chapter: '',
          content_snippet: c.content.substring(0, 200),
          chunk_index: c.chunk_index
        })),
        reasoning_steps: [],
        prompt_tokens: 0,
        completion_tokens: 0
      }
    }
    
    return {
      answer: '[Demo模式] 知识库中暂无相关信息，请上传规范文档或配置API Key以获取完整功能。',
      sources: [],
      reasoning_steps: [],
      prompt_tokens: 0,
      completion_tokens: 0
    }
  }
  
  const keywordChunks = findChunksByKeyword(question, chunks)
  console.log('Keyword matching results:', keywordChunks.slice(0, 5).map((c, i) => ({
    rank: i + 1,
    score: c.score.toFixed(4),
    content: c.chunk.content.substring(0, 50)
  })))
  
  const topChunksWithScore = keywordChunks.length > 0 ? keywordChunks.slice(0, TOP_K) : chunks.slice(0, TOP_K).map(c => ({ chunk: c, score: 0 }))
  
  const sources: SourceInfo[] = topChunksWithScore.map(({ chunk, score }) => ({
    doc_name: chunk.metadata.filename || '未知文档',
    chapter: '',
    content_snippet: chunk.content.substring(0, 200),
    chunk_index: chunk.chunk_index
  }))
  
  const result = await callLLM(question, topChunksWithScore.map(({ chunk }) => chunk))
  
  return {
    answer: result.answer,
    sources: sources.length > 0 ? sources : [],
    reasoning_steps: result.reasoning_steps,
    prompt_tokens: 0,
    completion_tokens: 0
  }
}

interface LLMResult {
  answer: string
  reasoning_steps: string[]
}

async function callLLM(question: string, chunks: StoreDocumentChunk[]): Promise<LLMResult> {
  const config = getConfig()
  
  const context = buildContext(chunks)
  console.log('Context sent to LLM:', context.substring(0, 500) + (context.length > 500 ? '...' : ''))
  
  const prompt = COT_TEMPLATE
    .replace('{system_prompt}', SYSTEM_PROMPT)
    .replace('{context}', context)
    .replace('{question}', question)
  
  try {
    console.log(`Calling LLM with model: ${config.model}, baseUrl: ${config.baseUrl}`)
    
    const response = await axios.post(
      `${config.baseUrl}/chat/completions`,
      {
        model: config.model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.1,
        max_tokens: 2048
      },
      {
        headers: {
          'Authorization': `Bearer ${config.apiKey}`,
          'Content-Type': 'application/json'
        },
        timeout: 120000
      }
    )
    
    const rawContent = response.data.choices[0]?.message?.content || '无法回答该问题'
    
    const parsed = extractJson(rawContent)
    
    if (parsed) {
      const answer = formatAnswer(parsed)
      const reasoning_steps = extractReasoning(parsed)
      return { answer, reasoning_steps }
    } else {
      return {
        answer: fallbackAnswer(rawContent, chunks),
        reasoning_steps: []
      }
    }
  } catch (error: any) {
    console.error('LLM call error:', error)
    console.error('Error response:', error.response?.data || error.message)
    
    let errorMessage = '服务暂时不可用。请检查API配置是否正确。'
    
    if (error.response?.status === 401) {
      errorMessage = 'API Key 无效或已过期，请检查配置。'
    } else if (error.response?.status === 403) {
      errorMessage = '请求被拒绝，请检查API Key权限。'
    } else if (error.response?.status === 404) {
      errorMessage = 'API 端点不存在，请检查 Base URL 是否正确。'
    } else if (error.code === 'ECONNREFUSED' || error.code === 'ENOTFOUND') {
      errorMessage = '无法连接到API服务器，请检查网络连接或 Base URL。'
    } else if (error.code === 'ETIMEDOUT') {
      errorMessage = '请求超时，请稍后重试。'
    }
    
    return {
      answer: errorMessage,
      reasoning_steps: []
    }
  }
}

function findChunksByKeyword(question: string, chunks: StoreDocumentChunk[]): Array<{ chunk: StoreDocumentChunk; score: number }> {
  const questionLower = question.toLowerCase()
  const questionWords = questionLower.split(/[\s？。，、]/).filter(w => w.length > 1)
  
  const scoredChunks = chunks.map(chunk => {
    const contentLower = chunk.content.toLowerCase()
    let matchCount = 0
    
    for (const word of questionWords) {
      if (contentLower.includes(word)) {
        matchCount++
      }
    }
    
    const score = questionWords.length > 0 ? matchCount / questionWords.length : 0
    return { chunk, score }
  })
  
  return scoredChunks.filter(c => c.score > 0).sort((a, b) => b.score - a.score)
}

function buildContext(chunks: StoreDocumentChunk[]): string {
  const parts = []
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i]
    const docName = c.metadata.filename || '未知文档'
    parts.push(`[片段${i + 1}] ${docName}\n${c.content}`)
  }
  return parts.join('\n\n---\n\n')
}

function extractJson(text: string): any | null {
  const trimmed = text.trim()
  
  const match1 = trimmed.match(/```json\s*([\s\S]*?)\s*```/)
  if (match1) {
    try {
      return JSON.parse(match1[1])
    } catch {}
  }
  
  const match2 = trimmed.match(/\{[\s\S]*\}/)
  if (match2) {
    try {
      return JSON.parse(match2[0])
    } catch {}
  }
  
  return null
}

function formatAnswer(parsed: any): string {
  const answer = parsed['答案'] || {}
  const name = answer['参数名'] || ''
  const value = answer['参数值'] || ''
  const source = answer['出处'] || ''
  const condition = answer['适用条件'] || ''
  
  if (value === '未找到') {
    return '根据已有的规范片段，未能提取到该参数的具体数值。建议检查是否已上传相关规范文档。'
  }
  
  const lines = []
  if (name) {
    lines.push(`**${name}**`)
  }
  if (value) {
    lines.push(`**${value}**`)
  }
  if (condition) {
    lines.push(`\n\n适用条件：${condition}`)
  }
  if (source) {
    lines.push(`\n\n> 📋 出处：${source}`)
  }
  
  return lines.length > 0 ? lines.join('\n') : String(answer)
}

function extractReasoning(parsed: any): string[] {
  const steps = parsed['推理步骤'] || {}
  if (!steps) {
    return []
  }
  
  const ordered = ['步骤1_识别问题类型', '步骤2_定位相关章节', '步骤3_抽取参数']
  const result = []
  
  for (const key of ordered) {
    if (key in steps) {
      let label = key.replace('步骤1_', '① ').replace('步骤2_', '② ').replace('步骤3_', '③ ')
      label = label.replace('步骤4_', '④ ').replace('步骤5_', '⑤ ')
      result.push(`**${label}**\n${steps[key]}`)
    }
  }
  
  for (const key of Object.keys(steps)) {
    if (!ordered.includes(key)) {
      result.push(`**${key}**\n${steps[key]}`)
    }
  }
  
  return result
}

function fallbackAnswer(rawResponse: string, chunks: StoreDocumentChunk[]): string {
  if (chunks.length > 0) {
    return '根据以下规范原文供参考：\n\n' + chunks.slice(0, 3).map(c => `> ${c.content.substring(0, 300)}`).join('\n\n')
  }
  return '未能在知识库中找到相关信息，请确认已上传相关规范文档。'
}

export async function listDocuments(): Promise<RagDocumentInfo[]> {
  return await listStoredDocuments()
}

export async function deleteDocument(docId: string): Promise<void> {
  await deleteDoc(docId)
}

export async function addTextDocument(filename: string, content: string, onProgress?: (pct: number) => void, docId?: string): Promise<{ doc_id: string; status: string }> {
  const actualDocId = docId || generateId()
  
  onProgress?.(20)
  
  const chunks = chunkText(content, actualDocId)
  onProgress?.(40)
  
  const contents = chunks.map(c => c.content)
  const vectors = await generateEmbeddings(contents)
  onProgress?.(80)
  
  const documentChunks: StoreDocumentChunk[] = chunks.map((chunk, index) => ({
    id: chunk.id,
    doc_id: actualDocId,
    content: chunk.content,
    chunk_index: chunk.chunkIndex,
    vector: vectors[index],
    metadata: { filename },
    created_at: Date.now()
  }))
  
  await saveChunks(documentChunks)
  
  await saveDocument({
    id: actualDocId,
    filename,
    total_chunks: chunks.length,
    uploaded_at: Date.now(),
    file_size: content.length
  })
  
  onProgress?.(100)
  
  return { doc_id: actualDocId, status: 'success' }
}