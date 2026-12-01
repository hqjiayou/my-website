import { useRef, useState, type ChangeEvent, type ClipboardEvent as ReactClipboardEvent } from 'react'

import {
  MAX_DOCUMENTS,
  MAX_IMAGES,
  readDocumentFiles,
  readImageFiles,
  type PendingDocument,
  type PendingImage,
} from './chatAttachments'

/**
 * 聊天附件：待发图片/文件、压缩态与错误文案。
 * sending/compressing 用 ref 门闩，避免粘贴与选文件在流式期间重入。
 */
export function useChatAttachments(options: { isSendBlocked: () => boolean }) {
  const [pending, setPending] = useState<PendingImage[]>([])
  const [pendingDocs, setPendingDocs] = useState<PendingDocument[]>([])
  const [attachError, setAttachError] = useState<string | null>(null)
  const [compressing, setCompressing] = useState(false)
  const compressingRef = useRef(false)

  async function takeImages(files: File[]) {
    if (files.length === 0 || options.isSendBlocked() || compressingRef.current) return
    if (pending.length >= MAX_IMAGES) {
      setAttachError('最多附加 3 張圖片')
      return
    }
    compressingRef.current = true
    setCompressing(true)
    setAttachError(null)
    let result: { added: PendingImage[]; error: string | null } = { added: [], error: null }
    try {
      result = await readImageFiles(files, pending.length)
    } finally {
      compressingRef.current = false
      setCompressing(false)
    }
    if (result.added.length > 0) setPending((current) => [...current, ...result.added].slice(0, MAX_IMAGES))
    if (result.error) setAttachError(result.error)
  }

  async function takeDocuments(files: File[]) {
    if (files.length === 0 || options.isSendBlocked()) return
    if (pendingDocs.length >= MAX_DOCUMENTS) {
      setAttachError('最多附加 3 份文件')
      return
    }
    setAttachError(null)
    const { added, error } = await readDocumentFiles(files, pendingDocs.length)
    if (added.length > 0) setPendingDocs((current) => [...current, ...added].slice(0, MAX_DOCUMENTS))
    if (error) setAttachError(error)
  }

  async function onPickFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    await takeImages(files)
  }

  async function onPickDocuments(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    await takeDocuments(files)
  }

  function onPasteFiles(event: ReactClipboardEvent<HTMLTextAreaElement>) {
    if (options.isSendBlocked() || compressingRef.current) return
    const files = Array.from(event.clipboardData?.files ?? [])
    if (files.length === 0) return
    const images = files.filter((file) => file.type.startsWith('image/'))
    const others = files.filter((file) => !file.type.startsWith('image/'))
    event.preventDefault()
    if (images.length > 0) void takeImages(images)
    if (others.length > 0) void takeDocuments(others)
  }

  function clearPendingImages() {
    setPending([])
  }

  function clearPendingDocs() {
    setPendingDocs([])
  }

  function clearAllPending() {
    setPending([])
    setPendingDocs([])
  }

  function removePendingImage(id: string) {
    setPending((current) => current.filter((item) => item.id !== id))
    setAttachError(null)
  }

  function removePendingDoc(id: string) {
    setPendingDocs((current) => current.filter((item) => item.id !== id))
    setAttachError(null)
  }

  return {
    pending,
    pendingDocs,
    attachError,
    setAttachError,
    compressing,
    compressingRef,
    takeImages,
    takeDocuments,
    onPickFiles,
    onPickDocuments,
    onPasteFiles,
    clearPendingImages,
    clearPendingDocs,
    clearAllPending,
    removePendingImage,
    removePendingDoc,
    setPending,
    setPendingDocs,
  }
}
