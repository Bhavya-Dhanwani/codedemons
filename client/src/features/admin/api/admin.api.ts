import axios, { type AxiosError, type AxiosProgressEvent } from 'axios'
import { api } from '../../../shared/api/api'
import type { Item } from '../config/resources'

// from the server: `fields` = multipart POST (ImageKit, Cloudinary); without them a plain PUT (R2)
type UploadAuth = { url: string; fields?: Record<string, string>; fileUrl?: string; maxMB: { image: number; video: number } }

/**
 * Every upload goes straight from the browser to the active storage account; our server only signs the request.
 * Returns the file's public URL.
 */
async function upload(file: File, onProgress: (p: number) => void) {
  const auth = await api.get<UploadAuth>('/admin/upload-auth', { name: file.name })
  const onUploadProgress = (e: AxiosProgressEvent) => { if (e.total) onProgress(e.loaded / e.total) }
  const kind = file.type.startsWith('video/') ? 'video' : 'image'
  if (file.size > auth.maxMB[kind] * 1024 * 1024) throw new Error(`Too big: ${kind}s can be up to ${auth.maxMB[kind]} MB on this storage account. Compress it first.`)
  try {
    // plain axios: the storage service is not our API, so no envelope and no token
    if (!auth.fields) {
      await axios.put(auth.url, file, { headers: { 'Content-Type': file.type }, onUploadProgress })
      return auth.fileUrl!
    }
    const fd = new FormData()
    for (const [k, v] of Object.entries(auth.fields)) fd.append(k, v)
    fd.append('file', file)
    const { data } = await axios.post<{ url: string; secure_url?: string }>(auth.url, fd, { onUploadProgress })
    return data.secure_url ?? data.url
  } catch (e) {
    const data = (e as AxiosError<{ message?: string; error?: { message?: string } }>).response?.data
    throw new Error(data?.message || data?.error?.message || 'Upload failed, check your connection')
  }
}

export const adminApi = {
  list: (path: string) => api.get<Item[]>(path),
  save: (path: string, id: string | undefined, body: object) => (id ? api.put(`${path}/${id}`, body) : api.post(path, body)),
  remove: (path: string, id: string) => api.del(`${path}/${id}`),
  reorder: (path: string, ids: string[]) => api.put(`${path}/order`, { ids }),
  upload,
}
