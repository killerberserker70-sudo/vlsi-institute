(function () {
  'use strict';

  const state = {
    catalog: { courses: [], subjects: [], projects: [], faculty: [], demoVideos: [], announcements: [] },
    user: null,
    activeYear: 1,
    videoFilter: 'All',
    firebaseConfig: null,
    firebaseReady: false
  };

  function canDeleteItem(item) {
    if (!state.user || !item) return false;
    return (
      state.user.role === 'faculty' ||
      (item.created_by_email && item.created_by_email === state.user.email) ||
      (item.created_by && item.created_by === state.user.name)
    );
  }

  function ensureFirebase() {
    if (state.firebaseReady && globalThis.firebase && globalThis.firebase.apps && globalThis.firebase.apps.length > 0) {
      return true;
    }
    if (!state.firebaseConfig || !globalThis.firebase) {
      return false;
    }
    try {
      if (!globalThis.firebase.apps.length) {
        globalThis.firebase.initializeApp(state.firebaseConfig);
      }
      state.firebaseReady = true;
      return true;
    } catch (err) {
      console.error('Firebase init failed:', err);
      return false;
    }
  }

  async function signInWithGoogle(postLoginAction = null) {
    if (!ensureFirebase()) {
      showToast('Google Sign-In is still initializing. Please try again in a moment.', true);
      return;
    }
    try {
      const provider = new globalThis.firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const result = await globalThis.firebase.auth().signInWithPopup(provider);
      const idToken = await result.user.getIdToken();
      const data = await api('/api/auth/google', {
        method: 'POST',
        body: JSON.stringify({ idToken })
      });
      state.user = data.user;
      updateAuthButton();
      showToast(`Signed in with Google as ${data.user.name}`);
      if (typeof postLoginAction === 'function') {
        postLoginAction();
      } else {
        openPortalModal();
      }
    } catch (err) {
      if (err && (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request')) {
        return;
      }
      const msg = (err && err.message) ? err.message : 'Google Sign-In failed.';
      showToast(msg, true);
      const errBox = document.getElementById('signin-error');
      if (errBox) {
        errBox.textContent = msg;
        errBox.classList.remove('hidden');
      }
    }
  }

  const els = {
    menuToggle: document.getElementById('menu-toggle'),
    mobileMenu: document.getElementById('mobile-menu'),
    headerAuthBtn: document.getElementById('header-auth-btn'),
    heroImg: document.getElementById('hero-img'),
    heroFallback: document.getElementById('hero-fallback'),
    demoVideosGrid: document.getElementById('demo-videos-grid'),
    announcementsGrid: document.getElementById('announcements-grid'),
    modalRoot: document.getElementById('modal-root'),
    modalPanel: document.getElementById('modal-panel'),
    modalKicker: document.getElementById('modal-kicker'),
    modalTitle: document.getElementById('modal-title'),
    modalBody: document.getElementById('modal-body'),
    modalClose: document.getElementById('modal-close'),
    toastRoot: document.getElementById('toast-root'),
    toastIcon: document.getElementById('toast-icon'),
    toastMessage: document.getElementById('toast-message')
  };

  let toastTimer = null;

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(message, isError = false) {
    els.toastMessage.textContent = message;
    els.toastIcon.textContent = isError ? 'error' : 'check_circle';
    els.toastRoot.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toastRoot.classList.add('hidden');
    }, 4200);
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      credentials: 'same-origin',
      ...options
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function openModal(kicker, title, html, wide = false) {
    els.modalKicker.textContent = kicker;
    els.modalTitle.textContent = title;
    els.modalBody.innerHTML = html;
    els.modalPanel.classList.toggle('max-w-3xl', wide);
    els.modalPanel.classList.toggle('max-w-2xl', !wide);
    els.modalRoot.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    els.modalClose.focus();
  }

  function closeModal() {
    els.modalRoot.classList.add('hidden');
    document.body.style.overflow = '';
  }

  function closeMobileMenu() {
    if (els.mobileMenu && !els.mobileMenu.classList.contains('hidden')) {
      els.mobileMenu.classList.add('hidden');
      els.menuToggle.setAttribute('aria-expanded', 'false');
    }
  }

  function updateAuthButton() {
    if (state.user) {
      const firstName = state.user.name.split(' ')[0];
      els.headerAuthBtn.textContent = `${firstName} · Portal`;
      els.headerAuthBtn.classList.add('bg-blush', 'text-crimson');
    } else {
      els.headerAuthBtn.textContent = 'Login';
      els.headerAuthBtn.classList.remove('bg-blush', 'text-crimson');
    }
    renderDemoVideos();
    renderAnnouncements();
  }

  // --- Demo Videos (YouTube) & Announcements / Flyers ---

  function renderDemoVideos() {
    if (!els.demoVideosGrid) return;
    const allVideos = state.catalog.demoVideos || [];
    const videos = state.videoFilter === 'All'
      ? allVideos
      : allVideos.filter((v) => v.course_tag === state.videoFilter);

    if (videos.length === 0) {
      els.demoVideosGrid.innerHTML = `
        <div class="md:col-span-3 bg-blush border-t-2 border-crimson p-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-md">
          <div>
            <span class="font-label text-label-sm uppercase text-crimson">YouTube Demo Library</span>
            <h3 class="font-headline text-headline-sm text-on-blush mt-xs">${allVideos.length === 0 ? 'No demo videos uploaded yet' : `No videos under "${esc(state.videoFilter)}"`}</h3>
            <p class="font-body text-body-md text-on-surface-variant mt-xs">Paste any YouTube demo lecture URL to publish it here for students.</p>
          </div>
          <button type="button" id="empty-upload-video-btn" class="shrink-0 px-md py-2 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson transition-colors">
            + Upload YouTube Video
          </button>
        </div>
      `;
      const btn = document.getElementById('empty-upload-video-btn');
      if (btn) btn.addEventListener('click', openUploadVideoModal);
      return;
    }

    els.demoVideosGrid.innerHTML = videos.map((v) => `
      <article class="h-full bg-surface border border-outline-subtle rounded-DEFAULT overflow-hidden flex flex-col justify-between hover:border-outline transition-colors duration-state-change">
        <div>
          <button type="button" data-video-id="${esc(v.id)}" class="js-watch-video group relative w-full aspect-video bg-blush overflow-hidden block text-left">
            <img src="https://img.youtube.com/vi/${esc(v.youtube_id)}/hqdefault.jpg" alt="${esc(v.title)}" class="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200">
            <span class="absolute inset-0 bg-ink/25 group-hover:bg-ink/35 transition-colors flex items-center justify-center">
              <span class="w-12 h-12 rounded-full bg-crimson text-on-crimson inline-flex items-center justify-center shadow-md">
                <span class="material-symbols-outlined text-[26px]" aria-hidden="true">play_arrow</span>
              </span>
            </span>
            ${v.duration ? `<span class="absolute bottom-2 right-2 px-sm py-xs rounded-sm bg-ink/85 text-white font-mono text-mono-sm">${esc(v.duration)}</span>` : ''}
          </button>
          <div class="p-lg pb-sm flex flex-col gap-xs">
            <span class="font-mono text-mono-sm text-crimson uppercase">${esc(v.course_tag)}</span>
            <h3 class="font-headline text-title-md text-on-surface">${esc(v.title)}</h3>
            ${v.description ? `<p class="font-body text-body-sm text-on-surface-variant">${esc(v.description)}</p>` : ''}
          </div>
        </div>
        <footer class="px-lg py-sm border-t border-outline-subtle flex items-center justify-between gap-sm">
          <button type="button" data-video-id="${esc(v.id)}" class="js-watch-video inline-flex items-center gap-xs font-label text-label-md text-crimson hover:text-deep-crimson">
            <span>Watch demo</span>
            <span class="material-symbols-outlined text-[16px]" aria-hidden="true">play_circle</span>
          </button>
          ${canDeleteItem(v)
            ? `<button type="button" data-delete-video="${esc(v.id)}" class="js-delete-video font-label text-label-sm text-error hover:underline">Delete</button>`
            : `<a href="${esc(v.youtube_url)}" target="_blank" rel="noopener noreferrer" class="font-label text-label-sm text-on-surface-variant hover:text-crimson">YouTube ↗</a>`}
        </footer>
      </article>
    `).join('');

    els.demoVideosGrid.querySelectorAll('.js-watch-video').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-video-id');
        const video = (state.catalog.demoVideos || []).find((x) => String(x.id) === String(id));
        if (video) openVideoPlayerModal(video);
      });
    });

    els.demoVideosGrid.querySelectorAll('.js-delete-video').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-delete-video');
        try {
          await api(`/api/demo-videos/${encodeURIComponent(id)}`, { method: 'DELETE' });
          state.catalog.demoVideos = state.catalog.demoVideos.filter((v) => String(v.id) !== String(id));
          renderDemoVideos();
          showToast('Demo video removed.');
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });
  }

  function openVideoPlayerModal(video) {
    const html = `
      <div class="flex flex-col gap-md">
        <div class="w-full aspect-video rounded-DEFAULT overflow-hidden bg-ink border border-outline-subtle">
          <iframe class="w-full h-full" src="https://www.youtube.com/embed/${esc(video.youtube_id)}?autoplay=1&rel=0" title="${esc(video.title)}" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>
        </div>
        ${video.description ? `<p class="font-body text-body-md text-on-surface-variant">${esc(video.description)}</p>` : ''}
        <div class="pt-sm border-t border-outline-subtle flex flex-wrap items-center justify-between gap-sm">
          <a href="${esc(video.youtube_url)}" target="_blank" rel="noopener noreferrer" class="font-label text-label-md text-crimson hover:underline">Open on YouTube ↗</a>
          <div class="flex gap-sm">
            <button type="button" id="player-demo-btn" class="px-md py-2 rounded-btn border border-crimson text-crimson font-label text-label-md hover:bg-blush">Book Live Demo</button>
            <button type="button" id="player-enrol-btn" class="px-md py-2 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson">Enroll Now</button>
          </div>
        </div>
      </div>
    `;
    openModal(video.course_tag, video.title, html, true);
    document.getElementById('player-demo-btn').addEventListener('click', () => openDemoModal(video.course_tag));
    document.getElementById('player-enrol-btn').addEventListener('click', () => openEnrolModal());
  }

  function openUploadVideoModal() {
    if (!state.user) {
      showToast('Please sign in with Google or your account to upload demo videos.');
      return openAuthOrPortalModal('student', openUploadVideoModal);
    }

    const html = `
      <form id="upload-video-form" class="flex flex-col gap-md">
        <p class="font-body text-body-md text-on-surface-variant">Paste any YouTube video URL (watch, youtu.be share link, shorts, or embed link) to publish it to the Demo Videos section.</p>
        <label class="flex flex-col gap-xs">
          <span class="font-label text-label-sm uppercase text-on-surface-variant">Video Title *</span>
          <input name="title" type="text" required placeholder="e.g., Synthesisable Verilog FSM & SPI Walkthrough" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
        </label>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-md">
          <label class="flex flex-col gap-xs">
            <span class="font-label text-label-sm uppercase text-on-surface-variant">Course Category *</span>
            <select name="courseTag" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
              <option>Digital Design</option>
              <option selected>RTL Design</option>
              <option>Design Verification</option>
              <option>Analog Design</option>
              <option>University Core</option>
            </select>
          </label>
          <label class="flex flex-col gap-xs">
            <span class="font-label text-label-sm uppercase text-on-surface-variant">Duration (Optional)</span>
            <input name="duration" type="text" placeholder="e.g., 18:40" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
          </label>
        </div>
        <label class="flex flex-col gap-xs">
          <span class="font-label text-label-sm uppercase text-on-surface-variant">YouTube URL or Video ID *</span>
          <input name="youtubeUrl" type="text" required placeholder="https://www.youtube.com/watch?v=..." class="rounded-btn border-outline focus:border-crimson focus:ring-crimson font-mono text-body-sm">
        </label>
        <label class="flex flex-col gap-xs">
          <span class="font-label text-label-sm uppercase text-on-surface-variant">Short Summary (Optional)</span>
          <textarea name="description" rows="2" placeholder="Topics covered in this demo session..." class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md"></textarea>
        </label>
        <div id="upload-video-error" class="hidden text-body-sm text-error bg-blush px-md py-sm rounded-btn"></div>
        <div class="flex justify-end gap-sm pt-xs">
          <button type="button" id="upload-video-cancel" class="px-md py-2 rounded-btn border border-outline text-on-surface font-label text-label-md hover:bg-blush">Cancel</button>
          <button type="submit" class="px-lg py-2.5 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson transition-colors">Publish Demo Video</button>
        </div>
      </form>
    `;

    openModal('Demo Videos · YouTube', 'Upload YouTube Demo Video', html);
    document.getElementById('upload-video-cancel').addEventListener('click', closeModal);

    const form = document.getElementById('upload-video-form');
    const errBox = document.getElementById('upload-video-error');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.classList.add('hidden');
      const fd = new FormData(form);
      try {
        const data = await api('/api/demo-videos', {
          method: 'POST',
          body: JSON.stringify(Object.fromEntries(fd.entries()))
        });
        state.catalog.demoVideos = [data.video, ...(state.catalog.demoVideos || [])];
        renderDemoVideos();
        closeModal();
        showToast('YouTube demo video published!');
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    });
  }

  function renderAnnouncements() {
    if (!els.announcementsGrid) return;
    const items = state.catalog.announcements || [];

    if (items.length === 0) {
      els.announcementsGrid.innerHTML = `
        <div class="md:col-span-2 bg-blush border-t-2 border-crimson p-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-md">
          <div>
            <span class="font-label text-label-sm uppercase text-crimson">Notice Board</span>
            <h3 class="font-headline text-headline-sm text-on-blush mt-xs">No announcements or flyers yet</h3>
            <p class="font-body text-body-md text-on-surface-variant mt-xs">Post batch notices and upload posters, flyers, or study notes here.</p>
          </div>
          <button type="button" id="empty-upload-notice-btn" class="shrink-0 px-md py-2 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson transition-colors">
            + Upload Flyer / Notice
          </button>
        </div>
      `;
      const btn = document.getElementById('empty-upload-notice-btn');
      if (btn) btn.addEventListener('click', openUploadAnnouncementModal);
      return;
    }

    els.announcementsGrid.innerHTML = items.map((a) => {
      const isImage = a.attachment_mime && a.attachment_mime.startsWith('image/');
      const dateStr = (a.created_at || '').slice(0, 10) || 'Recent';
      return `
        <article class="h-full bg-blush text-on-blush border-t-2 border-crimson p-lg flex flex-col justify-between gap-md">
          <div class="flex flex-col gap-sm">
            <div class="flex items-center justify-between gap-sm">
              <span class="inline-flex items-center gap-xs px-sm py-xs rounded-sm bg-surface text-crimson font-label text-label-sm uppercase">${esc(a.category)}${a.pinned ? ' · Pinned' : ''}</span>
              <span class="font-mono text-mono-sm text-on-surface-variant">${esc(dateStr)}</span>
            </div>
            <h3 class="font-headline text-headline-sm text-on-blush">${esc(a.title)}</h3>
            <p class="font-body text-body-md text-on-surface-variant">${esc(a.body)}</p>
            ${isImage && a.attachment_path ? `
              <button type="button" data-announcement-id="${esc(a.id)}" class="js-preview-attachment rounded-DEFAULT overflow-hidden border border-outline bg-surface block text-left">
                <img src="${esc(a.attachment_path)}" alt="${esc(a.title)}" class="w-full max-h-48 object-cover block">
              </button>
            ` : ''}
          </div>
          <footer class="pt-xs border-t border-outline-subtle flex flex-wrap items-center justify-between gap-sm">
            <div class="flex flex-wrap items-center gap-md">
              ${a.attachment_path ? `
                <button type="button" data-announcement-id="${esc(a.id)}" class="js-preview-attachment inline-flex items-center gap-xs font-label text-label-md text-crimson hover:text-deep-crimson">
                  <span class="material-symbols-outlined text-[16px]" aria-hidden="true">${isImage ? 'visibility' : 'description'}</span>
                  <span>${isImage ? 'View Flyer' : 'Preview / Open'}</span>
                </button>
                <a href="${esc(a.attachment_path)}" download="${esc(a.attachment_name || 'attachment')}" class="inline-flex items-center gap-xs font-label text-label-sm text-on-surface-variant hover:text-crimson">
                  <span class="material-symbols-outlined text-[16px]" aria-hidden="true">download</span>
                  <span>${esc(a.attachment_name || 'Download')}</span>
                </a>
              ` : '<span class="font-label text-label-sm text-on-surface-variant">Official Notice</span>'}
            </div>
            ${canDeleteItem(a) ? `<button type="button" data-delete-announcement="${esc(a.id)}" class="js-delete-announcement font-label text-label-sm text-error hover:underline">Delete</button>` : ''}
          </footer>
        </article>
      `;
    }).join('');

    els.announcementsGrid.querySelectorAll('.js-preview-attachment').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-announcement-id');
        const item = (state.catalog.announcements || []).find((x) => String(x.id) === String(id));
        if (item) openAttachmentPreviewModal(item);
      });
    });

    els.announcementsGrid.querySelectorAll('.js-delete-announcement').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-delete-announcement');
        try {
          await api(`/api/announcements/${encodeURIComponent(id)}`, { method: 'DELETE' });
          state.catalog.announcements = state.catalog.announcements.filter((x) => String(x.id) !== String(id));
          renderAnnouncements();
          showToast('Announcement deleted.');
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });
  }

  function openUploadAnnouncementModal() {
    if (!state.user) {
      showToast('Please sign in with Google or your account to upload flyers or announcements.');
      return openAuthOrPortalModal('student', openUploadAnnouncementModal);
    }

    const html = `
      <form id="upload-notice-form" class="flex flex-col gap-md">
        <p class="font-body text-body-md text-on-surface-variant">Publish an institute announcement and optionally attach a flyer, poster (PNG/JPG/WEBP/SVG), PDF brochure, or study notes (TXT/MD, up to 650 KB for cloud storage).</p>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-md">
          <label class="flex flex-col gap-xs">
            <span class="font-label text-label-sm uppercase text-on-surface-variant">Title *</span>
            <input name="title" type="text" required placeholder="e.g., Weekend UVM Workshop Poster" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
          </label>
          <label class="flex flex-col gap-xs">
            <span class="font-label text-label-sm uppercase text-on-surface-variant">Category *</span>
            <select name="category" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
              <option>Flyer</option>
              <option>Poster</option>
              <option>Notes</option>
              <option>Announcement</option>
            </select>
          </label>
        </div>
        <label class="flex flex-col gap-xs">
          <span class="font-label text-label-sm uppercase text-on-surface-variant">Details / Description *</span>
          <textarea name="body" rows="3" required placeholder="Key dates, eligibility, or summary of attached notes..." class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md"></textarea>
        </label>
        <label class="flex flex-col gap-xs">
          <span class="font-label text-label-sm uppercase text-on-surface-variant">Attach Flyer / Poster / PDF / Notes (Optional)</span>
          <input id="notice-file-input" type="file" accept=".png,.jpg,.jpeg,.webp,.svg,.pdf,.txt,.md" class="block w-full text-body-sm text-on-surface-variant file:mr-md file:py-2 file:px-md file:rounded-btn file:border-0 file:bg-blush file:text-crimson file:font-label file:text-label-md hover:file:bg-surface-container-high">
        </label>
        <label class="flex items-center gap-sm cursor-pointer">
          <input name="pinned" type="checkbox" class="rounded-sm text-crimson focus:ring-crimson border-outline">
          <span class="font-body text-body-sm text-on-surface">Pin this notice to the top</span>
        </label>
        <div id="upload-notice-error" class="hidden text-body-sm text-error bg-blush px-md py-sm rounded-btn"></div>
        <div class="flex justify-end gap-sm pt-xs">
          <button type="button" id="upload-notice-cancel" class="px-md py-2 rounded-btn border border-outline text-on-surface font-label text-label-md hover:bg-blush">Cancel</button>
          <button type="submit" class="px-lg py-2.5 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson transition-colors">Publish Now</button>
        </div>
      </form>
    `;

    openModal('Announcements & Flyers', 'Post Notice or Upload Flyer / Notes', html);
    document.getElementById('upload-notice-cancel').addEventListener('click', closeModal);

    const form = document.getElementById('upload-notice-form');
    const fileInput = document.getElementById('notice-file-input');
    const errBox = document.getElementById('upload-notice-error');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.classList.add('hidden');
      const fd = new FormData(form);
      const payload = {
        title: fd.get('title'),
        category: fd.get('category'),
        body: fd.get('body'),
        pinned: form.querySelector('input[name="pinned"]').checked
      };

      const file = fileInput.files && fileInput.files[0];
      if (file) {
        if (file.size > 650 * 1024) {
          errBox.textContent = 'Please keep attached files at 650 KB or smaller for permanent cloud storage.';
          errBox.classList.remove('hidden');
          return;
        }
        payload.fileName = file.name;
        payload.mimeType = file.type;
        payload.dataBase64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('Failed to read selected file.'));
          reader.readAsDataURL(file);
        });
      }

      try {
        const data = await api('/api/announcements', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        state.catalog.announcements = [data.announcement, ...(state.catalog.announcements || [])];
        renderAnnouncements();
        closeModal();
        showToast('Announcement published!');
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    });
  }

  function openAttachmentPreviewModal(item) {
    const isImage = item.attachment_mime && item.attachment_mime.startsWith('image/');
    const isPdf = item.attachment_mime === 'application/pdf';
    let viewerHtml = `<p class="font-body text-body-md text-on-surface-variant">Use the download button below to open <strong>${esc(item.attachment_name || 'this file')}</strong>.</p>`;
    if (isImage) {
      viewerHtml = `<img src="${esc(item.attachment_path)}" alt="${esc(item.title)}" class="w-full rounded-DEFAULT border border-outline-subtle bg-blush">`;
    } else if (isPdf) {
      viewerHtml = `<iframe src="${esc(item.attachment_path)}" title="${esc(item.title)}" class="w-full h-[60vh] rounded-DEFAULT border border-outline-subtle"></iframe>`;
    } else if (item.attachment_mime && item.attachment_mime.startsWith('text/')) {
      viewerHtml = `<iframe src="${esc(item.attachment_path)}" title="${esc(item.title)}" class="w-full h-64 rounded-DEFAULT border border-outline-subtle bg-blush/40"></iframe>`;
    }

    const html = `
      <div class="flex flex-col gap-md">
        <p class="font-body text-body-md text-on-surface-variant">${esc(item.body)}</p>
        ${viewerHtml}
        <div class="pt-sm border-t border-outline-subtle flex justify-between items-center">
          <span class="font-mono text-mono-sm text-on-surface-variant">${esc(item.attachment_name || '')}</span>
          <a href="${esc(item.attachment_path)}" download="${esc(item.attachment_name || 'file')}" class="inline-flex items-center gap-xs px-md py-2 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson">
            <span class="material-symbols-outlined text-[18px]" aria-hidden="true">download</span>
            <span>Download File</span>
          </a>
        </div>
      </div>
    `;
    openModal(item.category, item.title, html, true);
  }

  // --- Payment Portal with UPI QR Scanner ---

  function buildQrSvg(upiUri) {
    if (typeof globalThis.qrcode === 'function') {
      const qr = globalThis.qrcode(0, 'M');
      qr.addData(upiUri);
      qr.make();
      return qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
    }
    // Crisp fallback SVG scanner pattern if CDN is offline
    return `
      <svg viewBox="0 0 120 120" class="w-44 h-44 mx-auto" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="UPI Payment QR Scanner">
        <rect width="120" height="120" fill="#FFFFFF"/>
        <rect x="8" y="8" width="30" height="30" fill="none" stroke="#1E1A1B" stroke-width="5"/>
        <rect x="16" y="16" width="14" height="14" fill="#C41230"/>
        <rect x="82" y="8" width="30" height="30" fill="none" stroke="#1E1A1B" stroke-width="5"/>
        <rect x="90" y="16" width="14" height="14" fill="#C41230"/>
        <rect x="8" y="82" width="30" height="30" fill="none" stroke="#1E1A1B" stroke-width="5"/>
        <rect x="16" y="90" width="14" height="14" fill="#C41230"/>
        <path d="M48 12h8v8h-8zm16 0h8v16h-8zm-16 16h8v12h-8zm16 12h12v8H64zM12 48h16v8H12zm24 0h12v16H36zm20 8h16v8H56zm24 0h12v12H80zm16-8h12v8H96zM48 72h16v12H48zm24 8h12v16H72zm-24 16h12v16H48zm40 0h20v12H88z" fill="#1E1A1B"/>
      </svg>
    `;
  }

  const WEB3FORMS_ACCESS_KEY = '4dc63991-d943-4005-b81d-cd858c35f123';

  function formatCourseConfirmationMessage({
    studentName,
    email,
    phone,
    courseId,
    courseTitle,
    referenceCode,
    batchPreference,
    amountInr,
    utrNumber,
    eventType
  }) {
    const course = state.catalog.courses.find((c) => c.id === courseId);
    const lines = [
      'SILICOBRIDGE INSTITUTE — COURSE CONFIRMATION',
      '============================================================',
      `Student Name : ${studentName}`,
      `Email        : ${email}`,
      `Phone        : ${phone || 'N/A'}`,
      `Reference ID : ${referenceCode}`,
      `Status       : ${eventType === 'payment' ? `Payment Submitted (UTR: ${utrNumber}, ₹${Number(amountInr).toLocaleString('en-IN')})` : 'Enrollment Confirmed'}`,
      ''
    ];

    if (course) {
      lines.push(
        '------------------------------------------------------------',
        course.code || '',
        course.title,
        '------------------------------------------------------------',
        `Schedule   : ${course.schedule}`,
        `Next Batch : ${course.nextBatch}`,
        `Tools      : ${course.tools}`,
        `Fee        : ₹${Number(course.feeInr).toLocaleString('en-IN')}`,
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
        `Capstone: ${course.capstoneTitle}`,
        course.capstoneSummary || ''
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

  async function sendWeb3FormsCourseConfirmation(details) {
    const course = state.catalog.courses.find((c) => c.id === details.courseId);
    const displayCourse = course ? `${course.code} — ${course.title}` : (details.courseTitle || details.courseId);
    const message = formatCourseConfirmationMessage(details);

    try {
      const res = await fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          access_key: WEB3FORMS_ACCESS_KEY,
          subject: `Silicobridge Institute — Course Confirmation: ${details.courseTitle || (course && course.title) || 'VLSI Course'} (${details.referenceCode})`,
          from_name: 'Silicobridge Institute',
          name: details.studentName,
          email: details.email,
          replyto: details.email,
          Course: displayCourse,
          'Reference ID': details.referenceCode,
          Schedule: (course && course.schedule) || details.batchPreference || '',
          message
        })
      });
      const data = await res.json();
      return Boolean(res.ok && data.success);
    } catch (err) {
      console.error('Web3Forms submission failed:', err);
      return false;
    }
  }

  async function sendWeb3FormsDemoNotification(booking, formValues) {
    const matchedCourse = state.catalog.courses.find(
      (c) => c.title.toLowerCase() === String(booking.courseInterest || '').toLowerCase()
    );

    const lines = [
      'SILICOBRIDGE INSTITUTE — NEW FREE DEMO BOOKING',
      '============================================================',
      `Booking ID            : #DEMO-${booking.id}`,
      `Full Name             : ${booking.name}`,
      `Phone / WhatsApp      : ${booking.phone}`,
      `Email Address         : ${booking.email}`,
      `Preferred Demo Slot   : ${booking.preferredSlot}`,
      `Course / Track        : ${booking.courseInterest}`,
      `Background / Question : ${formValues.message ? formValues.message.trim() : 'None provided'}`,
      `Owner Mail            : silicobridgeinstitute@gmail.com`
    ];

    if (matchedCourse) {
      lines.push(
        '',
        '------------------------------------------------------------',
        `${matchedCourse.code || ''} — ${matchedCourse.title}`,
        `Schedule   : ${matchedCourse.schedule}`,
        `Next Batch : ${matchedCourse.nextBatch}`,
        `Fee        : ₹${Number(matchedCourse.feeInr).toLocaleString('en-IN')}`
      );
    }

    try {
      const res = await fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          access_key: WEB3FORMS_ACCESS_KEY,
          subject: `Silicobridge Institute — Free Demo Request: ${booking.name} (#DEMO-${booking.id})`,
          from_name: 'Silicobridge Institute',
          name: booking.name,
          email: booking.email,
          replyto: booking.email,
          'Booking ID': `#DEMO-${booking.id}`,
          'Phone / WhatsApp': booking.phone,
          'Preferred Demo Slot': booking.preferredSlot,
          'Course / Track Interest': booking.courseInterest,
          'Background / Question': formValues.message ? formValues.message.trim() : 'None provided',
          message: lines.join('\n')
        })
      });
      const data = await res.json();
      return Boolean(res.ok && data.success);
    } catch (err) {
      console.error('Web3Forms demo notification failed:', err);
      return false;
    }
  }

  function openPaymentModal(preselectId = 'rtl-design') {
    const paymentOptions = [
      ...state.catalog.courses.map((c) => ({ id: c.id, title: c.title, fee: c.feeInr })),
      { id: 'university-core', title: 'University Core (24 ECE Subjects)', fee: 9999 },
      { id: 'seat-booking', title: 'Seat Reservation Deposit (Any Course)', fee: 2000 }
    ];
    const upiId = '7596950964@upi';

    const html = `
      <div class="grid grid-cols-1 md:grid-cols-12 gap-lg items-start">
        <!-- Left: UPI QR Scanner -->
        <div class="md:col-span-5 bg-blush border-t-2 border-crimson p-lg rounded-DEFAULT flex flex-col items-center text-center gap-sm">
          <span class="font-label text-label-sm uppercase text-crimson">Scan &amp; Pay via UPI</span>
          <div id="payment-qr-box" class="bg-white p-md rounded-DEFAULT border border-outline w-48 h-48 flex items-center justify-center"></div>
          <div class="font-headline text-headline-md text-on-blush" id="payment-amount-display">₹18,999</div>
          <div class="flex items-center gap-xs bg-surface px-sm py-xs rounded-btn border border-outline-subtle">
            <span class="font-mono text-mono-sm text-on-surface">${upiId}</span>
            <button type="button" id="copy-upi-btn" class="font-label text-label-sm text-crimson hover:underline">Copy</button>
          </div>
          <p class="font-body text-body-sm text-on-surface-variant">Supports Google Pay, PhonePe, Paytm &amp; BHIM UPI</p>
        </div>

        <!-- Right: UTR Confirmation Form -->
        <form id="payment-form" class="md:col-span-7 flex flex-col gap-md">
          <label class="flex flex-col gap-xs">
            <span class="font-label text-label-sm uppercase text-on-surface-variant">Course / Fee Plan *</span>
            <select id="payment-course-select" name="courseId" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
              ${paymentOptions.map((o) => `<option value="${esc(o.id)}" data-title="${esc(o.title)}" data-fee="${o.fee}" ${o.id === preselectId ? 'selected' : ''}>${esc(o.title)} — ₹${o.fee.toLocaleString('en-IN')}</option>`).join('')}
            </select>
          </label>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-md">
            <label class="flex flex-col gap-xs">
              <span class="font-label text-label-sm uppercase text-on-surface-variant">Student Name *</span>
              <input name="studentName" type="text" required value="${esc(state.user?.name || '')}" placeholder="Full name" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
            </label>
            <label class="flex flex-col gap-xs">
              <span class="font-label text-label-sm uppercase text-on-surface-variant">Phone / WhatsApp *</span>
              <input name="phone" type="tel" required value="${esc(state.user?.phone || '')}" placeholder="+91 98765 43210" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
            </label>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-md">
            <label class="flex flex-col gap-xs">
              <span class="font-label text-label-sm uppercase text-on-surface-variant">Email Address *</span>
              <input name="email" type="email" required value="${esc(state.user?.email || '')}" placeholder="student@example.com" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
            </label>
            <label class="flex flex-col gap-xs">
              <span class="font-label text-label-sm uppercase text-on-surface-variant">Amount (INR) *</span>
              <input id="payment-amount-input" name="amountInr" type="number" min="1" required class="rounded-btn border-outline focus:border-crimson focus:ring-crimson font-mono text-body-md">
            </label>
          </div>
          <label class="flex flex-col gap-xs">
            <span class="font-label text-label-sm uppercase text-on-surface-variant">UPI Transaction / UTR Reference *</span>
            <input name="utrNumber" type="text" minlength="6" required placeholder="e.g., 435190812345" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson font-mono text-body-md">
          </label>
          <div id="payment-error" class="hidden text-body-sm text-error bg-blush px-md py-sm rounded-btn"></div>
          <div class="flex justify-end gap-sm pt-xs">
            <button type="button" id="payment-cancel-btn" class="px-md py-2 rounded-btn border border-outline text-on-surface font-label text-label-md hover:bg-blush">Cancel</button>
            <button type="submit" class="px-lg py-2.5 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson transition-colors">Submit Payment Receipt</button>
          </div>
        </form>
      </div>
    `;

    openModal('Payment Portal', 'UPI QR Scanner & Fee Receipt', html, true);

    const courseSelect = document.getElementById('payment-course-select');
    const amountInput = document.getElementById('payment-amount-input');
    const amountDisplay = document.getElementById('payment-amount-display');
    const qrBox = document.getElementById('payment-qr-box');

    function syncQr() {
      const opt = courseSelect.options[courseSelect.selectedIndex];
      const fee = Number(amountInput.value) || Number(opt.getAttribute('data-fee')) || 18999;
      const title = opt.getAttribute('data-title') || 'VLSI Course';
      amountDisplay.textContent = `₹${fee.toLocaleString('en-IN')}`;
      const upiUri = `upi://pay?pa=${upiId}&pn=Silicobridge%20Institute&am=${fee}&cu=INR&tn=${encodeURIComponent(title)}`;
      qrBox.innerHTML = buildQrSvg(upiUri);
      const svgEl = qrBox.querySelector('svg');
      if (svgEl) {
        svgEl.classList.add('w-full', 'h-full');
      }
    }

    const initOpt = courseSelect.options[courseSelect.selectedIndex];
    amountInput.value = initOpt ? initOpt.getAttribute('data-fee') : '18999';
    syncQr();

    courseSelect.addEventListener('change', () => {
      const opt = courseSelect.options[courseSelect.selectedIndex];
      amountInput.value = opt.getAttribute('data-fee');
      syncQr();
    });
    amountInput.addEventListener('input', syncQr);

    document.getElementById('copy-upi-btn').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(upiId);
        showToast('UPI ID copied!');
      } catch {
        showToast(`UPI ID: ${upiId}`);
      }
    });

    document.getElementById('payment-cancel-btn').addEventListener('click', closeModal);

    const form = document.getElementById('payment-form');
    const errBox = document.getElementById('payment-error');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.classList.add('hidden');
      const fd = new FormData(form);
      const opt = courseSelect.options[courseSelect.selectedIndex];
      try {
        const data = await api('/api/payments', {
          method: 'POST',
          body: JSON.stringify({
            studentName: fd.get('studentName'),
            email: fd.get('email'),
            phone: fd.get('phone'),
            courseId: fd.get('courseId'),
            courseTitle: opt.getAttribute('data-title'),
            amountInr: Number(fd.get('amountInr')),
            utrNumber: fd.get('utrNumber')
          })
        });
        const p = data.payment;
        const userEmailSent = Boolean(data.emailNotification && data.emailNotification.sent);
        const emailSent = await sendWeb3FormsCourseConfirmation({
          studentName: fd.get('studentName'),
          email: fd.get('email'),
          phone: fd.get('phone'),
          courseId: fd.get('courseId'),
          courseTitle: opt.getAttribute('data-title'),
          referenceCode: p.reference_code,
          amountInr: Number(fd.get('amountInr')),
          utrNumber: fd.get('utrNumber'),
          eventType: 'payment'
        });
        els.modalBody.innerHTML = `
          <div class="flex flex-col gap-md">
            <div class="bg-blush border-t-2 border-crimson p-lg rounded-DEFAULT">
              <span class="font-mono text-mono-sm text-crimson">${esc(p.reference_code)}</span>
              <h3 class="font-headline text-headline-sm text-on-blush mt-xs">Payment Receipt Submitted</h3>
              <p class="font-body text-body-md text-on-surface-variant mt-xs">
                Received UTR <strong>${esc(p.utr_number)}</strong> for <strong>${esc(p.course_title)}</strong> (<strong>₹${Number(p.amount_inr).toLocaleString('en-IN')}</strong>). Our admissions team will verify your payment shortly.
              </p>
              <p class="font-body text-body-sm text-on-surface-variant mt-sm">
                ${userEmailSent
                  ? `A confirmation email with the full course details has been sent from <strong>silicobridgeinstitute@gmail.com</strong> to <strong>${esc(fd.get('email'))}</strong>.`
                  : (emailSent
                    ? `Your payment receipt is recorded and notified to the institute.`
                    : `Your payment receipt is recorded. (Email notification could not be reached right now.)`)}
              </p>
            </div>
            <div class="flex justify-end gap-sm">
              <button type="button" id="pay-done-btn" class="px-lg py-2 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson">Done</button>
            </div>
          </div>
        `;
        document.getElementById('pay-done-btn').addEventListener('click', closeModal);
        showToast(`Payment submitted (${p.reference_code})`);
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    });
  }

  // --- Modal Views ---

  function openCourseSyllabus(courseId) {
    const course = state.catalog.courses.find((c) => c.id === courseId);
    if (!course) {
      showToast('Course details are still loading, please try again.', true);
      return;
    }

    const modulesHtml = course.syllabus.map((m, idx) => `
      <div class="border border-outline-subtle rounded-DEFAULT p-md bg-surface">
        <div class="flex flex-wrap items-center justify-between gap-xs mb-xs">
          <span class="font-headline text-title-md text-on-surface">${esc(m.module)}</span>
          <span class="font-mono text-mono-sm text-crimson bg-blush px-sm py-xs rounded-sm">${esc(m.weeks)}</span>
        </div>
        <ul class="space-y-xs text-body-sm text-on-surface-variant list-disc pl-5">
          ${m.topics.map((t) => `<li>${esc(t)}</li>`).join('')}
        </ul>
      </div>
    `).join('');

    const html = `
      <div class="flex flex-col gap-md">
        <p class="font-body text-body-md text-on-surface-variant">${esc(course.summary)}</p>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-sm">
          <div class="bg-blush p-md rounded-DEFAULT border-t-2 border-crimson">
            <span class="block font-label text-label-sm uppercase text-crimson">Open Tools</span>
            <span class="font-body text-body-sm text-on-blush font-semibold">${esc(course.tools)}</span>
          </div>
          <div class="bg-blush p-md rounded-DEFAULT border-t-2 border-crimson">
            <span class="block font-label text-label-sm uppercase text-crimson">Next Batch</span>
            <span class="font-body text-body-sm text-on-blush font-semibold">${esc(course.nextBatch)}</span>
          </div>
          <div class="bg-blush p-md rounded-DEFAULT border-t-2 border-crimson">
            <span class="block font-label text-label-sm uppercase text-crimson">Tuition Fee</span>
            <span class="font-body text-body-sm text-on-blush font-semibold">₹${course.feeInr.toLocaleString('en-IN')} · Career Add-ons Free</span>
          </div>
        </div>

        <div class="bg-surface-container p-md rounded-DEFAULT border border-outline-subtle">
          <span class="block font-label text-label-sm uppercase text-crimson">Capstone Project</span>
          <h3 class="font-headline text-headline-sm text-on-surface mt-xs">${esc(course.capstoneTitle)}</h3>
          <p class="font-body text-body-sm text-on-surface-variant mt-xs">${esc(course.capstoneSummary)}</p>
        </div>

        <div class="flex flex-col gap-sm">
          <h3 class="font-headline text-title-md text-on-surface">Curriculum Roadmap (${course.syllabus.length} Modules)</h3>
          ${modulesHtml}
        </div>

        <div class="pt-md border-t border-outline-subtle flex flex-wrap items-center justify-between gap-sm">
          <span class="font-body text-body-sm text-on-surface-variant">${esc(course.schedule)}</span>
          <div class="flex flex-wrap items-center gap-sm">
            <button type="button" id="modal-book-demo-btn" class="px-md py-2 rounded-btn border border-crimson text-crimson font-label text-label-md hover:bg-blush transition-colors">Book Free Demo</button>
            <button type="button" id="modal-enrol-course-btn" class="px-md py-2 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson transition-colors">Enroll Now</button>
          </div>
        </div>
      </div>
    `;

    openModal(course.code, course.title, html, true);
    document.getElementById('modal-book-demo-btn').addEventListener('click', () => openDemoModal(course.title));
    document.getElementById('modal-enrol-course-btn').addEventListener('click', () => openEnrolModal(course.id));
  }

  function renderUniversityCoreBody(year) {
    state.activeYear = year;
    const subjects = state.catalog.subjects.filter((s) => s.year === year);
    const tabs = [1, 2, 3, 4].map((y) => {
      const active = y === year;
      return `<button type="button" data-year="${y}" class="js-year-tab px-md py-2 rounded-btn font-label text-label-md transition-colors ${active ? 'bg-crimson text-on-crimson' : 'bg-blush text-on-blush hover:bg-surface-container-high'}">Year ${y}</button>`;
    }).join('');

    const cards = subjects.map((s) => `
      <div class="border border-outline-subtle rounded-DEFAULT p-md bg-surface flex flex-col gap-xs">
        <div class="flex items-center justify-between gap-sm">
          <span class="font-mono text-mono-sm text-crimson">${esc(s.code)} · SEM ${s.semester}</span>
          <span class="font-label text-label-sm text-on-surface-variant">${s.credits} Credits</span>
        </div>
        <h4 class="font-headline text-title-md text-on-surface">${esc(s.title)}</h4>
        <ul class="text-body-sm text-on-surface-variant list-disc pl-5 space-y-xs">
          ${s.topics.map((t) => `<li>${esc(t)}</li>`).join('')}
        </ul>
      </div>
    `).join('');

    return `
      <div class="flex flex-col gap-md">
        <p class="font-body text-body-md text-on-surface-variant">Complete B.Tech Electronics &amp; Communication Engineering (ECE) mastery across 24 core subjects, mapped semester by semester from Year 1 fundamentals to Year 4 VLSI &amp; SoC design.</p>
        <div class="flex flex-wrap items-center gap-sm">${tabs}</div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-md">${cards}</div>
        <div class="pt-md border-t border-outline-subtle flex flex-wrap items-center justify-between gap-sm">
          <span class="font-body text-body-sm text-on-surface-variant">Includes live doubt-clearing, university exam prep, and lab walkthroughs.</span>
          <button type="button" id="uc-enrol-btn" class="px-md py-2 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson transition-colors">Enroll in University Core</button>
        </div>
      </div>
    `;
  }

  function openUniversityCoreModal(year = 1) {
    openModal('Track 1 · 24 ECE Subjects', 'University Core Curriculum (Year 1 – Year 4)', renderUniversityCoreBody(year), true);
    wireUniversityCoreEvents();
  }

  function wireUniversityCoreEvents() {
    els.modalBody.querySelectorAll('.js-year-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const yr = Number(btn.getAttribute('data-year'));
        els.modalBody.innerHTML = renderUniversityCoreBody(yr);
        wireUniversityCoreEvents();
      });
    });
    const enrolBtn = document.getElementById('uc-enrol-btn');
    if (enrolBtn) {
      enrolBtn.addEventListener('click', () => openEnrolModal('university-core'));
    }
  }

  function openProjectModal(projectId) {
    const proj = state.catalog.projects.find((p) => p.id === projectId);
    if (!proj) return;

    const specsHtml = proj.specs.map((sp) => `
      <div class="bg-blush p-md rounded-DEFAULT border-t-2 border-crimson">
        <span class="block font-label text-label-sm uppercase text-crimson">${esc(sp.label)}</span>
        <span class="font-body text-body-sm text-on-blush font-semibold">${esc(sp.value)}</span>
      </div>
    `).join('');

    const deliverablesHtml = proj.deliverables.map((d) => `
      <li class="flex items-start gap-sm font-body text-body-sm text-on-surface-variant">
        <span class="material-symbols-outlined text-[18px] text-crimson shrink-0 mt-0.5" aria-hidden="true">task_alt</span>
        <span>${esc(d)}</span>
      </li>
    `).join('');

    const html = `
      <div class="flex flex-col gap-md">
        <p class="font-body text-body-md text-on-surface-variant">${esc(proj.summary)}</p>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-sm">${specsHtml}</div>
        <div>
          <h3 class="font-headline text-title-md text-on-surface mb-sm">Verified Project Deliverables</h3>
          <ul class="space-y-sm">${deliverablesHtml}</ul>
        </div>
        <div>
          <h3 class="font-headline text-title-md text-on-surface mb-xs">Sample RTL / Verification Code</h3>
          <pre class="bg-ink text-blush p-md rounded-DEFAULT overflow-x-auto font-mono text-[12px] leading-relaxed"><code>${esc(proj.codeSnippet)}</code></pre>
        </div>
        <div class="pt-md border-t border-outline-subtle flex flex-wrap justify-end gap-sm">
          <button type="button" id="proj-syllabus-btn" class="px-md py-2 rounded-btn border border-crimson text-crimson font-label text-label-md hover:bg-blush transition-colors">View Course Syllabus</button>
          <button type="button" id="proj-enrol-btn" class="px-md py-2 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson transition-colors">Build This Project</button>
        </div>
      </div>
    `;

    openModal(proj.trackLabel, proj.title, html, true);
    document.getElementById('proj-syllabus-btn').addEventListener('click', () => openCourseSyllabus(proj.courseId));
    document.getElementById('proj-enrol-btn').addEventListener('click', () => openEnrolModal(proj.courseId));
  }

  function openCareerAddonsModal() {
    const items = [
      { title: 'ATS-Friendly Semiconductor Resume Clinic', desc: 'Tailored templates highlighting RTL projects, EDA tools, sky130 tapeout labs, and verification metrics.' },
      { title: 'GitHub Portfolio & Waveform Documentation', desc: 'Structure clean repositories with Verilator CI badges, GTKWave captures, and professional spec READMEs.' },
      { title: 'LinkedIn Profile & Recruiter Positioning', desc: 'Optimize headlines, project showcases, and outreach to semiconductor hiring managers.' },
      { title: '1-on-1 Mock Technical & HR Interviews', desc: 'Live whiteboard drills on FSMs, CDC, setup/hold timing, SV/UVM debugging, and analog gain/stability.' },
      { title: 'Soft Skills & Engineering Communication', desc: 'Present design reviews clearly and defend architectural tradeoffs during panel interviews.' }
    ];
    const html = `
      <div class="flex flex-col gap-md">
        <p class="font-body text-body-md text-on-surface-variant">Every course at Silicobridge Institute includes dedicated career mentorship at zero extra fee.</p>
        <div class="space-y-sm">
          ${items.map((item) => `
            <div class="bg-blush p-md rounded-DEFAULT border-t-2 border-crimson">
              <h3 class="font-headline text-title-md text-on-blush">${esc(item.title)}</h3>
              <p class="font-body text-body-sm text-on-surface-variant mt-xs">${esc(item.desc)}</p>
            </div>
          `).join('')}
        </div>
        <div class="pt-md border-t border-outline-subtle flex justify-end gap-sm">
          <button type="button" id="career-demo-btn" class="px-md py-2 rounded-btn border border-crimson text-crimson font-label text-label-md hover:bg-blush">Book Free Demo</button>
          <button type="button" id="career-enrol-btn" class="px-md py-2 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson">Enroll With Career Add-ons</button>
        </div>
      </div>
    `;
    openModal('Track 3 · Free With Every Course', 'Career Add-ons With Mentors', html);
    document.getElementById('career-demo-btn').addEventListener('click', () => openDemoModal());
    document.getElementById('career-enrol-btn').addEventListener('click', () => openEnrolModal());
  }

  function openFacultyModal() {
    const f = state.catalog.faculty[0] || {
      name: 'Swarnava Ghosh',
      initial: 'S',
      role: 'Senior RTL Engineer · 8 yrs',
      bio: 'Led ASIC RTL microarchitecture, CDC closure, and UVM verification across high-speed peripheral subsystems.',
      specialties: ['Synthesisable SystemVerilog', 'SPI / I2C / AMBA Protocols', 'Lint & Yosys Synthesis']
    };
    const html = `
      <div class="flex flex-col gap-md">
        <div class="flex items-center gap-md bg-blush p-md rounded-DEFAULT">
          <div class="w-14 h-14 rounded-full bg-crimson text-on-crimson inline-flex items-center justify-center shrink-0">
            <span class="font-headline text-headline-md">${esc(f.initial)}</span>
          </div>
          <div>
            <h3 class="font-headline text-headline-sm text-on-blush">${esc(f.name)}</h3>
            <p class="font-body text-body-md text-on-surface-variant">${esc(f.role)}</p>
          </div>
        </div>
        <p class="font-body text-body-md text-on-surface-variant">${esc(f.bio)}</p>
        <div>
          <span class="block font-label text-label-sm uppercase text-crimson mb-xs">Core Specialties</span>
          <div class="flex flex-wrap gap-xs">
            ${f.specialties.map((s) => `<span class="px-sm py-xs rounded-sm bg-blush text-crimson font-label text-label-sm">${esc(s)}</span>`).join('')}
          </div>
        </div>
        <div class="pt-md border-t border-outline-subtle flex justify-end">
          <button type="button" id="faculty-demo-btn" class="px-md py-2 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson">Attend Live Demo With Swarnava</button>
        </div>
      </div>
    `;
    openModal('Lead Faculty', f.name, html);
    document.getElementById('faculty-demo-btn').addEventListener('click', () => openDemoModal('RTL Design'));
  }

  function openDemoModal(preselectCourse = '') {
    const courseOptions = [
      'The Ultimate VLSI Roadmap (All 4 Courses)',
      ...state.catalog.courses.map((c) => c.title),
      'University Core (24 ECE Subjects)'
    ];
    const html = `
      <form id="demo-form" class="flex flex-col gap-md">
        <p class="font-body text-body-md text-on-surface-variant">Reserve your free live demo class and optionally open a pre-filled WhatsApp chat with our VLSI admissions counsellor (+91 7596 950 964).</p>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-md">
          <label class="flex flex-col gap-xs">
            <span class="font-label text-label-sm uppercase text-on-surface-variant">Full Name *</span>
            <input name="name" type="text" required value="${esc(state.user?.name || '')}" placeholder="e.g., Rohan Sen" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
          </label>
          <label class="flex flex-col gap-xs">
            <span class="font-label text-label-sm uppercase text-on-surface-variant">Phone / WhatsApp *</span>
            <input name="phone" type="tel" required value="${esc(state.user?.phone || '')}" placeholder="+91 98765 43210" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
          </label>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-md">
          <label class="flex flex-col gap-xs">
            <span class="font-label text-label-sm uppercase text-on-surface-variant">Email Address *</span>
            <input name="email" type="email" required value="${esc(state.user?.email || '')}" placeholder="you@example.com" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
          </label>
          <label class="flex flex-col gap-xs">
            <span class="font-label text-label-sm uppercase text-on-surface-variant">Preferred Demo Slot</span>
            <select name="preferredSlot" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
              <option>This Saturday · 6:00 PM IST</option>
              <option>This Sunday · 11:00 AM IST</option>
              <option>Weekday Evening · 8:00 PM IST</option>
            </select>
          </label>
        </div>
        <label class="flex flex-col gap-xs">
          <span class="font-label text-label-sm uppercase text-on-surface-variant">Course / Track Interest</span>
          <select name="courseInterest" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
            ${courseOptions.map((opt) => `<option value="${esc(opt)}" ${opt === preselectCourse ? 'selected' : ''}>${esc(opt)}</option>`).join('')}
          </select>
        </label>
        <label class="flex flex-col gap-xs">
          <span class="font-label text-label-sm uppercase text-on-surface-variant">Background / Question (Optional)</span>
          <textarea name="message" rows="2" placeholder="e.g., 3rd year ECE student, looking to start with RTL Design..." class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md"></textarea>
        </label>
        <div id="demo-error" class="hidden text-body-sm text-error bg-blush px-md py-sm rounded-btn"></div>
        <div class="flex flex-wrap items-center justify-between gap-sm pt-xs">
          <a href="tel:+917596950964" class="font-label text-label-md text-crimson hover:underline">Or call +91 7596 950 964</a>
          <button type="submit" class="px-lg py-2.5 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson transition-colors">Confirm Free Demo</button>
        </div>
      </form>
    `;

    openModal('Admissions & Demo', 'Book a Free Demo Class', html);

    const form = document.getElementById('demo-form');
    const errBox = document.getElementById('demo-error');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.classList.add('hidden');
      const fd = new FormData(form);
      const formValues = Object.fromEntries(fd.entries());
      try {
        const data = await api('/api/demo-bookings', {
          method: 'POST',
          body: JSON.stringify(formValues)
        });
        const emailSent = await sendWeb3FormsDemoNotification(data.booking, formValues);
        els.modalBody.innerHTML = `
          <div class="flex flex-col gap-md">
            <div class="bg-blush border-t-2 border-crimson p-lg rounded-DEFAULT">
              <span class="font-label text-label-sm uppercase text-crimson">Demo Confirmed · #DEMO-${data.booking.id}</span>
              <h3 class="font-headline text-headline-sm text-on-blush mt-xs">Your seat is reserved, ${esc(data.booking.name)}!</h3>
              <p class="font-body text-body-md text-on-surface-variant mt-xs">Track: <strong>${esc(data.booking.courseInterest)}</strong><br>Slot: <strong>${esc(data.booking.preferredSlot)}</strong></p>
              <p class="font-body text-body-sm text-on-surface-variant mt-sm">
                ${emailSent
                  ? `Your demo request details have been sent to <strong>silicobridgeinstitute@gmail.com</strong>.`
                  : `Your demo booking is saved. (Email notification could not be reached right now.)`}
              </p>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-sm">
              <a href="${esc(data.whatsappUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-sm px-lg py-2.5 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson transition-colors">
                <span class="material-symbols-outlined text-[18px]" aria-hidden="true">chat</span>
                <span>Continue on WhatsApp</span>
              </a>
              <button type="button" id="demo-done-btn" class="px-md py-2 rounded-btn border border-outline text-on-surface font-label text-label-md hover:bg-blush">Done</button>
            </div>
          </div>
        `;
        document.getElementById('demo-done-btn').addEventListener('click', closeModal);
        showToast('Free demo class booked!');
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    });
  }

  function openEnrolModal(preselectId = 'rtl-design') {
    const options = [
      ...state.catalog.courses.map((c) => ({ id: c.id, label: `${c.title} (${c.duration} · ₹${c.feeInr.toLocaleString('en-IN')})`, track: 'flagship', batch: `${c.nextBatch} · ${c.schedule}` })),
      { id: 'university-core', label: 'University Core — All 24 ECE Subjects (Year 1–4 · ₹9,999)', track: 'university-core', batch: 'Rolling Cohort · Weekend Doubt Clinics' }
    ];

    const html = `
      <form id="enrol-form" class="flex flex-col gap-md">
        <p class="font-body text-body-md text-on-surface-variant">Complete your seat registration. Every enrollment includes free Career Add-ons (ATS resume, GitHub, LinkedIn, mock interviews).</p>
        <label class="flex flex-col gap-xs">
          <span class="font-label text-label-sm uppercase text-on-surface-variant">Select Course or Track *</span>
          <select id="enrol-course-select" name="courseId" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
            ${options.map((o) => `<option value="${esc(o.id)}" data-track="${esc(o.track)}" data-batch="${esc(o.batch)}" ${o.id === preselectId ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
          </select>
        </label>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-md">
          <label class="flex flex-col gap-xs">
            <span class="font-label text-label-sm uppercase text-on-surface-variant">Student Name *</span>
            <input name="studentName" type="text" required value="${esc(state.user?.name || '')}" placeholder="Full name" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
          </label>
          <label class="flex flex-col gap-xs">
            <span class="font-label text-label-sm uppercase text-on-surface-variant">Phone / WhatsApp *</span>
            <input name="phone" type="tel" required value="${esc(state.user?.phone || '')}" placeholder="+91 98765 43210" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
          </label>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-md">
          <label class="flex flex-col gap-xs">
            <span class="font-label text-label-sm uppercase text-on-surface-variant">Email Address *</span>
            <input name="email" type="email" required value="${esc(state.user?.email || '')}" placeholder="student@example.com" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
          </label>
          <label class="flex flex-col gap-xs">
            <span class="font-label text-label-sm uppercase text-on-surface-variant">Batch Schedule</span>
            <input id="enrol-batch-input" name="batchPreference" type="text" readonly class="rounded-btn border-outline bg-blush/50 text-body-sm text-on-surface-variant">
          </label>
        </div>
        <label class="flex items-center gap-sm cursor-pointer">
          <input name="includeCareerAddons" type="checkbox" checked class="rounded-sm text-crimson focus:ring-crimson border-outline">
          <span class="font-body text-body-sm text-on-surface">Include Free Career Add-ons (ATS resume, GitHub portfolio &amp; mock interviews)</span>
        </label>
        <div id="enrol-error" class="hidden text-body-sm text-error bg-blush px-md py-sm rounded-btn"></div>
        <div class="flex flex-wrap items-center justify-between gap-sm pt-xs">
          <button type="button" id="enrol-open-pay-btn" class="inline-flex items-center gap-xs px-md py-2 rounded-btn border border-crimson bg-blush text-crimson font-label text-label-md hover:bg-surface-container-high transition-colors">
            <span class="material-symbols-outlined text-[16px]" aria-hidden="true">qr_code_scanner</span>
            <span>Pay Fees (QR)</span>
          </button>
          <div class="flex items-center gap-sm">
            <button type="button" id="enrol-cancel-btn" class="px-md py-2 rounded-btn border border-outline text-on-surface font-label text-label-md hover:bg-blush">Cancel</button>
            <button type="submit" class="px-lg py-2.5 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson transition-colors">Complete Enrollment</button>
          </div>
        </div>
      </form>
    `;

    openModal('Enrollment', 'Enroll in a VLSI Course', html);

    const selectEl = document.getElementById('enrol-course-select');
    const batchEl = document.getElementById('enrol-batch-input');
    const syncBatch = () => {
      const opt = selectEl.options[selectEl.selectedIndex];
      batchEl.value = opt ? opt.getAttribute('data-batch') : '';
    };
    syncBatch();
    selectEl.addEventListener('change', syncBatch);
    document.getElementById('enrol-open-pay-btn').addEventListener('click', () => openPaymentModal(selectEl.value));
    document.getElementById('enrol-cancel-btn').addEventListener('click', closeModal);

    const form = document.getElementById('enrol-form');
    const errBox = document.getElementById('enrol-error');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.classList.add('hidden');
      const fd = new FormData(form);
      const selectedOpt = selectEl.options[selectEl.selectedIndex];
      const payload = {
        studentName: fd.get('studentName'),
        email: fd.get('email'),
        phone: fd.get('phone'),
        courseId: fd.get('courseId'),
        trackType: selectedOpt.getAttribute('data-track') || 'flagship',
        batchPreference: fd.get('batchPreference'),
        includeCareerAddons: form.querySelector('input[name="includeCareerAddons"]').checked
      };
      try {
        const data = await api('/api/enrollments', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        const courseObj = state.catalog.courses.find((c) => c.id === payload.courseId);
        const userEmailSent = Boolean(data.emailNotification && data.emailNotification.sent);
        const emailSent = await sendWeb3FormsCourseConfirmation({
          studentName: payload.studentName,
          email: payload.email,
          phone: payload.phone,
          courseId: payload.courseId,
          courseTitle: courseObj ? courseObj.title : selectedOpt.textContent,
          referenceCode: data.enrollment.referenceCode,
          batchPreference: payload.batchPreference,
          eventType: 'enrollment'
        });
        els.modalBody.innerHTML = `
          <div class="flex flex-col gap-md">
            <div class="bg-blush border-t-2 border-crimson p-lg rounded-DEFAULT">
              <span class="font-mono text-mono-sm text-crimson">${esc(data.enrollment.referenceCode)}</span>
              <h3 class="font-headline text-headline-sm text-on-blush mt-xs">Enrollment Confirmed!</h3>
              <p class="font-body text-body-md text-on-surface-variant mt-xs">Welcome, <strong>${esc(data.enrollment.studentName)}</strong>. Your seat in <strong>${esc(selectedOpt.textContent)}</strong> is active.</p>
              <p class="font-body text-body-sm text-on-surface-variant mt-sm">
                ${userEmailSent
                  ? `A confirmation email with the full course details has been sent from <strong>silicobridgeinstitute@gmail.com</strong> to <strong>${esc(payload.email)}</strong>.`
                  : (emailSent
                    ? `Your enrollment is active and notified to the institute.`
                    : `Your enrollment is active. (Email notification could not be reached right now.)`)}
              </p>
            </div>
            <div class="flex flex-wrap justify-between gap-sm">
              <button type="button" id="enrol-portal-btn" class="px-md py-2 rounded-btn border border-crimson text-crimson font-label text-label-md hover:bg-blush">${state.user ? 'Open Student Portal' : 'Sign In / Create Portal Account'}</button>
              <div class="flex flex-wrap gap-sm">
                <button type="button" id="enrol-pay-btn" class="inline-flex items-center gap-xs px-md py-2 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson">
                  <span class="material-symbols-outlined text-[16px]" aria-hidden="true">qr_code_scanner</span>
                  <span>Pay Fees (QR Scanner)</span>
                </button>
                <button type="button" id="enrol-done-btn" class="px-md py-2 rounded-btn border border-outline text-on-surface font-label text-label-md hover:bg-blush">Later</button>
              </div>
            </div>
          </div>
        `;
        document.getElementById('enrol-done-btn').addEventListener('click', closeModal);
        document.getElementById('enrol-pay-btn').addEventListener('click', () => openPaymentModal(payload.courseId));
        document.getElementById('enrol-portal-btn').addEventListener('click', () => openAuthOrPortalModal('student'));
        showToast(`Enrolled (${data.enrollment.referenceCode})`);
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    });
  }

  function openVerifyModal() {
    const sampleIds = ['EVI-2026-RTL-1042', 'EVI-2026-DV-2089', 'EVI-2026-DIG-0815', 'EVI-2026-ANA-3104'];
    const html = `
      <div class="flex flex-col gap-md">
        <p class="font-body text-body-md text-on-surface-variant">Verify any Silicobridge Institute project-backed certificate using its public Certificate ID.</p>
        <form id="verify-form" class="flex flex-col sm:flex-row gap-sm">
          <input id="verify-input" type="text" required placeholder="Enter Certificate ID (e.g. EVI-2026-RTL-1042)" class="flex-1 rounded-btn border-outline focus:border-crimson focus:ring-crimson font-mono text-body-md">
          <button type="submit" class="px-lg py-2.5 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson transition-colors">Verify</button>
        </form>
        <div class="flex flex-wrap items-center gap-xs">
          <span class="font-label text-label-sm text-on-surface-variant mr-xs">Sample IDs:</span>
          ${sampleIds.map((id) => `<button type="button" data-cert-id="${id}" class="js-sample-cert px-sm py-xs rounded-sm bg-blush text-crimson font-mono text-mono-sm hover:bg-surface-container-high">${id}</button>`).join('')}
        </div>
        <div id="verify-result"></div>
      </div>
    `;

    openModal('Public Credential Registry', 'Verify Certificate', html);

    const input = document.getElementById('verify-input');
    const resultBox = document.getElementById('verify-result');

    async function lookup(certId) {
      resultBox.innerHTML = `<p class="font-body text-body-sm text-on-surface-variant">Checking registry...</p>`;
      try {
        const data = await api(`/api/certificates/${encodeURIComponent(certId)}`);
        const c = data.certificate;
        resultBox.innerHTML = `
          <div class="border-2 border-crimson rounded-DEFAULT p-lg bg-blush/50 flex flex-col gap-sm">
            <div class="flex flex-wrap items-center justify-between gap-sm">
              <span class="inline-flex items-center gap-xs px-sm py-xs rounded-sm bg-crimson text-on-crimson font-label text-label-sm uppercase">
                <span class="material-symbols-outlined text-[14px]" aria-hidden="true">verified</span>
                <span>Verified Credential</span>
              </span>
              <span class="font-mono text-mono-sm text-crimson">${esc(c.certificate_id)}</span>
            </div>
            <h3 class="font-headline text-headline-sm text-on-surface mt-xs">${esc(c.student_name)}</h3>
            <p class="font-body text-body-md text-on-surface-variant">Completed <strong>${esc(c.course_title)}</strong> with capstone project <strong>${esc(c.project_title)}</strong>.</p>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-sm pt-sm border-t border-outline-subtle text-body-sm">
              <div><span class="block font-label text-label-sm text-on-surface-variant uppercase">Grade</span><strong>${esc(c.grade)}</strong></div>
              <div><span class="block font-label text-label-sm text-on-surface-variant uppercase">Issued Date</span><strong>${esc(c.issued_date)}</strong></div>
              <div><span class="block font-label text-label-sm text-on-surface-variant uppercase">Instructor</span><strong>${esc(c.instructor)}</strong></div>
            </div>
          </div>
        `;
      } catch (err) {
        resultBox.innerHTML = `<div class="p-md rounded-btn bg-blush text-error font-body text-body-sm">${esc(err.message)}</div>`;
      }
    }

    document.getElementById('verify-form').addEventListener('submit', (e) => {
      e.preventDefault();
      if (input.value.trim()) lookup(input.value.trim());
    });

    els.modalBody.querySelectorAll('.js-sample-cert').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-cert-id');
        input.value = id;
        lookup(id);
      });
    });
  }

  function openTermsModal() {
    const html = `
      <div class="flex flex-col gap-md font-body text-body-md text-on-surface-variant">
        <div>
          <h3 class="font-headline text-title-md text-on-surface mb-xs">1. Admissions &amp; Demo Classes</h3>
          <p>Every flagship VLSI course and University Core track offers one free live demo session prior to tuition payment. Demo bookings are confirmed via email and WhatsApp (+91 7596 950 964).</p>
        </div>
        <div>
          <h3 class="font-headline text-title-md text-on-surface mb-xs">2. Project-First Certification Policy</h3>
          <p>Certificates with a public verification ID are issued only after completing the course's capstone project (such as the SPI Controller or I2C Verification IP) and passing faculty code/layout review.</p>
        </div>
        <div>
          <h3 class="font-headline text-title-md text-on-surface mb-xs">3. Privacy &amp; Student Data</h3>
          <p>We collect your name, email, phone number, and coursework progress strictly to manage batch enrollments, mentor feedback, and certificate verification. We never sell student contact details to third parties.</p>
        </div>
        <div class="pt-md border-t border-outline-subtle flex justify-between items-center text-body-sm">
          <span>Contact: admissions@electronicsvlsi.edu</span>
          <button type="button" id="terms-ok-btn" class="px-md py-2 rounded-btn bg-crimson text-on-crimson font-label text-label-md">Close</button>
        </div>
      </div>
    `;
    openModal('Policies', 'Terms of Service & Privacy Policy', html);
    document.getElementById('terms-ok-btn').addEventListener('click', closeModal);
  }

  // --- Auth & Student Portal ---

  async function openAuthOrPortalModal(initialTab = 'student', postLoginAction = null) {
    if (state.user) {
      if (typeof postLoginAction === 'function') {
        return postLoginAction();
      }
      return openPortalModal();
    }

    const html = `
      <div class="flex flex-col gap-md">
        <button type="button" id="google-signin-modal-btn" class="w-full inline-flex items-center justify-center gap-sm px-lg py-2.5 rounded-btn bg-surface border border-outline text-on-surface font-label text-label-md hover:bg-blush transition-colors">
          <svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.5 3.9-5.5 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.2.8 3.9 1.5l2.7-2.6C16.9 3.3 14.7 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z"/>
          </svg>
          <span>Continue with Google</span>
        </button>

        <div class="flex items-center gap-sm text-on-surface-variant text-label-sm uppercase">
          <span class="h-px flex-1 bg-outline-subtle"></span>
          <span>or continue with email</span>
          <span class="h-px flex-1 bg-outline-subtle"></span>
        </div>

        <div class="flex flex-wrap gap-sm border-b border-outline-subtle pb-sm">
          <button type="button" id="tab-student-signin" class="px-md py-1.5 rounded-btn font-label text-label-md">Student Login</button>
          <button type="button" id="tab-register" class="px-md py-1.5 rounded-btn font-label text-label-md">Create Account</button>
        </div>

        <form id="signin-form" class="flex flex-col gap-md">
          <div class="bg-blush p-sm rounded-DEFAULT flex flex-wrap items-center justify-between gap-sm">
            <span class="font-body text-body-sm text-on-surface-variant">Student Portal quick demo access:</span>
            <button type="button" id="fill-demo-student" class="px-sm py-xs rounded-sm bg-surface border border-crimson text-crimson font-label text-label-sm hover:bg-surface-container-high">Demo Student</button>
          </div>
          <label class="flex flex-col gap-xs">
            <span class="font-label text-label-sm uppercase text-on-surface-variant">Email *</span>
            <input name="email" type="email" required placeholder="student@electronicsvlsi.edu" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
          </label>
          <label class="flex flex-col gap-xs">
            <span class="font-label text-label-sm uppercase text-on-surface-variant">Password *</span>
            <input name="password" type="password" required placeholder="••••••••" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
          </label>
          <div id="signin-error" class="hidden text-body-sm text-error bg-blush px-md py-sm rounded-btn"></div>
          <button type="submit" id="signin-submit-btn" class="px-lg py-2.5 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson transition-colors">Sign In as Student</button>
        </form>

        <form id="register-form" class="hidden flex-col gap-md">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-md">
            <label class="flex flex-col gap-xs">
              <span class="font-label text-label-sm uppercase text-on-surface-variant">Full Name *</span>
              <input name="name" type="text" required placeholder="Your name" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
            </label>
            <label class="flex flex-col gap-xs">
              <span class="font-label text-label-sm uppercase text-on-surface-variant">Phone</span>
              <input name="phone" type="tel" placeholder="+91 98765 43210" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
            </label>
          </div>
          <label class="flex flex-col gap-xs">
            <span class="font-label text-label-sm uppercase text-on-surface-variant">Email *</span>
            <input name="email" type="email" required placeholder="you@example.com" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
          </label>
          <label class="flex flex-col gap-xs">
            <span class="font-label text-label-sm uppercase text-on-surface-variant">Password (6+ characters) *</span>
            <input name="password" type="password" minlength="6" required placeholder="Create a password" class="rounded-btn border-outline focus:border-crimson focus:ring-crimson text-body-md">
          </label>
          <div id="register-error" class="hidden text-body-sm text-error bg-blush px-md py-sm rounded-btn"></div>
          <button type="submit" class="px-lg py-2.5 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson transition-colors">Create Student Account</button>
        </form>
      </div>
    `;

    openModal('Student Portal', 'Sign In to Silicobridge Institute', html);

    document.getElementById('google-signin-modal-btn').addEventListener('click', () => signInWithGoogle(postLoginAction));

    const tabStudent = document.getElementById('tab-student-signin');
    const tabReg = document.getElementById('tab-register');
    const signInForm = document.getElementById('signin-form');
    const regForm = document.getElementById('register-form');
    const demoStudentBtn = document.getElementById('fill-demo-student');

    function setTab(mode) {
      const activeCls = 'px-md py-1.5 rounded-btn bg-crimson text-on-crimson font-label text-label-md';
      const inactiveCls = 'px-md py-1.5 rounded-btn bg-blush text-on-blush font-label text-label-md';
      tabStudent.className = mode === 'register' ? inactiveCls : activeCls;
      tabReg.className = mode === 'register' ? activeCls : inactiveCls;

      if (mode === 'register') {
        regForm.classList.remove('hidden');
        regForm.classList.add('flex');
        signInForm.classList.add('hidden');
        return;
      }

      signInForm.classList.remove('hidden');
      regForm.classList.add('hidden');
      regForm.classList.remove('flex');
    }

    setTab(initialTab === 'register' ? 'register' : 'student');
    tabStudent.addEventListener('click', () => setTab('student'));
    tabReg.addEventListener('click', () => setTab('register'));

    demoStudentBtn.addEventListener('click', () => {
      signInForm.email.value = 'student@electronicsvlsi.edu';
      signInForm.password.value = 'vlsi2026';
    });

    signInForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('signin-error');
      errBox.classList.add('hidden');
      try {
        const data = await api('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            email: signInForm.email.value,
            password: signInForm.password.value
          })
        });
        state.user = data.user;
        updateAuthButton();
        showToast(`Signed in as ${data.user.name}`);
        if (typeof postLoginAction === 'function') {
          postLoginAction();
        } else {
          openPortalModal();
        }
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    });

    regForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('register-error');
      errBox.classList.add('hidden');
      try {
        const fd = new FormData(regForm);
        const data = await api('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify(Object.fromEntries(fd.entries()))
        });
        state.user = data.user;
        updateAuthButton();
        showToast('Account created!');
        openPortalModal();
      } catch (err) {
        errBox.textContent = err.message;
        errBox.classList.remove('hidden');
      }
    });
  }

  async function openPortalModal() {
    openModal('Portal', 'Loading your dashboard...', '<p class="font-body text-body-md text-on-surface-variant">Fetching courses, progress, payments, and certificates...</p>', true);
    try {
      const data = await api('/api/student/dashboard');
      state.user = data.user;
      updateAuthButton();

      const enrollHtml = data.enrollments.length
        ? data.enrollments.map((enr) => {
            const total = enr.syllabus.length || 1;
            const doneCount = enr.completedModules.length;
            const pct = enr.syllabus.length ? Math.round((doneCount / total) * 100) : 0;
            const modulesList = enr.syllabus.length
              ? enr.syllabus.map((m, idx) => {
                  const checked = enr.completedModules.includes(idx);
                  return `
                    <label class="flex items-start gap-sm py-1.5 cursor-pointer">
                      <input type="checkbox" data-enrollment-id="${enr.id}" data-module-idx="${idx}" ${checked ? 'checked' : ''} class="js-progress-toggle mt-0.5 rounded-sm text-crimson focus:ring-crimson border-outline">
                      <span class="font-body text-body-sm ${checked ? 'line-through text-on-surface-variant' : 'text-on-surface'}">${esc(m.module)} <span class="text-on-surface-variant">(${esc(m.weeks)})</span></span>
                    </label>
                  `;
                }).join('')
              : '<p class="font-body text-body-sm text-on-surface-variant">All 24 ECE semester modules unlocked.</p>';

            return `
              <div class="border border-outline-subtle rounded-DEFAULT p-md bg-surface flex flex-col gap-sm">
                <div class="flex flex-wrap items-center justify-between gap-sm">
                  <div>
                    <span class="font-mono text-mono-sm text-crimson">${esc(enr.referenceCode)} · ${esc(enr.courseCode)}</span>
                    <h4 class="font-headline text-headline-sm text-on-surface">${esc(enr.courseTitle)}</h4>
                  </div>
                  <span class="px-sm py-xs rounded-sm bg-blush text-crimson font-label text-label-sm">${pct}% Complete</span>
                </div>
                <div class="w-full h-2 rounded-full bg-blush overflow-hidden">
                  <div class="h-full bg-crimson transition-all" style="width:${pct}%"></div>
                </div>
                <div class="text-body-sm text-on-surface-variant">
                  <strong>Tools:</strong> ${esc(enr.tools)} · <strong>Capstone:</strong> ${esc(enr.capstoneTitle)}
                </div>
                <div class="border-t border-outline-subtle pt-sm">${modulesList}</div>
              </div>
            `;
          }).join('')
        : `<div class="bg-blush p-md rounded-DEFAULT flex items-center justify-between gap-md">
             <span class="font-body text-body-md text-on-surface-variant">You have no active course enrollments yet.</span>
             <button type="button" id="portal-enrol-cta" class="px-md py-2 rounded-btn bg-crimson text-on-crimson font-label text-label-md shrink-0">Enroll Now</button>
           </div>`;

      const paymentsHtml = (data.payments && data.payments.length)
        ? data.payments.map((p) => `
            <div class="bg-surface border border-outline-subtle rounded-DEFAULT p-md flex flex-wrap items-center justify-between gap-sm">
              <div>
                <span class="font-mono text-mono-sm text-crimson">${esc(p.reference_code)} · UTR ${esc(p.utr_number)}</span>
                <h4 class="font-headline text-title-md text-on-surface">${esc(p.course_title)} — ₹${Number(p.amount_inr).toLocaleString('en-IN')}</h4>
              </div>
              <span class="px-sm py-xs rounded-sm ${p.status === 'verified' ? 'bg-crimson text-on-crimson' : 'bg-blush text-crimson'} font-label text-label-sm uppercase">${esc(p.status)}</span>
            </div>
          `).join('')
        : `<div class="bg-blush/60 p-md rounded-DEFAULT flex flex-wrap items-center justify-between gap-sm">
             <span class="font-body text-body-sm text-on-surface-variant">No fee payments submitted yet.</span>
             <button type="button" id="portal-pay-cta" class="px-md py-1.5 rounded-btn border border-crimson text-crimson font-label text-label-sm hover:bg-blush">Open QR Payment Scanner</button>
           </div>`;

      const certHtml = data.certificates.length
        ? data.certificates.map((c) => `
            <div class="bg-blush p-md rounded-DEFAULT border-t-2 border-crimson flex flex-wrap items-center justify-between gap-sm">
              <div>
                <span class="font-mono text-mono-sm text-crimson">${esc(c.certificate_id)}</span>
                <h4 class="font-headline text-title-md text-on-blush">${esc(c.course_title)} — ${esc(c.project_title)}</h4>
                <span class="font-body text-body-sm text-on-surface-variant">Issued ${esc(c.issued_date)} · ${esc(c.grade)}</span>
              </div>
              <span class="px-sm py-xs rounded-sm bg-crimson text-on-crimson font-label text-label-sm uppercase">Verified</span>
            </div>
          `).join('')
        : '<p class="font-body text-body-sm text-on-surface-variant">Complete a capstone project to earn a verified certificate with a public ID.</p>';

      let overviewHtml = '';
      if (data.facultyOverview) {
        const payList = (data.facultyOverview.recentPayments || []).map((p) => `
          <li class="flex flex-wrap items-center justify-between gap-xs border-b border-outline-subtle pb-1.5">
            <span><strong>${esc(p.student_name)}</strong> · ₹${Number(p.amount_inr).toLocaleString('en-IN')} · UTR <span class="font-mono">${esc(p.utr_number)}</span> (${esc(p.status)})</span>
          </li>
        `).join('') || '<li class="text-on-surface-variant">No payment submissions yet.</li>';

        overviewHtml = `
          <div class="border-t border-outline-subtle pt-md flex flex-col gap-md">
            <div class="flex flex-wrap items-center justify-between gap-sm">
              <h3 class="font-headline text-title-md text-crimson">Faculty &amp; Admissions Overview</h3>
            </div>

            <div class="bg-blush/60 p-md rounded-DEFAULT">
              <h4 class="font-label text-label-md text-on-surface mb-xs">UPI Fee Payments (${(data.facultyOverview.recentPayments || []).length})</h4>
              <ul class="space-y-xs text-body-sm text-on-surface-variant max-h-44 overflow-y-auto">${payList}</ul>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-md">
              <div class="bg-blush/60 p-md rounded-DEFAULT">
                <h4 class="font-label text-label-md text-on-surface mb-xs">Recent Enrollments (${data.facultyOverview.recentEnrollments.length})</h4>
                <ul class="space-y-xs text-body-sm text-on-surface-variant max-h-44 overflow-y-auto">
                  ${data.facultyOverview.recentEnrollments.map((r) => `<li><strong>${esc(r.student_name)}</strong> — ${esc(r.course_id)} (${esc(r.email)})</li>`).join('')}
                </ul>
              </div>
              <div class="bg-blush/60 p-md rounded-DEFAULT">
                <h4 class="font-label text-label-md text-on-surface mb-xs">Demo Class Bookings (${data.facultyOverview.recentBookings.length})</h4>
                <ul class="space-y-xs text-body-sm text-on-surface-variant max-h-44 overflow-y-auto">
                  ${data.facultyOverview.recentBookings.map((b) => `<li><strong>${esc(b.name)}</strong> — ${esc(b.course_interest)} (${esc(b.preferred_slot)})</li>`).join('')}
                </ul>
              </div>
            </div>
          </div>
        `;
      }

      const bodyHtml = `
        <div class="flex flex-col gap-lg">
          <div class="flex flex-wrap items-center justify-between gap-sm bg-blush p-md rounded-DEFAULT">
            <div>
              <span class="font-label text-label-sm uppercase text-crimson">${esc(data.user.role)} Account</span>
              <h3 class="font-headline text-headline-sm text-on-blush">${esc(data.user.name)}</h3>
              <span class="font-body text-body-sm text-on-surface-variant">${esc(data.user.email)}</span>
            </div>
            <div class="flex flex-wrap gap-sm">
              <button type="button" id="portal-pay-btn" class="px-md py-2 rounded-btn border border-crimson text-crimson font-label text-label-md hover:bg-surface">Pay Fees (QR)</button>
              <button type="button" id="portal-new-enrol" class="px-md py-2 rounded-btn bg-crimson text-on-crimson font-label text-label-md hover:bg-deep-crimson">Add Course</button>
              <button type="button" id="portal-logout" class="px-md py-2 rounded-btn border border-outline text-on-surface font-label text-label-md hover:bg-surface">Sign Out</button>
            </div>
          </div>

          ${overviewHtml}

          <div class="flex flex-col gap-sm">
            <h3 class="font-headline text-title-md text-on-surface">Active Enrollments &amp; Module Progress</h3>
            ${enrollHtml}
          </div>
          <div class="flex flex-col gap-sm">
            <h3 class="font-headline text-title-md text-on-surface">Fee Payment Receipts</h3>
            ${paymentsHtml}
          </div>
          <div class="flex flex-col gap-sm">
            <h3 class="font-headline text-title-md text-on-surface">Verified Certificates</h3>
            ${certHtml}
          </div>
        </div>
      `;

      els.modalTitle.textContent = `${data.user.name} — Student Portal`;
      els.modalBody.innerHTML = bodyHtml;

      document.getElementById('portal-pay-btn').addEventListener('click', () => openPaymentModal());
      document.getElementById('portal-new-enrol').addEventListener('click', () => openEnrolModal());
      const emptyEnrolBtn = document.getElementById('portal-enrol-cta');
      if (emptyEnrolBtn) emptyEnrolBtn.addEventListener('click', () => openEnrolModal());
      const emptyPayBtn = document.getElementById('portal-pay-cta');
      if (emptyPayBtn) emptyPayBtn.addEventListener('click', () => openPaymentModal());

      document.getElementById('portal-logout').addEventListener('click', async () => {
        await api('/api/auth/logout', { method: 'POST' });
        state.user = null;
        updateAuthButton();
        closeModal();
        showToast('Signed out.');
      });

      els.modalBody.querySelectorAll('.js-progress-toggle').forEach((cb) => {
        cb.addEventListener('change', async () => {
          const enrollmentId = Number(cb.getAttribute('data-enrollment-id'));
          const moduleIndex = Number(cb.getAttribute('data-module-idx'));
          try {
            await api('/api/student/progress', {
              method: 'POST',
              body: JSON.stringify({ enrollmentId, moduleIndex })
            });
            openPortalModal();
          } catch (err) {
            showToast(err.message, true);
          }
        });
      });
    } catch (err) {
      state.user = null;
      updateAuthButton();
      openAuthOrPortalModal('student');
    }
  }

  // --- Event Wiring & Init ---

  function wireStaticListeners() {
    if (els.menuToggle && els.mobileMenu) {
      els.menuToggle.addEventListener('click', () => {
        const isHidden = els.mobileMenu.classList.contains('hidden');
        els.mobileMenu.classList.toggle('hidden');
        els.menuToggle.setAttribute('aria-expanded', isHidden ? 'true' : 'false');
      });
      els.mobileMenu.querySelectorAll('a, button').forEach((item) => {
        item.addEventListener('click', closeMobileMenu);
      });
    }

    if (els.heroImg && els.heroFallback) {
      els.heroImg.addEventListener('error', () => {
        els.heroImg.classList.add('hidden');
        els.heroFallback.classList.remove('hidden');
      });
    }

    els.modalClose.addEventListener('click', closeModal);
    els.modalRoot.addEventListener('click', (e) => {
      if (e.target === els.modalRoot) closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !els.modalRoot.classList.contains('hidden')) {
        closeModal();
      }
    });

    document.querySelectorAll('[data-action="open-university-core"]').forEach((el) => {
      el.addEventListener('click', () => openUniversityCoreModal(1));
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openUniversityCoreModal(1); }
      });
    });

    document.querySelectorAll('[data-action="open-career-addons"]').forEach((el) => {
      el.addEventListener('click', openCareerAddonsModal);
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCareerAddonsModal(); }
      });
    });

    document.querySelectorAll('[data-action="open-faculty"]').forEach((el) => {
      el.addEventListener('click', openFacultyModal);
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openFacultyModal(); }
      });
    });

    document.querySelectorAll('[data-action="open-demo"]').forEach((el) => {
      el.addEventListener('click', () => openDemoModal(el.getAttribute('data-course') || ''));
    });

    document.querySelectorAll('[data-action="open-enrol"]').forEach((el) => {
      el.addEventListener('click', () => openEnrolModal());
    });

    document.querySelectorAll('[data-action="open-auth"]').forEach((el) => {
      el.addEventListener('click', () => openAuthOrPortalModal('student'));
    });

    document.querySelectorAll('[data-action="open-student-login"]').forEach((el) => {
      el.addEventListener('click', () => openAuthOrPortalModal('student'));
    });

    document.querySelectorAll('[data-action="open-student-register"]').forEach((el) => {
      el.addEventListener('click', () => openAuthOrPortalModal('register'));
    });

    document.querySelectorAll('[data-action="google-signin"]').forEach((el) => {
      el.addEventListener('click', () => signInWithGoogle());
    });

    document.querySelectorAll('[data-action="open-upload-video"]').forEach((el) => {
      el.addEventListener('click', openUploadVideoModal);
    });

    document.querySelectorAll('[data-action="open-upload-announcement"]').forEach((el) => {
      el.addEventListener('click', openUploadAnnouncementModal);
    });

    document.querySelectorAll('[data-action="open-payment"]').forEach((el) => {
      el.addEventListener('click', () => openPaymentModal(el.getAttribute('data-course-id') || 'rtl-design'));
    });

    document.querySelectorAll('.js-video-filter').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.videoFilter = btn.getAttribute('data-video-filter') || 'All';
        document.querySelectorAll('.js-video-filter').forEach((other) => {
          const active = other === btn;
          other.className = active
            ? 'js-video-filter px-md py-1.5 rounded-btn bg-crimson text-on-crimson font-label text-label-sm'
            : 'js-video-filter px-md py-1.5 rounded-btn bg-blush text-on-blush hover:bg-surface-container-high font-label text-label-sm';
        });
        renderDemoVideos();
      });
    });

    document.querySelectorAll('[data-action="open-verify"]').forEach((el) => {
      el.addEventListener('click', openVerifyModal);
    });

    document.querySelectorAll('[data-action="open-terms"]').forEach((el) => {
      el.addEventListener('click', openTermsModal);
    });

    document.querySelectorAll('.js-view-syllabus').forEach((btn) => {
      btn.addEventListener('click', () => openCourseSyllabus(btn.getAttribute('data-course-id')));
    });

    document.querySelectorAll('.js-view-project').forEach((card) => {
      card.addEventListener('click', () => openProjectModal(card.getAttribute('data-project-id')));
    });
  }

  async function init() {
    wireStaticListeners();
    try {
      const [catalog, auth, cfg] = await Promise.all([
        api('/api/catalog'),
        api('/api/auth/me'),
        api('/api/config').catch(() => ({ firebase: null }))
      ]);
      state.catalog = catalog;
      state.user = auth.user;
      if (cfg && cfg.firebase) {
        state.firebaseConfig = cfg.firebase;
        ensureFirebase();
      }
      updateAuthButton();
    } catch (err) {
      console.error('Initialization failed:', err);
    }
  }

  init();
})();
