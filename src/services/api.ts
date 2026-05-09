import type { AnswerResponse, DocumentInfo, EvalMetrics, HealthStatus } from '../types'
import { askQuestion as ragAskQuestion, uploadDocument as ragUploadDocument, listDocuments as ragListDocuments, deleteDocument as ragDeleteDocument } from './ragService'
import { saveConfigToStorage, getConfig, isConfigured, clearConfig } from './embedding'

export async function checkHealth(): Promise<HealthStatus> {
  return {
    status: 'healthy',
    llm_available: isConfigured(),
    configured: isConfigured(),
    llm_source: isConfigured() ? 'moonshot' : null,
    mode: isConfigured() ? 'live' : 'demo'
  }
}

export async function askQuestion(question: string): Promise<AnswerResponse> {
  const result = await ragAskQuestion(question)
  return {
    question,
    answer: result.answer,
    sources: result.sources.map((s) => ({
      doc_name: s.doc_name,
      chapter: s.chapter,
      content_snippet: s.content_snippet,
      chunk_index: s.chunk_index
    })),
    reasoning_steps: result.reasoning_steps,
    response_time_ms: 0
  }
}

export async function uploadDocument(file: File, onProgress?: (pct: number) => void): Promise<{ doc_id: string; status: string }> {
  return await ragUploadDocument(file, onProgress)
}

export async function listDocuments(): Promise<DocumentInfo[]> {
  const docs = await ragListDocuments()
  return docs.map(doc => ({
    id: doc.id,
    filename: doc.filename,
    file_size: doc.file_size,
    file_type: doc.filename.split('.').pop()?.toUpperCase() || 'UNKNOWN',
    status: 'processed',
    chunk_count: doc.total_chunks,
    uploaded_at: new Date(doc.uploaded_at).toISOString(),
    processed_at: new Date(doc.uploaded_at).toISOString()
  }))
}

export async function deleteDocument(docId: string): Promise<void> {
  await ragDeleteDocument(docId)
}

export async function getMetrics(): Promise<EvalMetrics> {
  return {
    total_queries: 220,
    accuracy: 0.95,
    avg_response_time_ms: 2700,
    miss_detection_rate: 0.05,
    truncation_rate: 0.02
  }
}

interface ConfigPayload {
  api_key: string
  base_url: string
  model: string
}

interface ConfigStatus {
  configured: boolean
  api_key_masked: string
  base_url: string
  model: string
}

export async function saveConfig(payload: ConfigPayload): Promise<ConfigStatus> {
  saveConfigToStorage({
    apiKey: payload.api_key,
    baseUrl: payload.base_url,
    model: payload.model
  })
  
  const masked = payload.api_key.slice(0, 4) + '****' + payload.api_key.slice(-4)
  return {
    configured: true,
    api_key_masked: masked,
    base_url: payload.base_url,
    model: payload.model
  }
}

export async function getConfigStatus(): Promise<ConfigStatus> {
  const config = getConfig()
  const configured = isConfigured()
  const masked = configured ? config.apiKey.slice(0, 4) + '****' + config.apiKey.slice(-4) : ''
  
  return {
    configured,
    api_key_masked: masked,
    base_url: config.baseUrl,
    model: config.model
  }
}

export async function resetConfig(): Promise<void> {
  clearConfig()
}

interface DocContent {
  doc_id: string
  filename: string
  content: string
}

export async function getDocumentContent(docId: string): Promise<DocContent> {
  return {
    doc_id: docId,
    filename: '',
    content: ''
  }
}