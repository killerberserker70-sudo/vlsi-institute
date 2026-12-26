const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { initDatabase } = require('./src/db');
const { createHandler } = require('./src/app');

const isVercel = Boolean(process.env.VERCEL);
const PORT = Number(process.env.PORT) || 3000;
const DEFAULT_DATA_DIR = isVercel
  ? path.join(os.tmpdir(), 'electronics-vlsi-institute')
  : path.join(__dirname, 'data');
const DB_PATH = process.env.DB_PATH || path.join(DEFAULT_DATA_DIR, 'institute.db');
const UPLOADS_DIR = process.env.UPLOADS_DIR || path.join(DEFAULT_DATA_DIR, 'uploads');

const db = initDatabase(DB_PATH, UPLOADS_DIR);
const handler = createHandler(db, { uploadsDir: UPLOADS_DIR });

if (require.main === module && !isVercel) {
  const server = http.createServer(handler);
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Electronics VLSI Institute running at http://127.0.0.1:${PORT}`);
  });
}

module.exports = handler;
