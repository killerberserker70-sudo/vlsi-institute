const MAILTRAP_API_TOKEN = process.env.MAILTRAP_API_TOKEN || '12322b4d99cf5f4581458d0a1ee15c64';
const MAILTRAP_FROM_EMAIL = process.env.MAILTRAP_FROM_EMAIL || 'silicobridgeinstitute@gmail.com';
const MAILTRAP_FROM_NAME = process.env.MAILTRAP_FROM_NAME || 'Silicobridge Institute';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatTextEmail({
  studentName,
  email,
  phone,
  referenceCode,
  course,
  courseTitle,
  batchPreference,
  amountInr,
  utrNumber,
  eventType
}) {
  const lines = [
    'SILICOBRIDGE INSTITUTE — COURSE CONFIRMATION',
    '============================================================',
    `Student Name : ${studentName}`,
    `Email        : ${email}`,
    `Phone        : ${phone || 'N/A'}`,
    `Reference ID : ${referenceCode}`,
    `Status       : ${eventType === 'payment' ? `Fees Paid (UTR: ${utrNumber}, ₹${Number(amountInr).toLocaleString('en-IN')})` : 'Enrollment Confirmed'}`,
    ''
  ];

  if (course) {
    lines.push(
      '------------------------------------------------------------',
      course.code || '',
      course.title,
      '------------------------------------------------------------',
      `Schedule   : ${course.schedule}`,
      `Next Batch : ${course.next_batch}`,
      `Tools      : ${course.tools}`,
      `Fee        : ₹${Number(course.fee_inr).toLocaleString('en-IN')}`,
      '',
      'COURSE SYLLABUS',
      '------------------------------------------------------------'
    );
    for (const mod of course.syllabus || []) {
      lines.push(`${mod.module} (${mod.weeks})`);
      for (const topic of mod.topics || []) {
        lines.push(`  • ${topic}`);
      }
      lines.push('');
    }
    lines.push(
      '------------------------------------------------------------',
      `Capstone: ${course.capstone_title}`,
      course.capstone_summary || ''
    );
  } else {
    lines.push(
      '------------------------------------------------------------',
      courseTitle || 'Selected Track',
      '------------------------------------------------------------',
      `Schedule   : ${batchPreference || 'Rolling Cohort · Weekend Doubt Clinics'}`,
      amountInr ? `Amount     : ₹${Number(amountInr).toLocaleString('en-IN')}` : ''
    );
  }

  return lines.filter((l) => l !== undefined).join('\n');
}

function formatHtmlEmail({
  studentName,
  email,
  phone,
  referenceCode,
  course,
  courseTitle,
  batchPreference,
  amountInr,
  utrNumber,
  eventType
}) {
  const statusBadge = eventType === 'payment'
    ? `Fees Paid · UTR ${escapeHtml(utrNumber)} · ₹${Number(amountInr).toLocaleString('en-IN')}`
    : 'Enrollment Confirmed';

  const modulesHtml = course && Array.isArray(course.syllabus)
    ? course.syllabus.map((mod) => `
      <div style="border:1px solid #e6d8db;border-radius:8px;padding:14px 16px;margin-bottom:12px;background:#ffffff;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <strong style="color:#1e1a1b;font-size:15px;">${escapeHtml(mod.module)}</strong>
          <span style="background:#fdf2f4;color:#c41230;font-size:12px;font-weight:600;padding:2px 8px;border-radius:4px;margin-left:8px;">${escapeHtml(mod.weeks)}</span>
        </div>
        <ul style="margin:0;padding-left:18px;color:#524346;font-size:13px;line-height:1.5;">
          ${(mod.topics || []).map((t) => `<li>${escapeHtml(t)}</li>`).join('')}
        </ul>
      </div>
    `).join('')
    : '';

  return `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:0 auto;background:#faf8f8;padding:24px;color:#1e1a1b;">
      <div style="background:#ffffff;border:1px solid #e6d8db;border-top:4px solid #c41230;border-radius:10px;padding:24px;">
        <p style="margin:0 0 4px;color:#c41230;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;">
          Silicobridge Institute · ${escapeHtml(referenceCode)}
        </p>
        <h2 style="margin:0 0 12px;font-size:22px;color:#1e1a1b;">
          ${escapeHtml(course ? course.title : (courseTitle || 'Course Confirmation'))}
        </h2>
        <p style="margin:0 0 16px;font-size:14px;color:#524346;">
          Hello <strong>${escapeHtml(studentName)}</strong>, thank you for registering with Silicobridge Institute. Here are your confirmation details:
        </p>
        <div style="background:#fdf2f4;border-radius:8px;padding:12px 16px;margin-bottom:18px;font-size:13px;color:#1e1a1b;">
          <div><strong>Status:</strong> ${statusBadge}</div>
          <div><strong>Email:</strong> ${escapeHtml(email)}</div>
          <div><strong>Phone:</strong> ${escapeHtml(phone || 'N/A')}</div>
          ${course ? `<div><strong>Schedule:</strong> ${escapeHtml(course.schedule)}</div>` : (batchPreference ? `<div><strong>Schedule:</strong> ${escapeHtml(batchPreference)}</div>` : '')}
          ${course ? `<div><strong>Next Batch:</strong> ${escapeHtml(course.next_batch)}</div>` : ''}
        </div>
        ${course ? `
          <div style="margin-bottom:12px;font-size:12px;font-weight:700;color:#c41230;text-transform:uppercase;letter-spacing:0.05em;">
            ${escapeHtml(course.code)} · Syllabus (${course.syllabus.length} Modules)
          </div>
          ${modulesHtml}
          <div style="border-top:1px solid #e6d8db;padding-top:12px;margin-top:12px;font-size:13px;color:#524346;">
            <strong>Capstone Project:</strong> ${escapeHtml(course.capstone_title)} — ${escapeHtml(course.capstone_summary)}
          </div>
        ` : ''}
      </div>
    </div>
  `;
}

async function sendMailtrapCourseConfirmation(details) {
  if (process.env.NODE_TEST_CONTEXT) {
    return { sent: true, skippedInTest: true };
  }
  if (!MAILTRAP_API_TOKEN) {
    return { sent: false, error: 'MAILTRAP_API_TOKEN is not configured' };
  }

  const subjectTitle = details.course
    ? details.course.title
    : (details.courseTitle || 'VLSI Course');
  const subject = details.eventType === 'payment'
    ? `Silicobridge Institute — Fee Payment & Course Confirmation: ${subjectTitle} (${details.referenceCode})`
    : `Silicobridge Institute — Enrollment Confirmation: ${subjectTitle} (${details.referenceCode})`;

  try {
    const res = await fetch('https://send.api.mailtrap.io/api/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${MAILTRAP_API_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: {
          email: MAILTRAP_FROM_EMAIL,
          name: MAILTRAP_FROM_NAME
        },
        to: [
          {
            email: details.email,
            name: details.studentName
          }
        ],
        subject,
        text: formatTextEmail(details),
        html: formatHtmlEmail(details),
        category: details.eventType === 'payment' ? 'fee-payment' : 'enrollment'
      })
    });

    const data = await res.json().catch(() => ({}));
    console.log(`[Mailtrap ${details.eventType}] HTTP ${res.status}`, JSON.stringify(data));
    if (!res.ok || data.success === false) {
      const msg = Array.isArray(data.errors) ? data.errors.join('; ') : (data.error || `HTTP ${res.status}`);
      console.error('Mailtrap send failed:', msg);
      return { sent: false, status: res.status, error: msg };
    }
    return { sent: true, status: res.status, messageIds: data.message_ids || [] };
  } catch (err) {
    console.error('Mailtrap request error:', err.message);
    return { sent: false, error: err.message };
  }
}

module.exports = {
  sendMailtrapCourseConfirmation
};
