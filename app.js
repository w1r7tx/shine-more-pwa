(() => {
  'use strict';
  const KEY = 'shine-more-pwa-v1';
  const DEFAULT_MESSAGES = [
    'Merhaba, DM kutunuza bakar mısınız? Bir teklif ilettik 🙌',
    'Selamlar, size mesajla bir iş birliği teklifi gönderdik.',
    'İçerikleriniz çok güzel 👏 Teklifimiz DM’de, müsait olunca bakar mısınız?',
    'Merhaba! Shine More Medya’dan yazdık, mesaj isteklerinizi kontrol eder misiniz?',
    'Sizinle çalışmak isteriz, detaylar DM’de ✨',
    'Selam, küçük bir teklifimiz var. Mesajlarınıza göz atabilir misiniz.'
  ];
  const $ = (id) => document.getElementById(id);
  const DEFAULT_ROTATION_SECONDS = 10;
  let rotationSeconds = DEFAULT_ROTATION_SECONDS;
  const el = {
    profiles: $('profilesInput'), messages: $('messagesInput'), total: $('totalCount'), position: $('positionCount'),
    sent: $('sentCount'), messageCount: $('messageCount'), progress: $('progressFill'), status: $('status'),
    statusText: $('statusText'), validity: $('validityText'), current: $('currentProfile'), state: $('statePill'), progressPercent: $('progressPercent'),
    messagePreview: $('messagePreview'), messageNumber: $('messageNumber'), completedPanel: $('completedPanel'),
    completedList: $('completedList'), completedHeadingCount: $('completedHeadingCount'), logList: $('logList'),
    copy: $('copyBtn'), another: $('anotherBtn'), open: $('openBtn'), next: $('nextBtn'), pause: $('pauseBtn'), reset: $('resetBtn')
    , rotationCard: $('rotationCard'), rotationText: $('rotationText'), rotationCountdown: $('rotationCountdown'),
    rotationSeconds: $('rotationSecondsInput'),
    quickController: $('quickController'), quickProfile: $('quickProfile'), quickCountdown: $('quickCountdown'),
    quickOpen: $('quickOpen'), quickCollapse: $('quickCollapse')
  };
  let state = load();
  let logs = ['Sistem hazır. Profil listesini ekleyerek başlayabilirsin.'];
  let rotationTimer = null;
  let rotationDeadline = 0;
  let profileWindow = null;
  let wakeLock = null;

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (saved && typeof saved === 'object') return {
        profilesText: typeof saved.profilesText === 'string' ? saved.profilesText : '',
        messagesText: typeof saved.messagesText === 'string' ? saved.messagesText : DEFAULT_MESSAGES.join('\n'),
        queue: Array.isArray(saved.queue) ? saved.queue.filter(x => typeof x === 'string') : [],
        index: Number.isInteger(saved.index) && saved.index >= 0 ? saved.index : 0,
        completed: Array.isArray(saved.completed) ? saved.completed.filter(x => typeof x === 'string') : [],
        running: !!saved.running, paused: !!saved.paused, messageShift: Number.isInteger(saved.messageShift) && saved.messageShift >= 0 ? saved.messageShift : 0,
        autoRotation: saved.autoRotation !== false,
        deadlineAt: Number.isFinite(saved.deadlineAt) ? saved.deadlineAt : 0,
        rotationSeconds: Number.isInteger(saved.rotationSeconds) && saved.rotationSeconds >= 5 && saved.rotationSeconds <= 300 ? saved.rotationSeconds : DEFAULT_ROTATION_SECONDS
      };
    } catch (_) { /* corrupted local state: start clean */ }
    return { profilesText: '', messagesText: DEFAULT_MESSAGES.join('\n'), queue: [], index: 0, completed: [], running: false, paused: false, messageShift: 0, autoRotation: true, deadlineAt: 0, rotationSeconds: DEFAULT_ROTATION_SECONDS };
  }
  function save() {
    state.profilesText = el.profiles.value;
    state.messagesText = el.messages.value;
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (_) { setStatus('Cihaz hafızasına kaydedilemedi. Tarayıcı depolama alanını kontrol et.', true); }
  }
  function profilesFromText(text) {
    return text.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  }
  function normalizeProfile(value) {
    const raw = value.trim();
    if (!raw) return null;
    if (/^@?[A-Za-z0-9._]{2,24}$/.test(raw)) return 'https://www.tiktok.com/@' + raw.replace(/^@/, '');
    try {
      const url = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
      if (!['http:', 'https:'].includes(url.protocol) || !['tiktok.com', 'www.tiktok.com', 'm.tiktok.com'].includes(url.hostname.toLowerCase()) || url.port || url.username || url.password) return null;
      const match = url.pathname.match(/^\/@([A-Za-z0-9._]{2,24})\/?$/);
      return match ? 'https://www.tiktok.com/@' + match[1] : null;
    } catch (_) { return null; }
  }
  function label(url) { return url.replace('https://www.tiktok.com/', ''); }
  function pool() { return profilesFromText(el.messages.value); }
  function current() { return state.queue[state.index] || ''; }
  function messageForCurrent() {
    const messages = pool();
    if (!messages.length) return '';
    return messages[(state.index + state.messageShift) % messages.length]
      .replace(/@?\{kullanici\}/gi, '')
      .replace(/\s+([,.;!?])/g, '$1')
      .replace(/\s{2,}/g, ' ')
      .replace(/^[,.;!?]\s*/, '')
      .trim();
  }
  function setStatus(message, error = false) {
    el.status.classList.remove('status-hidden');
    el.statusText.textContent = message;
    el.status.classList.toggle('error', error);
  }
  function log(message) {
    const time = new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', hour12: false });
    logs.unshift({ time, message });
    logs = logs.slice(0, 5);
    renderLogs();
  }
  function renderLogs() {
    el.logList.replaceChildren();
    logs.forEach(item => {
      const li = document.createElement('li');
      if (typeof item === 'string') {
        li.textContent = item;
        el.logList.append(li);
        return;
      }
      const time = document.createElement('span'); time.className = 'log-time'; time.textContent = '[' + (item.time || '--:--') + ']';
      li.append(time, document.createTextNode(item.message)); el.logList.append(li);
    });
  }
  function render() {
    const total = state.queue.length || profilesFromText(el.profiles.value).length;
    const messages = pool();
    el.total.textContent = total;
    el.position.textContent = state.queue.length ? Math.min(state.index + 1, state.queue.length) + '/' + state.queue.length : '0/' + total;
    el.sent.textContent = state.completed.length;
    el.messageCount.textContent = messages.length;
    const progress = state.queue.length ? Math.round((state.completed.length / state.queue.length) * 100) : 0;
    el.progress.style.width = progress + '%';
    if (el.progressPercent) el.progressPercent.textContent = '%' + progress;
    const rawProfiles = profilesFromText(el.profiles.value);
    const invalid = rawProfiles.filter(x => !normalizeProfile(x));
    el.validity.textContent = rawProfiles.length ? (invalid.length ? invalid.length + ' geçersiz satır var' : rawProfiles.length + ' profil hazır') : 'Henüz profil eklenmedi';
    const url = current();
    el.current.textContent = url ? label(url) : 'Henüz sıra başlatılmadı';
    el.messagePreview.textContent = messageForCurrent() || 'Mesaj havuzuna en az bir mesaj ekle.';
    el.messageNumber.textContent = messages.length ? ((state.index + state.messageShift) % messages.length + 1) + '/' + messages.length : '0/0';
    el.state.textContent = state.paused ? 'DURAKLATILDI' : state.running ? 'AKTİF' : state.queue.length && state.completed.length === state.queue.length ? 'TAMAMLANDI' : 'BEKLİYOR';
    el.state.classList.toggle('active', state.running && !state.paused);
    el.state.classList.toggle('paused', state.paused);
    el.pause.disabled = !state.running;
    el.pause.textContent = state.paused ? '▶ Devam et' : 'Ⅱ Duraklat';
    el.open.disabled = !url || !state.running || state.paused;
    el.next.disabled = !url || !state.running || state.paused;
    el.copy.disabled = !messageForCurrent();
    el.another.disabled = messages.length < 2;
    el.completedPanel.hidden = state.completed.length === 0;
    el.completedHeadingCount.textContent = state.completed.length + ' kişi';
    el.completedList.replaceChildren();
    state.completed.forEach(profile => { const li = document.createElement('li'); li.textContent = label(profile); el.completedList.append(li); });
    if (el.rotationCard) {
      el.rotationCard.hidden = !state.running;
      el.rotationCard.classList.toggle('rotation-active', state.running && !state.paused);
    }
    if (el.rotationCountdown) el.rotationCountdown.textContent = state.paused ? 'Duraklatıldı' : state.running ? rotationSeconds + ' sn' : '--';
    if (el.rotationText) el.rotationText.textContent = state.paused ? 'Otomatik sıra bekletiliyor' : state.running ? 'Sıradaki profile ' + rotationSeconds + ' saniye sonra geçiliyor' : 'Sıra henüz başlatılmadı';
    if (el.quickController) el.quickController.hidden = !state.running;
    if (el.quickProfile) el.quickProfile.textContent = current() ? label(current()) : 'Henüz sıra yok';
    if (el.quickCountdown) el.quickCountdown.textContent = state.paused ? 'Ⅱ' : state.running ? el.rotationCountdown.textContent.replace(' sn', '') : '—';
    save();
  }
  function prepareQueue() {
    const raw = profilesFromText(el.profiles.value);
    const normalized = raw.map(normalizeProfile);
    const invalid = raw.filter((_, i) => !normalized[i]);
    if (!raw.length) { setStatus('Önce kullanıcı adlarını veya TikTok profil linklerini ekle.', true); return false; }
    if (invalid.length) { setStatus('Geçersiz profil satırları: ' + invalid.join(', '), true); return false; }
    const intervalValue = Number.parseInt(el.rotationSeconds.value, 10);
    if (!Number.isInteger(intervalValue) || intervalValue < 5 || intervalValue > 300) {
      setStatus('Geçiş süresi 5 ile 300 saniye arasında olmalı.', true);
      return false;
    }
    rotationSeconds = intervalValue;
    state.queue = normalized;
    state.deadlineAt = 0;
    state.rotationSeconds = rotationSeconds;
    state.index = 0; state.completed = []; state.running = true; state.paused = false; state.messageShift = 0; state.autoRotation = true;
    setStatus('Sıra hazır: ' + state.queue.length + ' profil. Her ' + rotationSeconds + ' saniyede sıradaki profil açılıyor.');
    log('Profil sırası hazırlandı: ' + state.queue.length + ' kişi.');
    render();
    openCurrent(true); keepScreenActive(); startAutoRotation(); return true;
  }
  function openCurrent(manual = false) {
    if (!current()) return;
    const webUrl = current();
    const usernameMatch = webUrl.match(/tiktok\.com\/@([^/?#]+)/i);
    const username = usernameMatch ? usernameMatch[1] : '';
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

    if (isMobile && !manual) {
      setStatus(label(current()) + ' sıraya geldi. TikTok’tan açmak için TikTok butonuna bas.');
      log(label(current()) + ' sıraya geldi.');
      return;
    }

    if (/Android/i.test(navigator.userAgent) && username) {
      const appUrl = 'snssdk1233://user/profile/' + encodeURIComponent(username);
      window.location.href = appUrl;
      window.setTimeout(() => {
        if (document.visibilityState === 'visible') window.location.href = webUrl;
      }, 900);
    } else if (/iPhone|iPad|iPod/i.test(navigator.userAgent) && username) {
      const appUrl = 'snssdk1233://user/profile/' + encodeURIComponent(username);
      window.location.href = appUrl;
      window.setTimeout(() => {
        if (document.visibilityState === 'visible') window.location.assign(webUrl);
      }, 900);
    } else {
      try {
        if (profileWindow && !profileWindow.closed) profileWindow.location.href = webUrl;
        else profileWindow = window.open(webUrl, 'shineProfileWindow', 'popup=yes');
      } catch (_) {
        profileWindow = window.open(webUrl, 'shineProfileWindow', 'popup=yes');
      }
    }
    setStatus(label(current()) + ' açıldı. ' + rotationSeconds + ' saniye sonra sıradaki profile geçilecek.');
    log(label(current()) + ' profili açıldı.');
  }
  async function keepScreenActive() {
    if (!('wakeLock' in navigator)) return;
    try {
      if (!wakeLock) wakeLock = await navigator.wakeLock.request('screen');
    } catch (_) {
      wakeLock = null;
    }
  }
  async function releaseScreenWake() {
    if (!wakeLock) return;
    try { await wakeLock.release(); } catch (_) {}
    wakeLock = null;
  }
  function stopAutoRotation() {
    if (rotationTimer) window.clearTimeout(rotationTimer);
    rotationTimer = null;
  }
  function startAutoRotation() {
    stopAutoRotation();
    if (!state.running || state.paused || !state.autoRotation) return;
    keepScreenActive();
    const savedDeadline = Number.isFinite(state.deadlineAt) ? state.deadlineAt : 0;
    rotationDeadline = savedDeadline > 0 ? savedDeadline : Date.now() + rotationSeconds * 1000;
    state.deadlineAt = rotationDeadline;
    save();
    updateRotationCountdown();
  }
  function updateRotationCountdown() {
    if (!state.running || state.paused) return;
    stopAutoRotation();
    const remaining = Math.max(0, rotationDeadline - Date.now());
    const seconds = Math.ceil(remaining / 1000);
    if (el.rotationCountdown) el.rotationCountdown.textContent = seconds + ' sn';
    if (el.rotationText) el.rotationText.textContent = 'Sıradaki profile ' + (seconds > 0 ? seconds + ' saniye sonra' : 'şimdi') + ' geçiliyor';
    if (el.rotationCard) el.rotationCard.classList.toggle('rotation-active', state.running && !state.paused);
    if (el.quickCountdown) el.quickCountdown.textContent = state.paused ? 'Ⅱ' : String(seconds);
    if (remaining <= 0) {
      const elapsed = Math.max(0, Date.now() - (state.deadlineAt || rotationDeadline));
      const missedSteps = state.deadlineAt && elapsed > 0
        ? Math.min(state.queue.length - state.index, Math.floor(elapsed / (rotationSeconds * 1000)) + 1)
        : 1;
      if (missedSteps >= state.queue.length - state.index) {
        stopAutoRotation();
        releaseScreenWake();
        state.index = state.queue.length - 1;
        state.running = false;
        state.paused = false;
        state.deadlineAt = 0;
        setStatus('Listedeki tüm profiller tamamlandı. Eline sağlık! 🎉');
        log('Tüm profiller tamamlandı.');
        render();
        openCurrent(false);
      } else {
        state.index += missedSteps;
        rotationDeadline = Date.now() + rotationSeconds * 1000;
        state.deadlineAt = rotationDeadline;
        setStatus(label(state.queue[state.index - missedSteps]) + ' süresi doldu. Sıradaki profil açılıyor.');
        log(state.queue[state.index - missedSteps] + ' otomatik olarak geçildi.');
        render();
        openCurrent(false);
        save();
        rotationTimer = window.setTimeout(updateRotationCountdown, 250);
      }
    } else {
      rotationTimer = window.setTimeout(updateRotationCountdown, Math.min(250, remaining));
    }
  }
  async function copyMessage() {
    const text = messageForCurrent();
    if (!text) return;
    try {
      if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
      else {
        const area = document.createElement('textarea'); area.value = text; area.style.position = 'fixed'; area.style.opacity = '0'; document.body.append(area); area.select();
        const ok = document.execCommand('copy'); area.remove(); if (!ok) throw new Error('Kopyalama engellendi');
      }
      setStatus('Mesaj kopyalandı. TikTok’a geçip yapıştırabilirsin.'); log('Mesaj ' + el.messageNumber.textContent + ' kopyalandı.');
    } catch (_) { setStatus('Mesaj kopyalanamadı. Metne basılı tutup kopyalamayı deneyebilirsin.', true); }
  }
  function nextProfile(automatic = false) {
    if (!state.running || state.paused || !current()) return;
    const done = current();
    if (!automatic && !state.completed.includes(done)) state.completed.push(done);
    if (state.index >= state.queue.length - 1) {
      stopAutoRotation();
      releaseScreenWake();
      state.running = false; state.paused = false;
      setStatus('Listedeki tüm profiller tamamlandı. Eline sağlık! 🎉'); log('Tüm profiller tamamlandı.'); render(); return;
    }
    state.index += 1;
    setStatus(automatic
      ? label(done) + ' süresi doldu. Sıradaki profil açılıyor.'
      : label(done) + ' tamamlandı. Sıradaki profil açılıyor.');
    log(done + (automatic ? ' otomatik olarak geçildi.' : ' tamamlandı.'));
    render(); openCurrent(!automatic); startAutoRotation();
  }
  document.querySelectorAll('[data-jump]').forEach(button => {
    button.addEventListener('click', () => {
      const targetId = button.getAttribute('data-jump');
      const target = document.getElementById(targetId);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      document.querySelectorAll('.nav-item').forEach(item => item.classList.toggle('active', item === button));
    });
  });
  const sidebar = $('appSidebar');
  const sidebarBackdrop = $('sidebarBackdrop');
  function openSidebar() {
    sidebar.classList.add('open');
    sidebar.setAttribute('aria-hidden', 'false');
    sidebarBackdrop.hidden = false;
  }
  function closeSidebar() {
    sidebar.classList.remove('open');
    sidebar.setAttribute('aria-hidden', 'true');
    sidebarBackdrop.hidden = true;
  }
  $('menuOpenBtn').addEventListener('click', openSidebar);
  $('menuCloseBtn').addEventListener('click', closeSidebar);
  sidebarBackdrop.addEventListener('click', closeSidebar);
  function activateView(viewName) {
    document.querySelectorAll('.app-view').forEach(view => {
      view.classList.toggle('active', view.dataset.view === viewName);
    });
    document.querySelectorAll('.sidebar-item').forEach(item => {
      item.classList.toggle('active', item.dataset.viewTarget === viewName);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    closeSidebar();
  }
  document.querySelectorAll('[data-view-target]').forEach(item => {
    item.addEventListener('click', () => activateView(item.dataset.viewTarget));
  });
  document.querySelectorAll('[data-jump]').forEach(button => {
    const target = button.getAttribute('data-jump');
    if (target === 'publishers' || target === 'current' || target === 'messages' || target === 'history') {
      button.addEventListener('click', () => activateView(target));
    } else if (target === 'home') {
      button.addEventListener('click', () => activateView('home'));
    }
  });
  document.querySelectorAll('[data-open-menu]').forEach(button => {
    button.addEventListener('click', openSidebar);
  });
  el.profiles.value = state.profilesText;
  el.messages.value = state.messagesText;
  rotationSeconds = state.rotationSeconds || DEFAULT_ROTATION_SECONDS;
  el.rotationSeconds.value = rotationSeconds;
  el.rotationSeconds.addEventListener('change', () => {
    const value = Number.parseInt(el.rotationSeconds.value, 10);
    if (Number.isInteger(value) && value >= 5 && value <= 300) {
      rotationSeconds = value;
      state.rotationSeconds = value;
      state.deadlineAt = state.running && !state.paused ? Date.now() + value * 1000 : 0;
      save();
      if (state.running && !state.paused) startAutoRotation();
      setStatus('Geçiş süresi ' + value + ' saniye olarak ayarlandı.');
    } else {
      el.rotationSeconds.value = rotationSeconds;
      setStatus('Geçiş süresi 5 ile 300 saniye arasında olmalı.', true);
    }
  });
  el.profiles.addEventListener('input', render);
  el.messages.addEventListener('input', render);
  $('loadQueueBtn').addEventListener('click', prepareQueue);
  $('saveMessagesBtn').addEventListener('click', () => { save(); setStatus('Mesaj havuzun kaydedildi.'); log('Mesaj havuzu kaydedildi.'); });
  el.copy.addEventListener('click', copyMessage);
  el.another.addEventListener('click', () => { state.messageShift += 1; render(); setStatus('Başka bir mesaj hazırlandı.'); log('Mesaj değiştirildi.'); });
  el.open.addEventListener('click', () => openCurrent(true));
  el.quickOpen.addEventListener('click', () => openCurrent(true));
  el.quickCollapse.addEventListener('click', () => {
    el.quickController.classList.toggle('collapsed');
  });
  el.next.addEventListener('click', () => nextProfile(false));
  el.pause.addEventListener('click', () => {
    state.paused = !state.paused;
    if (state.paused) {
      stopAutoRotation();
      releaseScreenWake();
      state.deadlineAt = 0;
    } else {
      startAutoRotation();
    }
    setStatus(state.paused ? 'Sıra duraklatıldı.' : 'Sıraya devam ediliyor. Otomatik sayaç yeniden başladı.');
    log(state.paused ? 'Sıra duraklatıldı.' : 'Sıraya devam edildi.');
    render();
  });
  el.reset.addEventListener('click', () => {
    if (state.queue.length && !window.confirm('Profil sırasını ve tamamlananları sıfırlamak istiyor musun?')) return;
    stopAutoRotation();
    releaseScreenWake();
    state.queue = []; state.index = 0; state.completed = []; state.running = false; state.paused = false; state.messageShift = 0; state.deadlineAt = 0;
    setStatus('Sıfırlandı. Yeni profil listesi bekleniyor.'); log('Profil sırası sıfırlandı.'); render();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.running && !state.paused) {
      keepScreenActive();
      updateRotationCountdown();
    }
  });
  window.addEventListener('pageshow', () => {
    if (state.running && !state.paused) updateRotationCountdown();
  });
  render(); renderLogs();
  if (state.running && !state.paused) startAutoRotation();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
})();
