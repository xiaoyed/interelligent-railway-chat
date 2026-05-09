import { useState, useEffect, useRef } from 'react'
import { uploadDocument, listDocuments, deleteDocument } from '../services/ragService'
import { useKnowledgeStore } from '../store/knowledgeStore'
import { getChunksByDocId } from '../services/vectorStore'
import { clearAll } from '../services/vectorStore'
import { generateKnowledgeDocuments } from '../services/sampleData'

interface UploadItem {
  file: File
  progress: number
  status: 'uploading' | 'done' | 'error'
}

export default function KnowledgePage() {
  const { documents, isLoading, setDocuments, setLoading } = useKnowledgeStore()
  const [uploadItems, setUploadItems] = useState<UploadItem[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [viewDoc, setViewDoc] = useState<{ filename: string; content: string } | null>(null)

  useEffect(() => {
    loadDocuments()
  }, [])

  const loadDocuments = async () => {
    setLoading(true)
    try {
      const docs = await listDocuments()
      // 转换为 store 期望的格式
      const formattedDocs = docs.map(doc => ({
        id: doc.id,
        filename: doc.filename,
        file_size: doc.file_size,
        file_type: 'TXT',
        status: 'ready',
        chunk_count: doc.total_chunks,
        uploaded_at: new Date(doc.uploaded_at).toISOString(),
        processed_at: new Date(doc.uploaded_at).toISOString(),
      }))
      setDocuments(formattedDocs)
    } catch (e) {
      console.error('加载文档失败:', e)
      setDocuments([])
    } finally {
      setLoading(false)
    }
  }

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return

    const items: UploadItem[] = Array.from(files).map((file) => ({
      file,
      progress: 0,
      status: 'uploading' as const,
    }))
    setUploadItems((prev) => [...prev, ...items])

    for (let i = 0; i < items.length; i++) {
      const idx = uploadItems.length + i
      try {
        await uploadDocument(items[i].file, (pct) => {
          setUploadItems((prev) => {
            const updated = [...prev]
            if (updated[idx]) {
              updated[idx] = { ...updated[idx], progress: pct }
            }
            return updated
          })
        })
        setUploadItems((prev) => {
          const updated = [...prev]
          if (updated[idx]) {
            updated[idx] = { ...updated[idx], status: 'done' }
          }
          return updated
        })
      } catch {
        setUploadItems((prev) => {
          const updated = [...prev]
          if (updated[idx]) {
            updated[idx] = { ...updated[idx], status: 'error' }
          }
          return updated
        })
      }
    }

    setUploadItems((prev) => prev.filter((item) => item.status === 'uploading'))
    await loadDocuments()
  }

  const handleDelete = async (docId: string) => {
    try {
      await deleteDocument(docId)
      await loadDocuments()
    } catch {
      console.error('删除失败')
    }
  }

  const handleReset = async () => {
    if (!window.confirm('确定要重置知识库吗？这将删除所有文档并重新加载示例数据。')) {
      return
    }
    
    try {
      setLoading(true)
      await clearAll()
      
      const sampleDocs = generateKnowledgeDocuments()
      const { addTextDocument } = await import('../services/ragService')
      
      for (let i = 0; i < sampleDocs.length; i++) {
        const doc = sampleDocs[i]
        const docId = `demo-doc-${i}`
        console.log(`正在重置文档: ${doc.filename}`)
        await addTextDocument(doc.filename, doc.content, undefined, docId)
      }
      
      console.log('知识库重置完成!')
      await loadDocuments()
    } catch (e) {
      console.error('重置知识库失败:', e)
    } finally {
      setLoading(false)
    }
  }

  const handleView = async (docId: string, filename: string) => {
    try {
      const chunks = await getChunksByDocId(docId)
      const content = chunks.map(c => c.content).join('\n\n')
      setViewDoc({ filename, content })
    } catch {
      console.error('加载文档内容失败')
    }
  }

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr)
    return date.toLocaleString('zh-CN', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  const statusBadge = (status: string) => {
    const map: Record<string, { label: string; className: string }> = {
      ready: { label: '已完成', className: 'bg-green-50 text-green-700' },
      processing: { label: '处理中', className: 'bg-blue-50 text-blue-700' },
      error: { label: '失败', className: 'bg-red-50 text-red-700' },
      processed: { label: '已处理', className: 'bg-green-50 text-green-700' },
    }
    const info = map[status] || { label: status, className: 'bg-slate-50 text-slate-600' }
    return (
      <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${info.className}`}>
        {info.label}
      </span>
    )
  }

  return (
    <div className="h-full max-w-5xl mx-auto flex flex-col px-6 py-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-lg font-semibold text-slate-800">知识库管理</h2>
          <p className="text-sm text-slate-400 mt-0.5">系统预置轨道交通知识库，支持上传自定义工程规范文档</p>
        </div>
        <div className="flex gap-3">
          <button
            onClick={handleReset}
            className="bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg px-4 py-2 text-sm font-medium transition-colors"
          >
            重置知识库
          </button>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="bg-primary-600 hover:bg-primary-700 disabled:bg-slate-300 text-white rounded-lg px-4 py-2 text-sm font-medium transition-colors flex items-center gap-2"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            上传文档
          </button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.docx,.txt"
          multiple
          className="hidden"
          onChange={(e) => handleUpload(e.target.files)}
        />
      </div>

      {uploadItems.length > 0 && (
        <div className="mb-4 space-y-2">
          {uploadItems.map((item, i) => (
            <div key={i} className="bg-white border border-slate-200 rounded-xl p-3 flex items-center gap-3">
              <svg className="w-5 h-5 text-slate-400 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-slate-700 truncate">{item.file.name}</p>
                <div className="mt-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      item.status === 'error' ? 'bg-red-400' : item.status === 'done' ? 'bg-green-400' : 'bg-primary-500'
                    }`}
                    style={{ width: `${item.status === 'error' ? 100 : item.progress}%` }}
                  />
                </div>
              </div>
              <span className="text-xs text-slate-400 shrink-0">
                {item.status === 'error' ? '失败' : item.status === 'done' ? '✓' : `${item.progress}%`}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <table className="w-full">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50">
              <th className="text-left px-4 py-3 text-xs font-medium text-slate-500">文件名</th>
              <th className="text-left px-4 py-3 text-xs font-medium text-slate-500">大小</th>
              <th className="text-left px-4 py-3 text-xs font-medium text-slate-500">类型</th>
              <th className="text-left px-4 py-3 text-xs font-medium text-slate-500">状态</th>
              <th className="text-left px-4 py-3 text-xs font-medium text-slate-500">语义块数</th>
              <th className="text-left px-4 py-3 text-xs font-medium text-slate-500">上传时间</th>
              <th className="text-right px-4 py-3 text-xs font-medium text-slate-500">操作</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center text-sm text-slate-400">
                  加载中...
                </td>
              </tr>
            ) : documents.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-12 text-center">
                  <div className="flex flex-col items-center gap-2">
                    <svg className="w-10 h-10 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    <p className="text-sm text-slate-400">暂无文档，点击上传按钮添加规范文件</p>
                    <p className="text-xs text-slate-300">支持 PDF、Word、TXT 格式</p>
                  </div>
                </td>
              </tr>
            ) : (
              documents.map((doc) => (
                <tr key={doc.id} className="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                  <td className="px-4 py-3 text-sm text-slate-700 font-medium">
                    <div className="flex items-center gap-2">
                      {doc.id.startsWith('demo-doc-') && (
                        <svg className="w-4 h-4 text-blue-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                      )}
                      {doc.filename}
                      {doc.id.startsWith('demo-doc-') && (
                        <span className="text-xs text-blue-500 bg-blue-50 px-1.5 py-0.5 rounded">系统预置</span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-sm text-slate-500">{formatSize(doc.file_size)}</td>
                  <td className="px-4 py-3 text-sm text-slate-500 uppercase">{doc.file_type}</td>
                  <td className="px-4 py-3">{statusBadge(doc.status)}</td>
                  <td className="px-4 py-3 text-sm text-slate-500">{doc.chunk_count}</td>
                  <td className="px-4 py-3 text-sm text-slate-500">{formatDate(doc.uploaded_at)}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => handleView(doc.id, doc.filename)}
                        className="text-xs text-primary-500 hover:text-primary-700 transition-colors"
                      >
                        查看
                      </button>
                      <button
                        onClick={() => handleDelete(doc.id)}
                        className="text-xs text-slate-400 hover:text-red-500 transition-colors"
                      >
                        删除
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {viewDoc && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50" onClick={() => setViewDoc(null)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="text-lg font-semibold text-slate-800">{viewDoc.filename}</h3>
              <button onClick={() => setViewDoc(null)} className="text-slate-400 hover:text-slate-600">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-4">
              <div className="prose prose-sm max-w-none">
                <pre className="whitespace-pre-wrap text-sm text-slate-700 leading-relaxed font-sans bg-slate-50 rounded-lg p-4">
                  {viewDoc.content}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}