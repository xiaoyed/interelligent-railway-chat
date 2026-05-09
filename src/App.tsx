import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useEffect, useState } from 'react'
import Layout from './components/Layout'
import ChatPage from './pages/ChatPage'
import KnowledgePage from './pages/KnowledgePage'
import EvalPage from './pages/EvalPage'
import { addTextDocument, listDocuments } from './services/ragService'
import { generateKnowledgeDocuments } from './services/sampleData'

function useInitializeKnowledge() {
  const [initialized, setInitialized] = useState(false)
  
  useEffect(() => {
    const setup = async () => {
      try {
        console.log('开始初始化知识库...')
        const docs = await listDocuments()
        console.log('现有文档数量:', docs.length)
        
        const sampleDocs = generateKnowledgeDocuments()
        
        for (let i = 0; i < sampleDocs.length; i++) {
          const doc = sampleDocs[i]
          const docId = `demo-doc-${i}`
          const hasDoc = docs.some(d => d.id === docId)
          
          if (!hasDoc) {
            console.log(`正在添加文档: ${doc.filename}`)
            await addTextDocument(doc.filename, doc.content, undefined, docId)
            console.log(`文档 ${doc.filename} 添加成功`)
          }
        }
        
        console.log('知识库初始化完成!')
        setInitialized(true)
      } catch (e) {
        console.error('初始化知识库失败:', e)
      }
    }
    
    if (!initialized) {
      setup()
    }
  }, [initialized])
  
  return initialized
}

export default function App() {
  useInitializeKnowledge()
  
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Navigate to="/chat" replace />} />
          <Route path="/chat" element={<ChatPage />} />
          <Route path="/knowledge" element={<KnowledgePage />} />
          <Route path="/eval" element={<EvalPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
