const path = require('node:path');
const { initDatabase } = require('./src/db');
const { createApp } = require('./src/app');

const PORT = Number(process.env.PORT) || 3000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'institute.db');
const UPLOADS_DIR = process.env.UPLOADS_DIR || path.join(__dirname, 'data', 'uploads');

const db = initDatabase(DB_PATH, UPLOADS_DIR);
const server = createApp(db, { uploadsDir: UPLOADS_DIR });

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Electronics VLSI Institute running at http://127.0.0.1:${PORT}`);
});
