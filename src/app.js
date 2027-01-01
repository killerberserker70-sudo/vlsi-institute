const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');
const { hashPassword, verifyPassword } = require('./db');
const firebase = require('./firebase');
const { sendMailtrapCourseConfirmation } = require('./mailer');

function loadCourseForMail(db, courseId) {
  const row = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
  if (!row) return null;
  let syllabus = [];
  try {
    syllabus = JSON.parse(row.syllabus_json || '[]');
  } catch {
    syllabus = [];
  }
  return { ...row, syllabus };
}

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const DEFAULT_UPLOADS_DIR = path.join(__dirname, '..', 'data', 'uploads');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.ico': 'image/x-icon'
};

const ALLOWED_UPLOAD_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg', '.pdf', '.txt', '.md']);

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  if (req.body !== undefined) {
    try {
      if (Buffer.isBuffer(req.body)) {
        if (req.body.length > maxBytes) return Promise.reject(new Error('PAYLOAD_TOO_LARGE'));
        const raw = req.body.toString('utf8').trim();
        return Promise.resolve(raw ? JSON.parse(raw) : {});
      }
      if (typeof req.body === 'string') {
        if (Buffer.byteLength(req.body, 'utf8') > maxBytes) return Promise.reject(new Error('PAYLOAD_TOO_LARGE'));
        const raw = req.body.trim();
        return Promise.resolve(raw ? JSON.parse(raw) : {});
      }
      if (req.body && typeof req.body === 'object') {
        return Promise.resolve(req.body);
      }
      return Promise.resolve({});
    } catch {
      return Promise.reject(new Error('INVALID_JSON'));
    }
  }
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function formatCourseRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    orderNum: row.order_num,
    title: row.title,
    duration: row.duration,
    badge: row.badge,
    summary: row.summary,
    tools: row.tools,
    capstoneTitle: row.capstone_title,
    capstoneSummary: row.capstone_summary,
    nextBatch: row.next_batch,
    schedule: row.schedule,
    feeInr: row.fee_inr,
    syllabus: JSON.parse(row.syllabus_json)
  };
}

function getAuthenticatedUser(db, req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies.evi_session;
  if (!token) return null;

  const row = db.prepare(`
    SELECT u.id, u.name, u.email, u.phone, u.role, s.expires_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ?
  `).get(token);

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    token
  };
}

function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expiresAt);
  return {
    token,
    cookie: `evi_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 60 * 60}`
  };
}

function serveStatic(req, res, pathname) {
  const target = pathname === '/' ? '/index.html' : pathname;
  const safePath = path.normalize(target).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return true;
  }

  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    return false;
  }

  const ext = path.extname(fullPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType });
  fs.createReadStream(fullPath).pipe(res);
  return true;
}

function extractYoutubeId(rawUrl) {
  const input = String(rawUrl || '').trim();
  if (!input) return null;
  if (/^[A-Za-z0-9_-]{11}$/.test(input)) return input;
  try {
    const parsed = new URL(input);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const candidate = parsed.pathname.slice(1).split('/')[0];
      return /^[A-Za-z0-9_-]{11}$/.test(candidate) ? candidate : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      const vParam = parsed.searchParams.get('v');
      if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) return vParam;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['embed', 'shorts', 'live', 'v'].includes(parts[0])) {
        return /^[A-Za-z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function saveUploadedAttachment(uploadsDir, fileName, mimeType, dataBase64) {
  if (!fileName || !dataBase64) return null;
  const cleanName = path.basename(String(fileName)).replace(/[^A-Za-z0-9._-]/g, '_');
  const ext = path.extname(cleanName).toLowerCase();
  if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
    throw new Error('UNSUPPORTED_FILE_TYPE');
  }
  const base64Body = String(dataBase64).includes(',')
    ? String(dataBase64).split(',')[1]
    : String(dataBase64);
  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length === 0 || buffer.length > 8 * 1024 * 1024) {
    throw new Error('INVALID_FILE_SIZE');
  }
  fs.mkdirSync(uploadsDir, { recursive: true });
  const storedName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${cleanName}`;
  const fullPath = path.join(uploadsDir, storedName);
  fs.writeFileSync(fullPath, buffer);
  return {
    attachmentName: cleanName,
    attachmentPath: `/uploads/${storedName}`,
    attachmentMime: mimeType || MIME_TYPES[ext] || 'application/octet-stream',
    storedName,
    buffer
  };
}

async function safeFirestoreWrite(fn) {
  if (!firebase.isConfigured()) return;
  try {
    await fn();
  } catch (err) {
    console.error('Firestore sync error:', err.message);
  }
}

async function listLiveDemoVideos(db, courseTag = null) {
  if (firebase.isConfigured()) {
    try {
      const docs = await firebase.firestoreList('demo_videos', 200);
      const mapped = docs
        .map((d) => ({
          id: d.id !== undefined && d.id !== null ? d.id : d._docId,
          title: d.title || '',
          course_tag: d.course_tag || 'RTL Design',
          youtube_url: d.youtube_url || '',
          youtube_id: d.youtube_id || '',
          description: d.description || '',
          duration: d.duration || '',
          created_by: d.created_by || 'Member',
          created_by_email: d.created_by_email || '',
          created_at: d.created_at || ''
        }))
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      return courseTag && courseTag !== 'All'
        ? mapped.filter((v) => v.course_tag === courseTag)
        : mapped;
    } catch (err) {
      console.error('Firestore demo_videos list fallback:', err.message);
    }
  }
  return courseTag && courseTag !== 'All'
    ? db.prepare('SELECT * FROM demo_videos WHERE course_tag = ? ORDER BY id DESC').all(courseTag)
    : db.prepare('SELECT * FROM demo_videos ORDER BY id DESC').all();
}

async function listLiveAnnouncements(db) {
  if (firebase.isConfigured()) {
    try {
      const docs = await firebase.firestoreList('announcements', 200);
      if (docs.length > 0) {
        return docs
          .map((d) => ({
            id: d.id !== undefined && d.id !== null ? d.id : d._docId,
            title: d.title || '',
            category: d.category || 'Announcement',
            body: d.body || '',
            attachment_name: d.attachment_name || null,
            attachment_path: d.attachment_path || null,
            attachment_mime: d.attachment_mime || null,
            pinned: d.pinned ? 1 : 0,
            created_by: d.created_by || 'Member',
            created_by_email: d.created_by_email || '',
            created_at: d.created_at || ''
          }))
          .sort((a, b) => (b.pinned - a.pinned) || String(b.created_at).localeCompare(String(a.created_at)));
      }
    } catch (err) {
      console.error('Firestore announcements list fallback:', err.message);
    }
  }
  return db.prepare('SELECT * FROM announcements ORDER BY pinned DESC, id DESC').all();
}

async function serveUpload(res, pathname, uploadsDir) {
  const rel = pathname.slice('/uploads/'.length);
  const safeName = path.basename(decodeURIComponent(rel));
  if (!safeName || (safeName !== rel && decodeURIComponent(rel) !== safeName)) {
    res.writeHead(403);
    res.end('Forbidden');
    return true;
  }
  const fullPath = path.join(uploadsDir, safeName);
  if (fullPath.startsWith(uploadsDir) && fs.existsSync(fullPath) && !fs.statSync(fullPath).isDirectory()) {
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(fullPath).pipe(res);
    return true;
  }
  if (firebase.isConfigured()) {
    try {
      const doc = await firebase.firestoreGet('uploads', safeName);
      if (doc && doc.dataBase64) {
        const buf = Buffer.from(doc.dataBase64, 'base64');
        const ext = path.extname(safeName).toLowerCase();
        res.writeHead(200, {
          'Content-Type': doc.contentType || MIME_TYPES[ext] || 'application/octet-stream',
          'Cache-Control': 'public, max-age=86400'
        });
        res.end(buf);
        return true;
      }
    } catch (err) {
      console.error('Firestore upload fetch error:', err.message);
    }
  }
  return false;
}

function createHandler(db, options = {}) {
  const uploadsDir = options.uploadsDir || DEFAULT_UPLOADS_DIR;
  return async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const pathname = url.pathname;
      const method = req.method.toUpperCase();

      // Health check
      if (method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          service: 'electronics-vlsi-institute',
          storage: firebase.isConfigured() ? 'firestore' : 'sqlite',
          firebaseProject: firebase.getProjectId(),
          time: new Date().toISOString()
        });
      }

      // Public client configuration (Firebase Web SDK — no secrets)
      if (method === 'GET' && pathname === '/api/config') {
        return sendJson(res, 200, {
          firebase: firebase.getWebConfig(),
          firestoreConnected: firebase.isConfigured()
        });
      }

      // Full initial catalog
      if (method === 'GET' && pathname === '/api/catalog') {
        const courses = db.prepare('SELECT * FROM courses ORDER BY order_num ASC').all().map(formatCourseRow);
        const subjects = db.prepare('SELECT id, year, semester, code, title, credits, topics_json FROM ece_subjects ORDER BY year ASC, semester ASC, id ASC').all().map((s) => ({
          id: s.id,
          year: s.year,
          semester: s.semester,
          code: s.code,
          title: s.title,
          credits: s.credits,
          topics: JSON.parse(s.topics_json)
        }));
        const projects = db.prepare('SELECT * FROM projects').all().map((p) => ({
          id: p.id,
          trackLabel: p.track_label,
          courseId: p.course_id,
          title: p.title,
          summary: p.summary,
          specs: JSON.parse(p.specs_json),
          deliverables: JSON.parse(p.deliverables_json),
          codeSnippet: p.code_snippet
        }));
        const faculty = [
          {
            name: 'Swarnava Ghosh',
            initial: 'S',
            role: 'Senior RTL Engineer · 8 yrs',
            bio: 'Led ASIC RTL microarchitecture, CDC closure, and UVM verification across high-speed SerDes and SPI/I2C peripheral subsystems. Mentors every cohort with 1-on-1 code reviews and mock interviews.',
            specialties: ['Synthesisable SystemVerilog', 'SPI / I2C / AMBA Protocols', 'Lint & Yosys Synthesis', 'Interview Readiness']
          }
        ];
        const [demoVideos, announcements] = await Promise.all([
          listLiveDemoVideos(db),
          listLiveAnnouncements(db)
        ]);
        return sendJson(res, 200, { courses, subjects, projects, faculty, demoVideos, announcements });
      }

      // Courses list
      if (method === 'GET' && pathname === '/api/courses') {
        const courses = db.prepare('SELECT * FROM courses ORDER BY order_num ASC').all().map(formatCourseRow);
        return sendJson(res, 200, { courses });
      }

      // Single course
      if (method === 'GET' && pathname.startsWith('/api/courses/')) {
        const id = pathname.slice('/api/courses/'.length);
        const course = formatCourseRow(db.prepare('SELECT * FROM courses WHERE id = ?').get(id));
        if (!course) return sendJson(res, 404, { error: 'Course not found' });
        return sendJson(res, 200, { course });
      }

      // University Core 24 ECE subjects
      if (method === 'GET' && pathname === '/api/university-core') {
        const yearParam = url.searchParams.get('year');
        let rows;
        if (yearParam && ['1', '2', '3', '4'].includes(yearParam)) {
          rows = db.prepare('SELECT * FROM ece_subjects WHERE year = ? ORDER BY semester ASC, id ASC').all(Number(yearParam));
        } else {
          rows = db.prepare('SELECT * FROM ece_subjects ORDER BY year ASC, semester ASC, id ASC').all();
        }
        const subjects = rows.map((s) => ({
          id: s.id,
          year: s.year,
          semester: s.semester,
          code: s.code,
          title: s.title,
          credits: s.credits,
          topics: JSON.parse(s.topics_json)
        }));
        return sendJson(res, 200, { count: subjects.length, subjects });
      }

      // Certificate lookup
      if (method === 'GET' && pathname.startsWith('/api/certificates/')) {
        const certId = decodeURIComponent(pathname.slice('/api/certificates/'.length)).trim().toUpperCase();
        if (!certId) {
          return sendJson(res, 400, { error: 'Certificate ID is required' });
        }
        const cert = db.prepare('SELECT * FROM certificates WHERE UPPER(certificate_id) = ?').get(certId);
        if (!cert) {
          return sendJson(res, 404, { error: `No verified certificate found for ID "${certId}".` });
        }
        return sendJson(res, 200, { certificate: cert });
      }

      // Demo class booking + WhatsApp connect
      if (method === 'POST' && pathname === '/api/demo-bookings') {
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        const email = String(body.email || '').trim();
        const phone = String(body.phone || '').trim();
        const courseInterest = String(body.courseInterest || 'The Ultimate VLSI Roadmap').trim();
        const preferredSlot = String(body.preferredSlot || 'Next Weekend · 6:00 PM IST').trim();
        const message = String(body.message || '').trim();

        if (!name || (!email && !phone)) {
          return sendJson(res, 400, { error: 'Please provide your name and either an email address or phone number.' });
        }
        if (email && !email.includes('@')) {
          return sendJson(res, 400, { error: 'Please provide a valid email address.' });
        }

        const result = db.prepare(`
          INSERT INTO demo_bookings (name, email, phone, course_interest, preferred_slot, message, status)
          VALUES (?, ?, ?, ?, ?, ?, 'confirmed')
        `).run(name, email || 'not-provided@local', phone || 'Not provided', courseInterest, preferredSlot, message);

        const waText = `Hi Electronics VLSI Institute! I'm ${name}. I booked a free demo class for "${courseInterest}" (${preferredSlot}). Phone: ${phone || 'N/A'}, Email: ${email || 'N/A'}.`;
        const whatsappUrl = `https://wa.me/917596950964?text=${encodeURIComponent(waText)}`;
        const bookingId = Number(result.lastInsertRowid);

        await safeFirestoreWrite(() => firebase.firestoreSet('demo_bookings', `${Date.now()}-${bookingId}`, {
          id: bookingId,
          name,
          email: email || '',
          phone: phone || '',
          courseInterest,
          preferredSlot,
          message,
          status: 'confirmed',
          created_at: new Date().toISOString()
        }));

        return sendJson(res, 201, {
          booking: {
            id: bookingId,
            name,
            email,
            phone,
            courseInterest,
            preferredSlot,
            status: 'confirmed'
          },
          whatsappUrl
        });
      }

      // Course / Track Enrollment
      if (method === 'POST' && pathname === '/api/enrollments') {
        const body = await readJsonBody(req);
        const user = getAuthenticatedUser(db, req);

        const studentName = String(body.studentName || (user ? user.name : '')).trim();
        const email = String(body.email || (user ? user.email : '')).trim().toLowerCase();
        const phone = String(body.phone || (user ? user.phone || '' : '')).trim();
        const trackType = String(body.trackType || 'flagship').trim();
        const courseId = String(body.courseId || '').trim();
        const batchPreference = String(body.batchPreference || 'Next Upcoming Batch').trim();
        const includeCareerAddons = body.includeCareerAddons !== false ? 1 : 0;

        if (!studentName || !email || !email.includes('@') || !phone || !courseId) {
          return sendJson(res, 400, { error: 'Please complete your name, valid email, phone number, and selected course.' });
        }

        let resolvedUserId = user ? user.id : null;
        if (!resolvedUserId) {
          const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
          if (existing) resolvedUserId = existing.id;
        }

        const duplicate = db.prepare(`
          SELECT id FROM enrollments WHERE email = ? AND course_id = ?
        `).get(email, courseId);

        if (duplicate) {
          return sendJson(res, 409, { error: 'You are already enrolled in this course. Open your Student Portal to view it.' });
        }

        const result = db.prepare(`
          INSERT INTO enrollments (user_id, student_name, email, phone, track_type, course_id, batch_preference, include_career_addons, status, progress_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', '[]')
        `).run(resolvedUserId, studentName, email, phone, trackType, courseId, batchPreference, includeCareerAddons);

        const enrolId = Number(result.lastInsertRowid);
        const refCode = `EVI-ENR-${String(enrolId).padStart(4, '0')}`;
        await safeFirestoreWrite(() => firebase.firestoreSet('enrollments', refCode, {
          id: enrolId,
          referenceCode: refCode,
          studentName,
          email,
          phone,
          courseId,
          trackType,
          batchPreference,
          includeCareerAddons: Boolean(includeCareerAddons),
          status: 'active',
          created_at: new Date().toISOString()
        }));

        const courseForMail = loadCourseForMail(db, courseId);
        const emailNotification = await sendMailtrapCourseConfirmation({
          studentName,
          email,
          phone,
          referenceCode: refCode,
          course: courseForMail,
          courseTitle: courseForMail ? courseForMail.title : courseId,
          batchPreference,
          eventType: 'enrollment'
        });

        return sendJson(res, 201, {
          enrollment: {
            id: enrolId,
            referenceCode: refCode,
            studentName,
            email,
            courseId,
            trackType,
            batchPreference,
            includeCareerAddons: Boolean(includeCareerAddons),
            status: 'active'
          },
          emailNotification
        });
      }

      // Auth: Register
      if (method === 'POST' && pathname === '/api/auth/register') {
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        const email = String(body.email || '').trim().toLowerCase();
        const phone = String(body.phone || '').trim();
        const password = String(body.password || '');

        if (!name || !email || !email.includes('@') || password.length < 6) {
          return sendJson(res, 400, { error: 'Name, valid email, and password (6+ characters) are required.' });
        }

        const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
        if (existing) {
          return sendJson(res, 409, { error: 'An account with this email already exists. Please sign in.' });
        }

        const info = db.prepare(`
          INSERT INTO users (name, email, phone, role, password_hash)
          VALUES (?, ?, ?, 'student', ?)
        `).run(name, email, phone, hashPassword(password));

        const userId = Number(info.lastInsertRowid);
        // Link any prior enrollments made with this email
        db.prepare('UPDATE enrollments SET user_id = ? WHERE email = ? AND user_id IS NULL').run(userId, email);

        const emailKey = crypto.createHash('sha256').update(email).digest('hex').slice(0, 24);
        await safeFirestoreWrite(() => firebase.firestoreSet('users', emailKey, {
          name,
          email,
          phone,
          role: 'student',
          provider: 'password',
          updated_at: new Date().toISOString()
        }));

        const session = createSession(db, userId);
        return sendJson(
          res,
          201,
          { user: { id: userId, name, email, phone, role: 'student' } },
          { 'Set-Cookie': session.cookie }
        );
      }

      // Auth: Google Sign-In via verified Firebase ID token
      if (method === 'POST' && pathname === '/api/auth/google') {
        const body = await readJsonBody(req);
        const idToken = String(body.idToken || '').trim();
        if (!idToken) {
          return sendJson(res, 400, { error: 'Google sign-in token is required.' });
        }
        let googleUser;
        try {
          googleUser = await firebase.verifyIdToken(idToken);
        } catch (err) {
          return sendJson(res, 401, { error: `Google sign-in verification failed: ${err.message}` });
        }
        if (!googleUser.email) {
          return sendJson(res, 400, { error: 'Google account did not return an email address.' });
        }

        let user = db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)').get(googleUser.email);
        if (!user) {
          const randomPwd = crypto.randomBytes(32).toString('hex');
          const info = db.prepare(`
            INSERT INTO users (name, email, phone, role, password_hash)
            VALUES (?, ?, '', 'student', ?)
          `).run(googleUser.name, googleUser.email, hashPassword(randomPwd));
          user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid));
        }
        db.prepare('UPDATE enrollments SET user_id = ? WHERE LOWER(email) = LOWER(?) AND user_id IS NULL').run(user.id, googleUser.email);

        await safeFirestoreWrite(() => firebase.firestoreSet('users', googleUser.uid, {
          uid: googleUser.uid,
          name: googleUser.name,
          email: googleUser.email,
          picture: googleUser.picture,
          role: user.role,
          provider: googleUser.provider,
          updated_at: new Date().toISOString()
        }));

        const session = createSession(db, user.id);
        return sendJson(
          res,
          200,
          {
            user: {
              id: user.id,
              name: user.name,
              email: user.email,
              phone: user.phone,
              role: user.role,
              picture: googleUser.picture
            }
          },
          { 'Set-Cookie': session.cookie }
        );
      }

      // Auth: Login
      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');

        if (!email || !password) {
          return sendJson(res, 400, { error: 'Email and password are required.' });
        }

        const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
        if (!user || !verifyPassword(password, user.password_hash)) {
          return sendJson(res, 401, { error: 'Invalid email or password.' });
        }

        const session = createSession(db, user.id);
        return sendJson(
          res,
          200,
          {
            user: {
              id: user.id,
              name: user.name,
              email: user.email,
              phone: user.phone,
              role: user.role
            }
          },
          { 'Set-Cookie': session.cookie }
        );
      }

      // Auth: Logout
      if (method === 'POST' && pathname === '/api/auth/logout') {
        const user = getAuthenticatedUser(db, req);
        if (user && user.token) {
          db.prepare('DELETE FROM sessions WHERE token = ?').run(user.token);
        }
        return sendJson(
          res,
          200,
          { ok: true },
          { 'Set-Cookie': 'evi_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' }
        );
      }

      // Auth: Current user
      if (method === 'GET' && pathname === '/api/auth/me') {
        const user = getAuthenticatedUser(db, req);
        if (!user) return sendJson(res, 200, { user: null });
        return sendJson(res, 200, {
          user: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role }
        });
      }

      // Student Portal Dashboard
      if (method === 'GET' && pathname === '/api/student/dashboard') {
        const user = getAuthenticatedUser(db, req);
        if (!user) return sendJson(res, 401, { error: 'Please sign in to access your portal.' });

        const enrollments = db.prepare(`
          SELECT e.*, c.title AS course_title, c.code AS course_code, c.tools AS course_tools,
                 c.capstone_title, c.syllabus_json
          FROM enrollments e
          LEFT JOIN courses c ON c.id = e.course_id
          WHERE e.user_id = ? OR LOWER(e.email) = LOWER(?)
          ORDER BY e.created_at DESC
        `).all(user.id, user.email).map((e) => ({
          id: e.id,
          referenceCode: `EVI-ENR-${String(e.id).padStart(4, '0')}`,
          trackType: e.track_type,
          courseId: e.course_id,
          courseTitle: e.course_title || (e.course_id === 'university-core' ? 'University Core (24 ECE Subjects)' : e.course_id),
          courseCode: e.course_code || 'UNIVERSITY CORE · YEAR 1–4',
          tools: e.course_tools || 'SPICE, Verilog, Keil, MATLAB/Octave',
          capstoneTitle: e.capstone_title || 'Semester Subject Mastery',
          syllabus: e.syllabus_json ? JSON.parse(e.syllabus_json) : [],
          batchPreference: e.batch_preference,
          includeCareerAddons: Boolean(e.include_career_addons),
          status: e.status,
          completedModules: JSON.parse(e.progress_json || '[]'),
          createdAt: e.created_at
        }));

        const demoBookings = db.prepare(`
          SELECT id, course_interest, preferred_slot, status, created_at
          FROM demo_bookings
          WHERE LOWER(email) = LOWER(?)
          ORDER BY created_at DESC
        `).all(user.email);

        const certificates = db.prepare(`
          SELECT * FROM certificates
          WHERE LOWER(student_name) = LOWER(?)
          ORDER BY issued_date DESC
        `).all(user.name);

        const payments = db.prepare(`
          SELECT * FROM payments
          WHERE user_id = ? OR LOWER(email) = LOWER(?)
          ORDER BY id DESC
        `).all(user.id, user.email);

        let facultyOverview = null;
        if (user.role === 'faculty' || user.role === 'admin') {
          facultyOverview = {
            recentEnrollments: db.prepare('SELECT id, student_name, email, phone, course_id, track_type, batch_preference, status, created_at FROM enrollments ORDER BY id DESC LIMIT 25').all(),
            recentBookings: db.prepare('SELECT id, name, email, phone, course_interest, preferred_slot, message, status, created_at FROM demo_bookings ORDER BY id DESC LIMIT 25').all(),
            recentPayments: db.prepare('SELECT * FROM payments ORDER BY id DESC LIMIT 25').all()
          };
        }

        return sendJson(res, 200, {
          user: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role },
          enrollments,
          demoBookings,
          certificates,
          payments,
          facultyOverview
        });
      }

      // Demo Videos (YouTube)
      if (method === 'GET' && pathname === '/api/demo-videos') {
        const courseTag = url.searchParams.get('course');
        const videos = await listLiveDemoVideos(db, courseTag);
        return sendJson(res, 200, { videos });
      }

      if (method === 'POST' && pathname === '/api/demo-videos') {
        const user = getAuthenticatedUser(db, req);
        if (!user) {
          return sendJson(res, 401, { error: 'Please sign in (with Google or your account) to upload demo videos.' });
        }
        const body = await readJsonBody(req);
        const title = String(body.title || '').trim();
        const courseTag = String(body.courseTag || 'RTL Design').trim();
        const youtubeUrl = String(body.youtubeUrl || '').trim();
        const description = String(body.description || '').trim();
        const duration = String(body.duration || '').trim();
        const youtubeId = extractYoutubeId(youtubeUrl);

        if (!title || !youtubeId) {
          return sendJson(res, 400, { error: 'Please provide a video title and a valid YouTube URL or 11-character video ID.' });
        }

        const canonicalUrl = `https://www.youtube.com/watch?v=${youtubeId}`;
        const createdAt = new Date().toISOString();
        const info = db.prepare(`
          INSERT INTO demo_videos (title, course_tag, youtube_url, youtube_id, description, duration, created_by)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(title, courseTag, canonicalUrl, youtubeId, description, duration, user.name);

        let video = {
          ...db.prepare('SELECT * FROM demo_videos WHERE id = ?').get(Number(info.lastInsertRowid)),
          created_by_email: user.email
        };

        if (firebase.isConfigured()) {
          const docId = `vid-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
          video = {
            id: docId,
            title,
            course_tag: courseTag,
            youtube_url: canonicalUrl,
            youtube_id: youtubeId,
            description,
            duration,
            created_by: user.name,
            created_by_email: user.email,
            created_at: createdAt
          };
          await firebase.firestoreSet('demo_videos', docId, video);
        }

        return sendJson(res, 201, { video });
      }

      if (method === 'DELETE' && pathname.startsWith('/api/demo-videos/')) {
        const user = getAuthenticatedUser(db, req);
        if (!user) {
          return sendJson(res, 401, { error: 'Sign in required.' });
        }
        const rawId = decodeURIComponent(pathname.slice('/api/demo-videos/'.length)).trim();
        if (!rawId) {
          return sendJson(res, 400, { error: 'Invalid video ID.' });
        }
        if (firebase.isConfigured() && rawId.startsWith('vid-')) {
          const existing = await firebase.firestoreGet('demo_videos', rawId);
          if (!existing) return sendJson(res, 404, { error: 'Video not found.' });
          const canDelete = user.role === 'admin' || user.role === 'faculty' || existing.created_by_email === user.email || existing.created_by === user.name;
          if (!canDelete) return sendJson(res, 403, { error: 'You can only delete videos you uploaded.' });
          await firebase.firestoreDelete('demo_videos', rawId);
          return sendJson(res, 200, { ok: true });
        }
        const id = Number(rawId);
        if (!Number.isInteger(id) || id <= 0) {
          return sendJson(res, 400, { error: 'Invalid video ID.' });
        }
        const existingLocal = db.prepare('SELECT * FROM demo_videos WHERE id = ?').get(id);
        if (!existingLocal) return sendJson(res, 404, { error: 'Video not found.' });
        const canDeleteLocal = user.role === 'admin' || user.role === 'faculty' || existingLocal.created_by === user.name;
        if (!canDeleteLocal) return sendJson(res, 403, { error: 'You can only delete videos you uploaded.' });
        db.prepare('DELETE FROM demo_videos WHERE id = ?').run(id);
        return sendJson(res, 200, { ok: true });
      }

      // Announcements & Flyers / Posters / Notes Uploads
      if (method === 'GET' && pathname === '/api/announcements') {
        const announcements = await listLiveAnnouncements(db);
        return sendJson(res, 200, { announcements });
      }

      if (method === 'POST' && pathname === '/api/announcements') {
        const user = getAuthenticatedUser(db, req);
        if (!user) {
          return sendJson(res, 401, { error: 'Please sign in (with Google or your account) to post announcements or upload flyers/notes.' });
        }
        const body = await readJsonBody(req, 12 * 1024 * 1024);
        const title = String(body.title || '').trim();
        const category = String(body.category || 'Announcement').trim();
        const content = String(body.body || '').trim();
        const pinned = body.pinned ? 1 : 0;

        if (!title || !content) {
          return sendJson(res, 400, { error: 'Title and message details are required.' });
        }

        let attachment = null;
        if (body.fileName && body.dataBase64) {
          attachment = saveUploadedAttachment(uploadsDir, body.fileName, body.mimeType, body.dataBase64);
          if (firebase.isConfigured()) {
            if (attachment.buffer.length > 650 * 1024) {
              return sendJson(res, 400, { error: 'For permanent cloud storage, please keep attached flyers/notes under 650 KB.' });
            }
            await firebase.firestoreSet('uploads', attachment.storedName, {
              fileName: attachment.attachmentName,
              contentType: attachment.attachmentMime,
              dataBase64: attachment.buffer.toString('base64'),
              created_at: new Date().toISOString()
            });
          }
        }

        const createdAt = new Date().toISOString();
        const info = db.prepare(`
          INSERT INTO announcements (title, category, body, attachment_name, attachment_path, attachment_mime, pinned, created_by)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          title,
          category,
          content,
          attachment ? attachment.attachmentName : null,
          attachment ? attachment.attachmentPath : null,
          attachment ? attachment.attachmentMime : null,
          pinned,
          user.name
        );

        let announcement = {
          ...db.prepare('SELECT * FROM announcements WHERE id = ?').get(Number(info.lastInsertRowid)),
          created_by_email: user.email
        };

        if (firebase.isConfigured()) {
          const docId = `ann-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
          announcement = {
            id: docId,
            title,
            category,
            body: content,
            attachment_name: attachment ? attachment.attachmentName : null,
            attachment_path: attachment ? attachment.attachmentPath : null,
            attachment_mime: attachment ? attachment.attachmentMime : null,
            pinned,
            created_by: user.name,
            created_by_email: user.email,
            created_at: createdAt
          };
          await firebase.firestoreSet('announcements', docId, announcement);
        }

        return sendJson(res, 201, { announcement });
      }

      if (method === 'DELETE' && pathname.startsWith('/api/announcements/')) {
        const user = getAuthenticatedUser(db, req);
        if (!user) {
          return sendJson(res, 401, { error: 'Sign in required.' });
        }
        const rawId = decodeURIComponent(pathname.slice('/api/announcements/'.length)).trim();
        if (!rawId) {
          return sendJson(res, 400, { error: 'Invalid announcement ID.' });
        }
        if (firebase.isConfigured() && rawId.startsWith('ann-')) {
          const existing = await firebase.firestoreGet('announcements', rawId);
          if (!existing) return sendJson(res, 404, { error: 'Announcement not found.' });
          const canDelete = user.role === 'admin' || user.role === 'faculty' || existing.created_by_email === user.email || existing.created_by === user.name;
          if (!canDelete) return sendJson(res, 403, { error: 'You can only delete announcements you posted.' });
          await firebase.firestoreDelete('announcements', rawId);
          if (existing.attachment_path && existing.attachment_path.startsWith('/uploads/')) {
            await safeFirestoreWrite(() => firebase.firestoreDelete('uploads', path.basename(existing.attachment_path)));
          }
          return sendJson(res, 200, { ok: true });
        }
        const id = Number(rawId);
        if (!Number.isInteger(id) || id <= 0) {
          return sendJson(res, 400, { error: 'Invalid announcement ID.' });
        }
        const existing = db.prepare('SELECT attachment_path, created_by FROM announcements WHERE id = ?').get(id);
        if (!existing) return sendJson(res, 404, { error: 'Announcement not found.' });
        const canDeleteLocal = user.role === 'admin' || user.role === 'faculty' || existing.created_by === user.name;
        if (!canDeleteLocal) return sendJson(res, 403, { error: 'You can only delete announcements you posted.' });
        db.prepare('DELETE FROM announcements WHERE id = ?').run(id);

        if (existing.attachment_path && existing.attachment_path.startsWith('/uploads/')) {
          const fname = path.basename(existing.attachment_path);
          const fpath = path.join(uploadsDir, fname);
          if (fpath.startsWith(uploadsDir) && fs.existsSync(fpath)) {
            fs.unlinkSync(fpath);
          }
        }
        return sendJson(res, 200, { ok: true });
      }

      // Payment Portal (UPI QR Scanner + UTR verification)
      if (method === 'POST' && pathname === '/api/payments') {
        const user = getAuthenticatedUser(db, req);
        const body = await readJsonBody(req);
        const studentName = String(body.studentName || (user ? user.name : '')).trim();
        const email = String(body.email || (user ? user.email : '')).trim().toLowerCase();
        const phone = String(body.phone || (user ? user.phone || '' : '')).trim();
        const courseId = String(body.courseId || '').trim();
        const courseTitle = String(body.courseTitle || courseId).trim();
        const amountInr = Number(body.amountInr);
        const utrNumber = String(body.utrNumber || '').trim().toUpperCase();

        if (!studentName || !email || !email.includes('@') || !phone || !courseId || !Number.isFinite(amountInr) || amountInr <= 0 || utrNumber.length < 6) {
          return sendJson(res, 400, { error: 'Please complete your details, course selection, valid amount, and 6+ character UPI UTR / transaction reference.' });
        }

        const refCode = `EVI-PAY-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        const info = db.prepare(`
          INSERT INTO payments (reference_code, user_id, student_name, email, phone, course_id, course_title, amount_inr, utr_number, payment_method, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'UPI QR Scanner', 'submitted')
        `).run(refCode, user ? user.id : null, studentName, email, phone, courseId, courseTitle, Math.round(amountInr), utrNumber);

        const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(Number(info.lastInsertRowid));
        await safeFirestoreWrite(() => firebase.firestoreSet('payments', refCode, {
          ...payment,
          created_at: new Date().toISOString()
        }));
        const courseForMail = loadCourseForMail(db, courseId);
        const emailNotification = await sendMailtrapCourseConfirmation({
          studentName,
          email,
          phone,
          referenceCode: refCode,
          course: courseForMail,
          courseTitle,
          amountInr: Math.round(amountInr),
          utrNumber,
          eventType: 'payment'
        });
        return sendJson(res, 201, { payment, emailNotification });
      }

      if (method === 'POST' && pathname.startsWith('/api/admin/payments/') && pathname.endsWith('/verify')) {
        const user = getAuthenticatedUser(db, req);
        if (!user || user.role !== 'admin') {
          return sendJson(res, 403, { error: 'Admin login required.' });
        }
        const idStr = pathname.slice('/api/admin/payments/'.length, -'/verify'.length);
        const id = Number(idStr);
        const body = await readJsonBody(req);
        const status = body.status === 'rejected' ? 'rejected' : 'verified';
        if (!Number.isInteger(id) || id <= 0) {
          return sendJson(res, 400, { error: 'Invalid payment ID.' });
        }
        const upd = db.prepare('UPDATE payments SET status = ? WHERE id = ?').run(status, id);
        if (upd.changes === 0) return sendJson(res, 404, { error: 'Payment not found.' });
        const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(id);
        return sendJson(res, 200, { payment });
      }

      // Toggle module completion progress
      if (method === 'POST' && pathname === '/api/student/progress') {
        const user = getAuthenticatedUser(db, req);
        if (!user) return sendJson(res, 401, { error: 'Unauthorized' });

        const body = await readJsonBody(req);
        const enrollmentId = Number(body.enrollmentId);
        const moduleIndex = Number(body.moduleIndex);

        if (!Number.isInteger(enrollmentId) || !Number.isInteger(moduleIndex) || moduleIndex < 0) {
          return sendJson(res, 400, { error: 'Invalid enrollment or module index' });
        }

        const enrollment = db.prepare(`
          SELECT id, progress_json FROM enrollments
          WHERE id = ? AND (user_id = ? OR LOWER(email) = LOWER(?))
        `).get(enrollmentId, user.id, user.email);

        if (!enrollment) {
          return sendJson(res, 404, { error: 'Enrollment not found' });
        }

        const current = new Set(JSON.parse(enrollment.progress_json || '[]'));
        if (current.has(moduleIndex)) {
          current.delete(moduleIndex);
        } else {
          current.add(moduleIndex);
        }
        const updated = Array.from(current).sort((a, b) => a - b);
        db.prepare('UPDATE enrollments SET progress_json = ? WHERE id = ?').run(JSON.stringify(updated), enrollment.id);

        return sendJson(res, 200, { enrollmentId: enrollment.id, completedModules: updated });
      }

      // Uploaded flyers, posters & notes
      if (method === 'GET' && pathname.startsWith('/uploads/')) {
        if (await serveUpload(res, pathname, uploadsDir)) {
          return;
        }
        res.writeHead(404);
        res.end('File not found');
        return;
      }

      // Static assets
      if (method === 'GET' && serveStatic(req, res, pathname)) {
        return;
      }

      // Fallback
      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { error: 'API endpoint not found' });
      }
      serveStatic(req, res, '/');
    } catch (err) {
      if (err && err.message === 'INVALID_JSON') {
        return sendJson(res, 400, { error: 'Invalid JSON request body' });
      }
      if (err && err.message === 'PAYLOAD_TOO_LARGE') {
        return sendJson(res, 413, { error: 'Request payload too large' });
      }
      if (err && err.message === 'UNSUPPORTED_FILE_TYPE') {
        return sendJson(res, 400, { error: 'Unsupported file type. Upload PNG, JPG, WEBP, SVG, PDF, TXT, or MD.' });
      }
      if (err && err.message === 'INVALID_FILE_SIZE') {
        return sendJson(res, 400, { error: 'File must be between 1 byte and 8 MB.' });
      }
      console.error('Server error:', err);
      sendJson(res, 500, { error: 'Internal server error' });
    }
  };
}

function createApp(db, options = {}) {
  return http.createServer(createHandler(db, options));
}

module.exports = { createApp, createHandler, extractYoutubeId };
