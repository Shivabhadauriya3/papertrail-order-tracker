import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { createApp } from './app.js'
import { getDatabasePath } from './config.js'
import { openDatabase } from './db.js'

const databasePath = getDatabasePath()
mkdirSync(dirname(databasePath), { recursive: true })
const db = openDatabase(databasePath)
const port = Number(process.env.PORT ?? 3001)

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(`PORT must be a valid port number; received "${process.env.PORT}".`)
}

const server = createApp(db).listen(port, () => {
  console.log(`PaperTrail API listening on http://localhost:${port}`)
})

function closeServer(): void {
  server.close(() => {
    db.close()
    process.exit(0)
  })
}

process.on('SIGINT', closeServer)
process.on('SIGTERM', closeServer)
