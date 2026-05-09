export interface ParsedChunk {
  id: string
  content: string
  chunkIndex: number
}

const CHUNK_SIZE = 384
const CHUNK_OVERLAP = 50

const CHAPTER_PATTERN = /^(?:第[一二三四五六七八九十\d]+[章节条]|(?:[1-9]\d*(?:\.\d+)*)\s+|(?:[一二三四五六七八九十]+[、．.])|附录[一二三四五六七八九十]|[1-9]\d*\s*[\.、．](?:\s|$))/

export async function parseDocument(file: File): Promise<string> {
  const extension = file.name.split('.').pop()?.toLowerCase()
  
  if (extension === 'txt') {
    return await parseTxt(file)
  } else if (extension === 'docx') {
    return await parseDocx(file)
  } else if (extension === 'pdf') {
    return await parsePdf(file)
  } else {
    throw new Error(`不支持的文件格式: ${extension}`)
  }
}

async function parseTxt(file: File): Promise<string> {
  return await file.text()
}

async function parseDocx(file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer()
  const result = await extractTextFromDocx(arrayBuffer)
  return result
}

async function parsePdf(file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer()
  return await extractTextFromPdf(arrayBuffer)
}

async function extractTextFromDocx(arrayBuffer: ArrayBuffer): Promise<string> {
  const zip = await import('jszip')
  const doc = await zip.loadAsync(arrayBuffer)
  const content = await doc.file('word/document.xml')?.async('string')
  
  if (!content) {
    throw new Error('无法读取DOCX文件内容')
  }
  
  const parser = new DOMParser()
  const xmlDoc = parser.parseFromString(content, 'application/xml')
  
  const textNodes = xmlDoc.getElementsByTagName('w:t')
  let text = ''
  
  for (let i = 0; i < textNodes.length; i++) {
    text += textNodes[i].textContent || ''
    text += ' '
  }
  
  return text.trim()
}

async function extractTextFromPdf(arrayBuffer: ArrayBuffer): Promise<string> {
  try {
    const pdfjsLib = await import('pdfjs-dist')
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.0.379/pdf.worker.min.js'
    
    const typedArray = new Uint8Array(arrayBuffer)
    const pdf = await pdfjsLib.getDocument(typedArray).promise
    
    let text = ''
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i)
      const content = await page.getTextContent()
      content.items.forEach((item) => {
        if ('str' in item) {
          text += item.str + ' '
        }
      })
    }
    
    return text.trim()
  } catch (error) {
    console.error('PDF解析失败:', error)
    throw new Error('PDF解析失败，请尝试其他文件')
  }
}

function splitByChapter(text: string): Array<[string, string]> {
  const lines = text.split('\n')
  const sections: Array<[string, string]> = []
  let currentTitle = '正文'
  let currentContent: string[] = []

  for (const line of lines) {
    const stripped = line.trim()
    if (!stripped) continue

    if (CHAPTER_PATTERN.test(stripped) && stripped.length < 60) {
      if (currentContent.length > 0) {
        sections.push([currentTitle, currentContent.join('\n')])
      }
      currentTitle = stripped
      currentContent = []
    } else {
      currentContent.push(stripped)
    }
  }

  if (currentContent.length > 0) {
    sections.push([currentTitle, currentContent.join('\n')])
  }

  return sections
}

function chunkSection(content: string, chapter: string): string[] {
  const targetChars = CHUNK_SIZE * 2
  const overlapChars = CHUNK_OVERLAP * 2

  if (content.length <= targetChars) {
    return [content]
  }

  const chunks: string[] = []
  const paragraphs = content.split('\n').filter(p => p.trim())
  let current = ''
  let currentLen = 0

  for (const para of paragraphs) {
    const paraLen = para.length

    if (currentLen + paraLen > targetChars && current) {
      chunks.push(current)
      if (currentLen > overlapChars) {
        current = current.slice(-overlapChars) + '\n' + para
        currentLen = overlapChars + paraLen
      } else {
        current = para
        currentLen = paraLen
      }
    } else {
      current = current ? (current + '\n' + para) : para
      currentLen += paraLen
    }
  }

  if (current) {
    chunks.push(current)
  }

  return chunks
}

export function chunkText(text: string, docId: string): ParsedChunk[] {
  const sections = splitByChapter(text)
  const chunks: ParsedChunk[] = []

  for (const [sectionTitle, sectionContent] of sections) {
    if (!sectionContent.trim()) continue

    const subChunks = chunkSection(sectionContent, sectionTitle)
    for (const sc of subChunks) {
      chunks.push({
        id: `${docId}-${chunks.length}`,
        content: sc,
        chunkIndex: chunks.length
      })
    }
  }

  return chunks
}

export function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
}