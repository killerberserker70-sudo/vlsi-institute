const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable, Writable } = require('node:stream');
const { initDatabase } = require('../src/db');
const { createHandler, extractYoutubeId } = require('../src/app');

function invoke(handler, method, url, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== null ? (typeof body === 'string' ? body : JSON.stringify(body)) : null;
    const req = new Readable({
      read() {
        if (payload !== null) this.push(Buffer.from(payload, 'utf8'));
        this.push(null);
      }
    });
    req.method = method;
    req.url = url;
    req.headers = { ...headers };

    const chunks = [];
    const resHeaders = {};
    let statusCode = 200;

    const res = new Writable({
      write(chunk, _enc, cb) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        cb();
      }
    });
    res.writeHead = (code, hdrs = {}) => {
      statusCode = code;
      for (const [k, v] of Object.entries(hdrs)) {
        resHeaders[k.toLowerCase()] = v;
      }
      return res;
    };
    res.setHeader = (k, v) => {
      resHeaders[k.toLowerCase()] = v;
    };
    res.on('finish', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      resolve({
        status: statusCode,
        headers: resHeaders,
        text: () => text,
        json: () => JSON.parse(text)
      });
    });
    res.on('error', reject);

    Promise.resolve(handler(req, res)).catch(reject);
  });
}

describe('Electronics VLSI Institute Full-Stack API', () => {
  let db;
  let handler;
  let uploadsDir;

  before(() => {
    uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evi-uploads-'));
    db = initDatabase(':memory:', uploadsDir);
    handler = createHandler(db, { uploadsDir });
  });

  after(() => {
    db.close();
    fs.rmSync(uploadsDir, { recursive: true, force: true });
  });

  it('serves the frontend index.html and app.js', async () => {
    const htmlRes = await invoke(handler, 'GET', '/');
    assert.equal(htmlRes.status, 200);
    const html = htmlRes.text();
    assert.match(html, /The Ultimate VLSI Roadmap/);
    assert.match(html, /Digital Design Circuits/);

    const jsRes = await invoke(handler, 'GET', '/app.js');
    assert.equal(jsRes.status, 200);
    const js = jsRes.text();
    assert.match(js, /openCourseSyllabus/);
  });

  it('returns seeded catalog with 4 flagship courses, 24 ECE subjects, and 2 projects', async () => {
    const res = await invoke(handler, 'GET', '/api/catalog');
    assert.equal(res.status, 200);
    const data = res.json();
    assert.equal(data.courses.length, 4);
    assert.equal(data.subjects.length, 24);
    assert.equal(data.projects.length, 2);
    assert.equal(data.faculty[0].name, 'Swarnava Ghosh');
  });

  it('filters university core subjects by year (6 per year)', async () => {
    const res = await invoke(handler, 'GET', '/api/university-core?year=3');
    assert.equal(res.status, 200);
    const data = res.json();
    assert.equal(data.count, 6);
    assert.ok(data.subjects.every((s) => s.year === 3));
  });

  it('verifies valid certificates and returns 404 for unknown IDs', async () => {
    const okRes = await invoke(handler, 'GET', '/api/certificates/evi-2026-rtl-1042');
    assert.equal(okRes.status, 200);
    const okData = okRes.json();
    assert.equal(okData.certificate.student_name, 'Aarav Chatterjee');
    assert.equal(okData.certificate.project_title, 'SPI Controller');

    const missRes = await invoke(handler, 'GET', '/api/certificates/EVI-DOES-NOT-EXIST');
    assert.equal(missRes.status, 404);
  });

  it('books a free demo class and returns a WhatsApp link', async () => {
    const res = await invoke(handler, 'POST', '/api/demo-bookings', {
      headers: { 'Content-Type': 'application/json' },
      body: {
        name: 'Kiran Rao',
        email: 'kiran@example.com',
        phone: '+91 90000 12345',
        courseInterest: 'RTL Design',
        preferredSlot: 'This Saturday · 6:00 PM IST'
      }
    });
    assert.equal(res.status, 201);
    const data = res.json();
    assert.equal(data.booking.status, 'confirmed');
    assert.match(data.whatsappUrl, /^https:\/\/wa\.me\/917596950964\?text=/);
  });

  it('registers a student, enrolls in a course, and toggles module progress', async () => {
    const regRes = await invoke(handler, 'POST', '/api/auth/register', {
      headers: { 'Content-Type': 'application/json' },
      body: {
        name: 'Neha Verma',
        email: 'neha@example.com',
        phone: '+91 98111 22334',
        password: 'password123'
      }
    });
    assert.equal(regRes.status, 201);
    const cookie = regRes.headers['set-cookie'].split(';')[0];
    assert.match(cookie, /^evi_session=/);

    const enrolRes = await invoke(handler, 'POST', '/api/enrollments', {
      headers: { 'Content-Type': 'application/json', cookie },
      body: {
        studentName: 'Neha Verma',
        email: 'neha@example.com',
        phone: '+91 98111 22334',
        courseId: 'design-verification',
        trackType: 'flagship',
        batchPreference: 'January 26, 2027'
      }
    });
    assert.equal(enrolRes.status, 201);
    const enrolData = enrolRes.json();
    assert.match(enrolData.enrollment.referenceCode, /^EVI-ENR-/);

    const progRes = await invoke(handler, 'POST', '/api/student/progress', {
      headers: { 'Content-Type': 'application/json', cookie },
      body: {
        enrollmentId: enrolData.enrollment.id,
        moduleIndex: 0
      }
    });
    assert.equal(progRes.status, 200);
    const progData = progRes.json();
    assert.deepEqual(progData.completedModules, [0]);

    const dashRes = await invoke(handler, 'GET', '/api/student/dashboard', {
      headers: { cookie }
    });
    assert.equal(dashRes.status, 200);
    const dashData = dashRes.json();
    assert.equal(dashData.enrollments.length, 1);
    assert.deepEqual(dashData.enrollments[0].completedModules, [0]);
  });

  it('logs in seeded faculty user and exposes faculty overview', async () => {
    const loginRes = await invoke(handler, 'POST', '/api/auth/login', {
      headers: { 'Content-Type': 'application/json' },
      body: {
        email: 'faculty@electronicsvlsi.edu',
        password: 'faculty2026'
      }
    });
    assert.equal(loginRes.status, 200);
    const cookie = loginRes.headers['set-cookie'].split(';')[0];

    const dashRes = await invoke(handler, 'GET', '/api/student/dashboard', {
      headers: { cookie }
    });
    assert.equal(dashRes.status, 200);
    const dashData = dashRes.json();
    assert.equal(dashData.user.role, 'faculty');
    assert.ok(dashData.facultyOverview.recentEnrollments.length >= 1);
  });

  it('parses YouTube URLs and enforces admin auth on demo video uploads', async () => {
    assert.equal(extractYoutubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.equal(extractYoutubeId('https://youtu.be/abcDEF12345'), 'abcDEF12345');
    assert.equal(extractYoutubeId('https://www.youtube.com/shorts/xyz12345678'), 'xyz12345678');

    const unauth = await invoke(handler, 'POST', '/api/demo-videos', {
      headers: { 'Content-Type': 'application/json' },
      body: { title: 'Test', youtubeUrl: 'https://youtu.be/abcDEF12345' }
    });
    assert.equal(unauth.status, 403);

    const adminLogin = await invoke(handler, 'POST', '/api/auth/login', {
      headers: { 'Content-Type': 'application/json' },
      body: { email: 'admin@electronicsvlsi.edu', password: 'admin2026' }
    });
    assert.equal(adminLogin.status, 200);
    const adminCookie = adminLogin.headers['set-cookie'].split(';')[0];

    const addVid = await invoke(handler, 'POST', '/api/demo-videos', {
      headers: { 'Content-Type': 'application/json', cookie: adminCookie },
      body: {
        title: 'Synthesisable SPI RTL Demo',
        courseTag: 'RTL Design',
        youtubeUrl: 'https://youtu.be/abcDEF12345',
        duration: '22:15',
        description: 'Live walkthrough of SPI state machine.'
      }
    });
    assert.equal(addVid.status, 201);
    const vidId = addVid.json().video.id;
    assert.equal(addVid.json().video.youtube_id, 'abcDEF12345');

    const listVid = await invoke(handler, 'GET', '/api/demo-videos?course=RTL%20Design');
    assert.equal(listVid.status, 200);
    assert.equal(listVid.json().videos.length, 1);

    const delVid = await invoke(handler, 'DELETE', `/api/demo-videos/${vidId}`, {
      headers: { cookie: adminCookie }
    });
    assert.equal(delVid.status, 200);
  });

  it('allows admin to upload and serve flyers/notes and rejects unsupported extensions', async () => {
    const adminLogin = await invoke(handler, 'POST', '/api/auth/login', {
      headers: { 'Content-Type': 'application/json' },
      body: { email: 'admin@electronicsvlsi.edu', password: 'admin2026' }
    });
    const adminCookie = adminLogin.headers['set-cookie'].split(';')[0];

    const badUpload = await invoke(handler, 'POST', '/api/announcements', {
      headers: { 'Content-Type': 'application/json', cookie: adminCookie },
      body: {
        title: 'Bad Upload',
        category: 'Flyer',
        body: 'Should fail',
        fileName: 'malware.exe',
        mimeType: 'application/octet-stream',
        dataBase64: Buffer.from('test').toString('base64')
      }
    });
    assert.equal(badUpload.status, 400);

    const goodUpload = await invoke(handler, 'POST', '/api/announcements', {
      headers: { 'Content-Type': 'application/json', cookie: adminCookie },
      body: {
        title: 'UVM Workshop Notes',
        category: 'Notes',
        body: 'Checklist for UVM sequences.',
        fileName: 'uvm-notes.txt',
        mimeType: 'text/plain',
        dataBase64: Buffer.from('UVM sequence checklist').toString('base64')
      }
    });
    assert.equal(goodUpload.status, 201);
    const ann = goodUpload.json().announcement;
    assert.match(ann.attachment_path, /^\/uploads\/.*uvm-notes\.txt$/);

    const fileRes = await invoke(handler, 'GET', ann.attachment_path);
    assert.equal(fileRes.status, 200);
    assert.equal(fileRes.text(), 'UVM sequence checklist');

    const delAnn = await invoke(handler, 'DELETE', `/api/announcements/${ann.id}`, {
      headers: { cookie: adminCookie }
    });
    assert.equal(delAnn.status, 200);
  });

  it('submits UPI QR payment receipts and lets admin verify them', async () => {
    const payRes = await invoke(handler, 'POST', '/api/payments', {
      headers: { 'Content-Type': 'application/json' },
      body: {
        studentName: 'Vikram Joshi',
        email: 'vikram@example.com',
        phone: '+91 98222 33445',
        courseId: 'rtl-design',
        courseTitle: 'RTL Design',
        amountInr: 18999,
        utrNumber: '435190812345'
      }
    });
    assert.equal(payRes.status, 201);
    const payment = payRes.json().payment;
    assert.match(payment.reference_code, /^EVI-PAY-/);
    assert.equal(payment.status, 'submitted');

    const adminLogin = await invoke(handler, 'POST', '/api/auth/login', {
      headers: { 'Content-Type': 'application/json' },
      body: { email: 'admin@electronicsvlsi.edu', password: 'admin2026' }
    });
    const adminCookie = adminLogin.headers['set-cookie'].split(';')[0];

    const verifyRes = await invoke(handler, 'POST', `/api/admin/payments/${payment.id}/verify`, {
      headers: { 'Content-Type': 'application/json', cookie: adminCookie },
      body: { status: 'verified' }
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.json().payment.status, 'verified');
  });
});
