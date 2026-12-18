import { ZipReader, Uint8ArrayReader } from '@zip.js/zip.js'
import { readTable } from './elhub'

// Read values only. No formulas, macros, external relationships or embedded objects.
export async function readWorkbook(bytes: ArrayBuffer) {
  const zip = new ZipReader(new Uint8ArrayReader(new Uint8Array(bytes)), { useWebWorkers: false })
  try {
    const files = await zip.getEntries()
    if (files.length > 250) throw Error()
    let budget = 16 * 1024 * 1024
    async function xml(name: string) {
      const entry = files.find(f => f.filename === name)
      if (!entry || entry.directory || entry.encrypted || entry.uncompressedSize > budget) throw Error()
      const decoder = new TextDecoder('utf-8', { fatal: true })
      let text = ''
      await entry.getData(new WritableStream<Uint8Array>({
        write(chunk) {
          budget -= chunk.length
          if (budget < 0) throw Error()
          text += decoder.decode(chunk, { stream: true })
        },
      }), { checkSignature: true })
      text += decoder.decode()
      if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error()
      const doc = new DOMParser().parseFromString(text, 'application/xml')
      if (doc.querySelector('parsererror')) throw Error()
      return doc
    }
    const book = await xml('xl/workbook.xml')
    const sheet = Array.from(book.getElementsByTagNameNS('*','sheet'))
      .find(s => /^(time|timer|hour|hourly)$/i.test(s.getAttribute('name')?.trim() ?? ''))
    const id = sheet?.getAttribute('r:id')
    if (!id) throw Error()
    const rels = await xml('xl/_rels/workbook.xml.rels')
    const target = Array.from(rels.getElementsByTagNameNS('*','Relationship'))
      .find(r => r.getAttribute('Id') === id)?.getAttribute('Target')
    if (!target || !/^(?:\/xl\/)?worksheets\/sheet\d+\.xml$/.test(target)) throw Error()
    const strings = files.some(f => f.filename === 'xl/sharedStrings.xml')
      ? Array.from((await xml('xl/sharedStrings.xml')).getElementsByTagNameNS('*','si'), s => s.textContent ?? '')
      : []
    const data = await xml(target.startsWith('/') ? target.slice(1) : 'xl/' + target)
    const rows = Array.from(data.getElementsByTagNameNS('*','row'))
    if (rows.length > 100000 || data.getElementsByTagNameNS('*','f').length) throw Error()
    const lines = rows.map(row => Array.from(row.children, cell => {
      const raw = cell.textContent ?? ''
      const value = cell.getAttribute('t') === 's' ? strings[Number(raw)] : raw
      if (value == null || /[\n\r]/.test(value)) throw Error()
      return '"' + value.replaceAll('"','""') + '"'
    }).join(';'))
    return readTable(lines.join('\n'))
  } finally { await zip.close() }
}
