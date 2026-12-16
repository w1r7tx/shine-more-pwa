(() => {
  'use strict';
  const gate = document.getElementById('licenseGate');
  const app = document.querySelector('.app-shell');
  const nav = document.querySelector('.bottom-nav');
  const status = document.getElementById('licenseStatus');
  const licenseInput = document.getElementById('licenseInput');
  const adminPanel = document.getElementById('adminPanel');
  const adminInput = document.getElementById('adminInput');
  const adminStatus = document.getElementById('adminStatus');
  const adminList = document.getElementById('adminLicenseList');
  const adminCreate = document.getElementById('adminCreate');
  const adminKeyOutput = document.getElementById('adminKeyOutput');
  const licenseLogin = document.getElementById('licenseLogin');
  const licenseTab = document.getElementById('licenseTab');
  const adminTab = document.getElementById('adminTab');
  const adminWorkspace = document.getElementById('adminWorkspace');
  const backToApp = document.getElementById('backToAppBtn');
  const deviceStorageKey = 'shine-more-device-id';
  const licenseStorageKey = 'shine-more-license-key';
  let adminKey = '';

  function deviceId() {
    let value = localStorage.getItem(deviceStorageKey);
    if (!value) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      value = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(deviceStorageKey, value);
    }
    return value;
  }

  async function request(url, options = {}) {
    const response = await fetch(url, {
      cache: 'no-store',
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'İstek başarısız oldu.');
    return data;
  }

  function showApp() {
    gate.hidden = true;
    app.hidden = false;
    nav.hidden = false;
    if (!document.getElementById('appScript')) {
      const script = document.createElement('script');
      script.id = 'appScript';
      script.src = './app.js';
      script.onerror = () => {
        app.hidden = true;
        nav.hidden = true;
        gate.hidden = false;
        status.textContent = 'Uygulama yüklenemedi. Sunucu bağlantısını kontrol edip yeniden dene.';
      };
      document.body.append(script);
    }
  }

  function showGate() {
    app.hidden = true;
    nav.hidden = true;
    gate.hidden = false;
  }

  async function checkSavedLicense() {
    const key = localStorage.getItem(licenseStorageKey);
    if (!key) return false;
    try {
      await request('./api/activate', {
        method: 'POST',
        body: JSON.stringify({ key, deviceId: deviceId() })
      });
      return true;
    } catch (error) {
      status.textContent = error.message;
      if (error.message.includes('iptal')) localStorage.removeItem(licenseStorageKey);
      return false;
    }
  }

  document.getElementById('activateBtn').addEventListener('click', async () => {
    const key = licenseInput.value.trim();
    if (!key) {
      status.textContent = 'Devam etmek için lisans keyini gir.';
      return;
    }
    status.textContent = 'Key kontrol ediliyor…';
    try {
      await request('./api/activate', {
        method: 'POST',
        body: JSON.stringify({ key, deviceId: deviceId() })
      });
      localStorage.setItem(licenseStorageKey, key.toUpperCase());
      showApp();
    } catch (error) {
      status.textContent = error.message;
    }
  });

  function showLoginTab(isAdmin) {
    licenseLogin.hidden = isAdmin;
    adminPanel.hidden = !isAdmin;
    licenseTab.classList.toggle('active', !isAdmin);
    adminTab.classList.toggle('active', isAdmin);
    licenseTab.setAttribute('aria-selected', String(!isAdmin));
    adminTab.setAttribute('aria-selected', String(isAdmin));
  }

  licenseTab.addEventListener('click', () => showLoginTab(false));
  adminTab.addEventListener('click', () => showLoginTab(true));
  document.getElementById('adminEye').addEventListener('click', () => {
    adminInput.type = adminInput.type === 'password' ? 'text' : 'password';
  });

  document.getElementById('adminLogin').addEventListener('click', async () => {
    adminKey = adminInput.value.trim();
    adminStatus.textContent = 'Yönetici doğrulanıyor…';
    try {
      await loadAdminLicenses();
      adminStatus.textContent = 'Yönetici erişimi açık.';
      adminWorkspace.hidden = false;
      adminCreate.disabled = false;
    } catch (error) {
      adminKey = '';
      adminStatus.textContent = error.message;
      adminCreate.disabled = true;
    }
  });

  async function loadAdminLicenses() {
    const data = await request('./api/admin/licenses', { headers: { 'X-Admin-Key': adminKey } });
    adminList.replaceChildren();
    document.getElementById('adminLicenseCount').textContent = data.licenses.length;
    document.getElementById('adminActiveCount').textContent = data.licenses.filter(item => item.active).length;
    data.licenses.forEach(license => {
      const item = document.createElement('li');
      const info = document.createElement('span');
      info.textContent = `••••-${license.key_hint} · ${license.active ? (license.activated ? 'Etkin' : 'Kullanılmadı') : 'İptal'}${license.last_used_at ? ' · Son kullanım ' + new Date(license.last_used_at).toLocaleDateString('tr-TR') : ''}`;
      item.append(info);
      if (license.active) {
        const revoke = document.createElement('button');
        revoke.type = 'button';
        revoke.className = 'btn btn-minor';
        revoke.textContent = 'İptal et';
        revoke.addEventListener('click', async () => {
          try {
            await request('./api/admin/licenses', {
              method: 'POST',
              headers: { 'X-Admin-Key': adminKey },
              body: JSON.stringify({ action: 'revoke', id: license.id })
            });
            await loadAdminLicenses();
            adminStatus.textContent = 'Key iptal edildi.';
          } catch (error) {
            adminStatus.textContent = error.message;
          }
        });
        item.append(revoke);
      }
      adminList.append(item);
    });
  }

  adminCreate.addEventListener('click', async () => {
    adminKeyOutput.hidden = true;
    try {
      const data = await request('./api/admin/licenses', {
        method: 'POST',
        headers: { 'X-Admin-Key': adminKey },
        body: JSON.stringify({ action: 'create' })
      });
      adminKeyOutput.textContent = data.key;
      adminKeyOutput.hidden = false;
      adminStatus.textContent = 'Süresiz, tek cihazlık key oluşturuldu. Keyi kullanıcıya şimdi kopyala.';
      await loadAdminLicenses();
    } catch (error) {
      adminStatus.textContent = error.message;
    }
  });

  document.getElementById('adminAccessBtn').addEventListener('click', () => {
    showGate();
    showLoginTab(true);
    backToApp.hidden = false;
  });
  document.getElementById('backToAppBtn').addEventListener('click', async () => {
    if (await checkSavedLicense()) {
      showApp();
      backToApp.hidden = true;
    }
  });

  if (location.hostname.endsWith('.github.io') || location.hostname === 'github.io') {
    showApp();
  } else {
    checkSavedLicense().then(valid => {
    if (valid) showApp();
    else showGate();
    }).catch(error => {
      status.textContent = 'Sunucuya bağlanılamadı: ' + error.message;
      showGate();
    });
  }
})();
