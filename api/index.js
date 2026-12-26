const os = require('node:os');
const path = require('node:path');
const { initDatabase } = require('../src/db');
const { createHandler } = require('../src/app');

let cachedHandler = null;

function getHandler() {
  if (!cachedHandler) {
    const dataDir = path.join(os.tmpdir(), 'electronics-vlsi-institute');
    const dbPath = process.env.DB_PATH || path.join(dataDir, 'institute.db');
    const uploadsDir = process.env.UPLOADS_DIR || path.join(dataDir, 'uploads');
    const db = initDatabase(dbPath, uploadsDir);
    cachedHandler = createHandler(db, { uploadsDir });
  }
  return cachedHandler;
}

module.exports = (req, res) => getHandler()(req, res);
module.exports.config = {
  api: {
    bodyParser: false
  }
};
