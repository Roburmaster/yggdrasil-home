import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

import { auditMonth } from '../frontend/src/utils/energyAudit.mjs'
export { auditMonth }

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { csv, rows, ...summary } = auditMonth(JSON.parse(await readFile(process.argv[2], 'utf8')))
  process.stdout.write(process.argv[3] === '--csv' ? csv : JSON.stringify(summary, null, 2) + '\n')
}
