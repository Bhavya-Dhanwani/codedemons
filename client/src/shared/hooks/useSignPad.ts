import { useRef, useState, type ChangeEvent, type PointerEvent } from 'react'
import type { Signature } from '../types/content'

export type SignMode = 'draw' | 'type' | 'upload'

const W = 600, H = 180
const INK = '#0d0d12'
// handwriting fonts already on the device (Windows, Apple, Android), so nothing is downloaded
const SCRIPT = '"Segoe Script", "Snell Roundhand", "Brush Script MT", "Dancing Script", cursive'
const MAX_CHARS = 90_000 // the server's limit for the PNG data URL

/**
 * A signature on a 600x180 canvas: drawn by hand, generated from the typed name, or from an uploaded photo.
 * `sign` hands back a PNG data URL whichever way it was made.
 */
export function useSignPad(onSign: (s: Signature) => void) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const drawing = useRef(false)
  const [mode, setMode] = useState<SignMode>('draw')
  const [drawn, setDrawn] = useState(false)
  const [name, setName] = useState('')
  const [agree, setAgree] = useState(false)
  const [error, setError] = useState('')

  const context = () => canvas.current!.getContext('2d')!
  const clear = () => { context().clearRect(0, 0, W, H); setDrawn(false); setError('') }

  /** Write the name in a handwriting font, shrunk until it fits. */
  const write = (text: string) => {
    clear()
    if (!text) return
    const ctx = context()
    let size = 76
    do ctx.font = `${size}px ${SCRIPT}`
    while (ctx.measureText(text).width > W - 40 && (size -= 4) > 20)
    ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillText(text, W / 2, H / 2, W - 40)
    setDrawn(true)
  }

  /** Fit a picture of a signature into the box, dropping the paper behind it. */
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0]
    e.target.value = ''
    if (!picked) return
    clear()
    const img = await createImageBitmap(picked).catch(() => null)
    if (!img) return setError("That file isn't a picture we can read. Use a PNG or JPG.")
    const scale = Math.min(W / img.width, H / img.height)
    const ctx = context()
    ctx.drawImage(img, (W - img.width * scale) / 2, (H - img.height * scale) / 2, img.width * scale, img.height * scale)
    removePaper(ctx, Math.round((W - img.width * scale) / 2), Math.round((H - img.height * scale) / 2), Math.max(1, Math.round(img.width * scale)), Math.max(1, Math.round(img.height * scale)))
    setDrawn(true)
  }

  const pos = (e: PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect()
    return [(e.clientX - r.left) * (W / r.width), (e.clientY - r.top) * (H / r.height)] as const
  }
  const onPointerDown = (e: PointerEvent) => {
    if (mode !== 'draw') return
    const ctx = context()
    ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = INK
    ctx.beginPath(); ctx.moveTo(...pos(e))
    drawing.current = true
    canvas.current!.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e: PointerEvent) => {
    if (!drawing.current) return
    const ctx = context()
    ctx.lineTo(...pos(e)); ctx.stroke()
    setDrawn(true)
  }
  const onPointerUp = () => { drawing.current = false }

  const sign = () => {
    const image = canvas.current!.toDataURL('image/png')
    if (image.length > MAX_CHARS) return setError('That picture is too detailed. Crop it close to the signature, on plain white paper.')
    onSign({ name: name.trim(), image })
  }

  return {
    canvas, file, onFile, pad: { onPointerDown, onPointerMove, onPointerUp },
    mode, setMode: (m: SignMode) => { setMode(m); if (m === 'type') write(name.trim()); else clear() },
    drawn, clear, name, setName: (n: string) => { setName(n); if (mode === 'type') write(n.trim()) },
    agree, setAgree, sign, error,
    ready: drawn && name.trim().length > 1 && agree,
  }
}

/** Make everything close to the paper's brightness transparent and the rest ink. Already transparent pictures are left alone. */
function removePaper(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const pixels = ctx.getImageData(x, y, w, h)
  const d = pixels.data
  const light = new Float32Array(d.length / 4)
  let total = 0
  for (let i = 0; i < light.length; i++) {
    if (d[i * 4 + 3] < 250) return
    total += light[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]
  }
  const cut = (total / light.length) * 0.75 // paper fills most of the photo, so ink is well below the average
  for (let i = 0; i < light.length; i++) d.set(light[i] < cut ? [13, 13, 18, 255] : [0, 0, 0, 0], i * 4)
  ctx.putImageData(pixels, x, y)
}
