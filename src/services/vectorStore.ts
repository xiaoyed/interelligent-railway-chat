const DB_NAME = 'RailTransitQA'
const DB_VERSION = 1
const CHUNKS_STORE = 'chunks'
const DOCUMENTS_STORE = 'documents'

export interface DocumentChunk {
  id: string
  doc_id: string
  content: string
  chunk_index: number
  vector: number[] | null
  metadata: Record<string, string>
  created_at: number
}

export interface DocumentInfo {
  id: string
  filename: string
  total_chunks: number
  uploaded_at: number
  file_size: number
}

async function getDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result)
    
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result
      
      if (!db.objectStoreNames.contains(CHUNKS_STORE)) {
        const chunkStore = db.createObjectStore(CHUNKS_STORE, { keyPath: 'id' })
        chunkStore.createIndex('doc_id', 'doc_id', { unique: false })
        chunkStore.createIndex('created_at', 'created_at', { unique: false })
      }
      
      if (!db.objectStoreNames.contains(DOCUMENTS_STORE)) {
        const docStore = db.createObjectStore(DOCUMENTS_STORE, { keyPath: 'id' })
        docStore.createIndex('uploaded_at', 'uploaded_at', { unique: false })
      }
    }
  })
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function saveChunks(chunks: DocumentChunk[]): Promise<void> {
  const db = await getDB()
  const tx = db.transaction([CHUNKS_STORE], 'readwrite')
  for (const chunk of chunks) {
    tx.objectStore(CHUNKS_STORE).put(chunk)
  }
  await transactionDone(tx)
}

export async function saveDocument(doc: DocumentInfo): Promise<void> {
  const db = await getDB()
  const tx = db.transaction([DOCUMENTS_STORE], 'readwrite')
  tx.objectStore(DOCUMENTS_STORE).put(doc)
  await transactionDone(tx)
}

export async function getChunksWithVectors(): Promise<DocumentChunk[]> {
  const db = await getDB()
  const tx = db.transaction([CHUNKS_STORE], 'readonly')
  const request = tx.objectStore(CHUNKS_STORE).getAll()
  return new Promise((resolve, reject) => {
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const chunks = request.result as DocumentChunk[]
      resolve(chunks.filter(c => c.vector && c.vector.length > 0))
    }
  })
}

export async function getChunksByDocId(docId: string): Promise<DocumentChunk[]> {
  const db = await getDB()
  const tx = db.transaction([CHUNKS_STORE], 'readonly')
  const index = tx.objectStore(CHUNKS_STORE).index('doc_id')
  const request = index.getAll(docId)
  return new Promise((resolve, reject) => {
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result as DocumentChunk[])
  })
}

export async function listStoredDocuments(): Promise<DocumentInfo[]> {
  const db = await getDB()
  const tx = db.transaction([DOCUMENTS_STORE], 'readonly')
  const request = tx.objectStore(DOCUMENTS_STORE).getAll()
  return new Promise((resolve, reject) => {
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const docs = request.result as DocumentInfo[]
      resolve(docs.sort((a, b) => b.uploaded_at - a.uploaded_at))
    }
  })
}

export async function getDocument(docId: string): Promise<DocumentInfo | undefined> {
  const db = await getDB()
  const tx = db.transaction([DOCUMENTS_STORE], 'readonly')
  const request = tx.objectStore(DOCUMENTS_STORE).get(docId)
  return new Promise((resolve, reject) => {
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result as DocumentInfo | undefined)
  })
}

export async function deleteDocument(docId: string): Promise<void> {
  const db = await getDB()
  
  const chunksTx = db.transaction([CHUNKS_STORE], 'readwrite')
  const chunkIndex = chunksTx.objectStore(CHUNKS_STORE).index('doc_id')
  const chunks = await new Promise<DocumentChunk[]>((resolve, reject) => {
    const request = chunkIndex.getAll(docId)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result as DocumentChunk[])
  })
  
  for (const chunk of chunks) {
    chunksTx.objectStore(CHUNKS_STORE).delete(chunk.id)
  }
  await transactionDone(chunksTx)
  
  const docTx = db.transaction([DOCUMENTS_STORE], 'readwrite')
  docTx.objectStore(DOCUMENTS_STORE).delete(docId)
  await transactionDone(docTx)
}

export async function clearAll(): Promise<void> {
  const db = await getDB()
  const tx = db.transaction([CHUNKS_STORE, DOCUMENTS_STORE], 'readwrite')
  tx.objectStore(CHUNKS_STORE).clear()
  tx.objectStore(DOCUMENTS_STORE).clear()
  await transactionDone(tx)
}

export async function countChunks(): Promise<number> {
  const db = await getDB()
  const tx = db.transaction([CHUNKS_STORE], 'readonly')
  const request = tx.objectStore(CHUNKS_STORE).count()
  return new Promise((resolve, reject) => {
    request.onerror = () => reject(request.error)
    request.onsuccess = () => resolve(request.result as number)
  })
}