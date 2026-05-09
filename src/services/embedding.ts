import axios from 'axios'

export interface EmbeddingConfig {
  apiKey: string
  baseUrl: string
  model: string
}

const STORAGE_KEY = 'embedding_config'

function generateHashEmbedding(text: string): number[] {
  const words = text.toLowerCase().split(/\s+/).filter(w => w.length > 1)
  const embedding: number[] = []
  
  for (let i = 0; i < 768; i++) {
    let value = 0
    for (let j = 0; j < words.length; j++) {
      const word = words[j]
      for (let k = 0; k < word.length; k++) {
        value += word.charCodeAt(k) * (j + 1) * (k + 1) * (i + 1)
      }
    }
    embedding.push((value % 9973) / 9973)
  }
  
  const norm = Math.sqrt(embedding.reduce((sum, val) => sum + val * val, 0))
  if (norm === 0) return embedding
  return embedding.map(val => val / norm)
}

export function getConfig(): EmbeddingConfig {
  const stored = localStorage.getItem(STORAGE_KEY)
  if (stored) {
    try {
      return JSON.parse(stored)
    } catch {
      return getDefaultConfig()
    }
  }
  return getDefaultConfig()
}

function getDefaultConfig(): EmbeddingConfig {
  return {
    apiKey: '',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'moonshot-v1-8k',
  }
}

export function saveConfigToStorage(config: EmbeddingConfig): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config))
}

export function clearConfig(): void {
  localStorage.removeItem(STORAGE_KEY)
}

export function isConfigured(): boolean {
  const config = getConfig()
  return !!config.apiKey && config.apiKey.length > 0
}

export async function generateEmbedding(text: string): Promise<number[]> {
  return generateHashEmbedding(text)
}

export async function generateEmbeddings(texts: string[]): Promise<number[][]> {
  console.log(`generateEmbeddings using hash embedding, count: ${texts.length}`)
  return texts.map(text => generateHashEmbedding(text))
}

export function computeSimilarity(vec1: number[], vec2: number[]): number {
  if (vec1.length !== vec2.length) return 0
  
  let dotProduct = 0
  let norm1 = 0
  let norm2 = 0
  
  for (let i = 0; i < vec1.length; i++) {
    dotProduct += vec1[i] * vec2[i]
    norm1 += vec1[i] * vec1[i]
    norm2 += vec2[i] * vec2[i]
  }
  
  if (norm1 === 0 || norm2 === 0) return 0
  
  return dotProduct / (Math.sqrt(norm1) * Math.sqrt(norm2))
}