import fs from 'node:fs/promises'
import { recoverProject } from './recovery.mjs'

const [, , snapshot, parent] = process.argv
if (!snapshot || !parent) {
  console.error('Usage: node recover-project.mjs <snapshot.json> <existing-parent-directory>')
  process.exitCode = 1
} else {
  try {
    const data = JSON.parse(await fs.readFile(snapshot, 'utf8'))
    console.log('Verified project written to', await recoverProject(data, parent))
  } catch {
    console.error('Recovery failed. Check the snapshot and permissions. Discard any incomplete output.')
    process.exitCode = 1
  }
}
