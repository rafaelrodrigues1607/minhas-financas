// Arquivo para leitura por IA: PDF (como antes) ou uma ou mais imagens (foto/print da fatura ou do extrato).
// As imagens são reduzidas no aparelho para caber no limite de envio do servidor (~4 MB).

// Da seleção do <input type="file" multiple>: o PDF, ou um "pacote" { name, size, images } com até 8 imagens
export function pickUpload(fileList) {
  const fs = [...(fileList || [])]
  if (!fs.length) return null
  const imgs = fs.filter(f => /^image\//.test(f.type)).slice(0, 8)
  if (imgs.length) return { name: imgs.length === 1 ? imgs[0].name : `${imgs.length} imagens`, size: imgs.reduce((a, f) => a + f.size, 0), images: imgs }
  return fs[0]
}

const toBase64 = blob => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => bad(new Error('Não consegui ler o arquivo.')); r.readAsDataURL(blob) })

async function shrink(file, maxSide, quality) {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error(`Não consegui abrir a imagem ${file.name}.`)); i.src = url })
    const k = Math.min(1, maxSide / Math.max(img.width, img.height))
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height)
    return await new Promise(ok => c.toBlob(ok, 'image/jpeg', quality))
  } finally { URL.revokeObjectURL(url) }
}

// Corpo do envio: { pdfBase64 } ou { images: [{ media_type, data }] }
export async function uploadPayload(file) {
  if (!file.images) {
    const buf = new Uint8Array(await file.arrayBuffer()); let bin = ''
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000))
    return { pdfBase64: btoa(bin) }
  }
  // tenta manter legível; se passar do limite, reduz mais
  for (const [side, q] of [[2000, 0.85], [1600, 0.75], [1300, 0.65]]) {
    const blobs = await Promise.all(file.images.map(f => shrink(f, side, q)))
    if (blobs.reduce((a, b) => a + b.size, 0) <= 3.2 * 1024 * 1024 || side === 1300) {
      return { images: await Promise.all(blobs.map(async b => ({ media_type: 'image/jpeg', data: await toBase64(b) }))) }
    }
  }
}
