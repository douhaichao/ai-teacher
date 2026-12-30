import {readFile} from 'node:fs/promises'

// Only schema names chosen by the installer belong here. No request or deployment paths.
const root = new URL('../docs/script/', import.meta.url)

export async function readSQL(name) {
  if (!/^(?:[a-z]+\/)+\d{2}-[a-z0-9-]+\.sql$/.test(name)) throw Error('Invalid schema name')
  return readFile(new URL(name, root), 'utf8')
}
