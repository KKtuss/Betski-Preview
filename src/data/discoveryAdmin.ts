import type { BatchPreviewItem } from '../types/discovery'

export const createPreviewItem = (parentId: string): BatchPreviewItem => ({
  id: `${parentId}-vid-${Date.now()}`,
  sourceUrl: '',
  thumbnailUrl: '',
  volume: 100
})
