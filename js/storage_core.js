/**
 * MEV Sovereign Module: storage_core.js
 * Persistence, encryption guards, auth, settings, theme, and page CRUD.
 */

const _mevMemoryFallback = new Map();
function _mevCanUseLocalStorage() {
    try {
        if (typeof window !== 'undefined' && window.__MEV_STORAGE_BLOCKED === true) return false;
        const ls = typeof window !== 'undefined' ? window.localStorage : localStorage;
        if (!ls) return false;
        const probe = '__mev_ls_probe__';
        ls.setItem(probe, '1');
        ls.removeItem(probe);
        return true;
    } catch (_) {
        if (typeof window !== 'undefined') window.__MEV_STORAGE_BLOCKED = true;
        return false;
    }
}
const _mevStorage = {
    getItem(key) {
        if (_mevCanUseLocalStorage()) {
            try { return window.localStorage.getItem(key); } catch (_) { window.__MEV_STORAGE_BLOCKED = true; }
        }
        return _mevMemoryFallback.has(key) ? _mevMemoryFallback.get(key) : null;
    },
    setItem(key, val) {
        const strVal = String(val);
        if (_mevCanUseLocalStorage()) {
            try {
                window.localStorage.setItem(key, strVal);
                return;
            } catch (e) {
                if (e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED')) {
                    _mevMemoryFallback.set(key, strVal);
                    throw e;
                }
                window.__MEV_STORAGE_BLOCKED = true;
            }
        }
        _mevMemoryFallback.set(key, strVal);
    },
    removeItem(key) {
        if (_mevCanUseLocalStorage()) {
            try { window.localStorage.removeItem(key); } catch (_) { window.__MEV_STORAGE_BLOCKED = true; }
        }
        _mevMemoryFallback.delete(key);
    },
    get length() {
        if (_mevCanUseLocalStorage()) {
            try { return window.localStorage.length; } catch (_) { window.__MEV_STORAGE_BLOCKED = true; }
        }
        return _mevMemoryFallback.size;
    },
    key(index) {
        if (_mevCanUseLocalStorage()) {
            try { return window.localStorage.key(index); } catch (_) { window.__MEV_STORAGE_BLOCKED = true; }
        }
        const keys = Array.from(_mevMemoryFallback.keys());
        return index >= 0 && index < keys.length ? keys[index] : null;
    }
};

const PROTECTED_KEYWORDS = ['__proto__', 'constructor', 'prototype'];
const BREACH_TTL_MS = 5 * 60 * 1000;
const PERIMETER_LOG_KEY = 'mev_perimeter_log';
const PERIMETER_LOG_MAX = 20;

function isBreachActive() {
    try {
        const raw = _mevStorage.getItem('mev_breach_detected');
        if (!raw) return false;
        const ts = Number(raw);
        if (!Number.isFinite(ts) || ts <= 0 || Date.now() - ts > BREACH_TTL_MS) {
            _mevStorage.removeItem('mev_breach_detected');
            return false;
        }
        return true;
    } catch (_) {
        return false;
    }
}

function isKeyEncrypted(key) {
    try {
        const raw = _mevStorage.getItem(key);
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        return Boolean(parsed && typeof parsed === 'object' && parsed.__encrypted === true);
    } catch (_) {
        return false;
    }
}

function getLocalStorageBytes() {
    let totalBytes = 0;
    try {
        for (let i = 0; i < _mevStorage.length; i++) {
            const key = _mevStorage.key(i) || '';
            const value = _mevStorage.getItem(key) || '';
            totalBytes += (key.length + value.length) * 2; // UTF-16 code units
        }
    } catch (_) {}
    return totalBytes;
}

function handleProtectedKeyword(source, keyword) {
    const safeSource = String(source || 'unknown');
    const safeKeyword = String(keyword || '').toLowerCase().trim();
    const likelyBot = Boolean(navigator.webdriver) ||
        /bot|crawl|spider|slurp|googlebot|bingbot|duckduckbot|headlesschrome|playwright|puppeteer|selenium|lighthouse|github/i.test(navigator.userAgent || '');

    try {
        const existing = JSON.parse(_mevStorage.getItem(PERIMETER_LOG_KEY) || '[]');
        const log = Array.isArray(existing) ? existing : [];
        log.push({ source: safeSource, keyword: safeKeyword, likelyBot, ts: Date.now() });
        if (log.length > PERIMETER_LOG_MAX) {
            log.splice(0, log.length - PERIMETER_LOG_MAX);
        }
        _mevStorage.setItem(PERIMETER_LOG_KEY, JSON.stringify(log));
    } catch (_) {
        // Ignore storage errors (e.g. private browsing quota)
    }

    if (likelyBot) {
        console.info(`Protected keyword "${safeKeyword}" ignored (${safeSource}). This keyword is reserved; you may continue browsing normally.`);
        const liveRegion = document.getElementById('page-container') || document.getElementById('status-indicator');
        if (liveRegion) {
            let notice = document.getElementById('perimeter-polite-notice');
            if (!notice) {
                notice = document.createElement('div');
                notice.id = 'perimeter-polite-notice';
                notice.setAttribute('role', 'status');
                notice.setAttribute('aria-live', 'polite');
                notice.style.cssText = 'padding: 10px 14px; margin: 10px 0; border-radius: 6px; border: 1px solid #60a5fa; background: rgba(30, 64, 175, 0.12); font-size: 0.95em;';
                liveRegion.prepend(notice);
            }
            notice.textContent = 'That keyword is reserved for browser safety and cannot be used as a page title. You can continue browsing normally.';
        }
        return;
    }

    console.warn('Protected keyword detected. Redirecting to verification page.');
    try {
        _mevStorage.setItem('mev_breach_detected', String(Date.now()));
    } catch (_) {}
    location.href = './css.html#search';
}

function migrateLegacyThemeKey() {
    try {
        const legacy = _mevStorage.getItem('mev_theme');
        if (legacy !== null) {
            if (_mevStorage.getItem(STORAGE_KEYS.lessMode) === null) {
                _mevStorage.setItem(STORAGE_KEYS.lessMode, legacy === 'less' ? 'enabled' : 'disabled');
            }
            _mevStorage.removeItem('mev_theme');
        }
    } catch (_) {}
}

function applyLessModeFromStorage() {
    migrateLegacyThemeKey();
    if (!document.body) return;
    let enabled = false;
    try {
        enabled = _mevStorage.getItem(STORAGE_KEYS.lessMode) === 'enabled';
    } catch (_) {}
    document.body.classList.toggle('less-mode', enabled);
    const btn = document.getElementById('theme-toggle-btn');
    if (btn) {
        btn.textContent = enabled ? 'Standard UI' : 'Toggle "Less" Theme';
    }
}

function toggleLessMode() {
    if (!document.body) return;
    const isLess = document.body.classList.toggle('less-mode');
    try {
        _mevStorage.setItem(STORAGE_KEYS.lessMode, isLess ? 'enabled' : 'disabled');
    } catch (_) {}
    const btn = document.getElementById('theme-toggle-btn');
    if (btn) {
        btn.textContent = isLess ? 'Standard UI' : 'Toggle "Less" Theme';
    }
}

function applyThemeFromStorage() {
    if (!document.body) return;
    let mode = null;
    try {
        mode = _mevStorage.getItem(STORAGE_KEYS.theme);
        if (mode === null) {
            mode = 'dark';
            _mevStorage.setItem(STORAGE_KEYS.theme, mode);
        }
    } catch (_) {
        mode = 'dark';
    }
    document.body.classList.toggle('dark', mode === 'dark');
    applyLessModeFromStorage();
}

function toggleTheme() {
    if (!document.body) return;
    const isDark = document.body.classList.toggle('dark');
    try {
        _mevStorage.setItem(STORAGE_KEYS.theme, isDark ? 'dark' : 'light');
    } catch (_) {}
    const btn = document.getElementById('toggle-theme-btn');
    if (btn) {
        btn.textContent = isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode';
    }
}

(function initSubconscious() {
    isBreachActive();
    applyLessModeFromStorage();

    const indicator = document.getElementById('status-indicator');
    if (indicator) {
        indicator.textContent = navigator.onLine ? '🟢 Online' : '🔴 Offline';
        indicator.style.color = navigator.onLine ? '#4caf50' : '#f44336';
    }
})();

document.addEventListener('click', (e) => {
    const btn = e.target && typeof e.target.closest === 'function'
        ? e.target.closest('#restore-perimeter-btn')
        : null;
    if (btn) {
        try {
            _mevStorage.removeItem('mev_breach_detected');
            _mevStorage.setItem('mev_human_verified', 'true');
        } catch (_) {}
        window.location.href = './index.html#search';
    }
});

async function saveData(key, data) {
    try {
        if (!encryptionKey && isKeyEncrypted(key)) {
            console.warn(`🔒 Refusing to overwrite encrypted key "${key}" while locked.`);
            return false;
        }
        const rawJson = JSON.stringify(data);
        const valueToStore = encryptionKey
            ? JSON.stringify({
                __encrypted: true,
                data: await encryptData(rawJson)
            })
            : rawJson;

        _mevStorage.setItem(key, valueToStore);
        updateStorageBar();

        if (key === STORAGE_KEYS.pages && typeof updatePageListSidebar === 'function') {
            updatePageListSidebar();
        }
        if (key === STORAGE_KEYS.changes && window.location.hash === '#recent' && typeof showRecent === 'function') {
            showRecent();
        }
        return true;
    } catch (e) {
        console.error(`❌ Failed to save data for ${key}:`, e);
        const isQuota = e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED');
        if (typeof speak === 'function') {
            speak(isQuota ? 'Storage is full. Export a backup or delete pages.' : 'Error saving data. Check console for details.');
        }
        return false;
    }
}

async function loadData(key, defaultVal) {
    try {
        const v = _mevStorage.getItem(key);
        if (!v) return defaultVal;

        const storedPayload = JSON.parse(v);
        if (storedPayload && typeof storedPayload === 'object' && storedPayload.__encrypted) {
            if (!encryptionKey) {
                console.warn(`🔒 Data for ${key} is encrypted. Decryption key missing.`);
                return defaultVal;
            }
            const decryptedJson = await decryptData(storedPayload.data);
            return JSON.parse(decryptedJson);
        }
        return storedPayload;
    } catch (e) {
        console.error(`❌ Failed to load or decrypt data for ${key}:`, e);
        if (typeof speak === 'function') {
            speak(`Warning: Data for ${key} is inaccessible or corrupt.`);
        }
        return defaultVal;
    }
}

function getCurrentUser() {
    try {
        const user = JSON.parse(_mevStorage.getItem(STORAGE_KEYS.currentUser) || 'null');
        window.userCrypto = user && user.crypto ? user.crypto : null;
        return user;
    } catch (_) {
        window.userCrypto = null;
        return null;
    }
}

async function showSettings() {
    setMainView(true);
    closeSidebar();
    const c = document.getElementById('page-container');
    if (!c) return;

    const section = document.createElement('section');
    section.className = 'page';
    const heading = document.createElement('h2');
    heading.textContent = 'Settings';
    section.appendChild(heading);

    const isDark = document.body.classList.contains('dark');
    const themeToggle = document.createElement('button');
    themeToggle.type = 'button';
    themeToggle.textContent = isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode';
    themeToggle.id = 'toggle-theme-btn';
    themeToggle.className = 'edit-btn';
    section.appendChild(themeToggle);

    const lessToggle = document.createElement('button');
    lessToggle.type = 'button';
    lessToggle.textContent = document.body.classList.contains('less-mode')
        ? 'Exit "Less" Theme'
        : 'Enable "Less" Theme';
    lessToggle.id = 'settings-less-toggle-btn';
    lessToggle.className = 'edit-btn';
    section.appendChild(lessToggle);

    const importExportLink = document.createElement('a');
    importExportLink.href = '#Import_Data';
    importExportLink.textContent = 'Manage Data (Import/Export)';
    importExportLink.className = 'edit-btn';
    importExportLink.setAttribute('data-page-link', 'Import_Data');
    importExportLink.style.cssText = 'display: block; text-align: center; margin-top: 12px; text-decoration: none;';
    section.appendChild(importExportLink);

    const storageStats = document.createElement('pre');
    storageStats.style.marginTop = '20px';
    storageStats.id = 'storage-stats';
    section.appendChild(storageStats);

    const pagesEncrypted = isKeyEncrypted(STORAGE_KEYS.pages);
    const isUnlocked = encryptionKey !== null;
    const warning = document.createElement('div');
    let bg = '#ffe0b2';
    let border = '#ff9800';
    let fg = '#222222';
    let statusSummary = 'NOT encrypted';
    let statusDetail = 'The data may be readable by browser extensions. Log in with a PIN to enable strong encryption.';

    if (isUnlocked) {
        bg = '#d4edda';
        border = '#155724';
        fg = '#155724';
        statusSummary = 'ENCRYPTED (Unlocked)';
        statusDetail = 'Your data is secured using AES-GCM (256-bit) derived from your PIN. If you forget your PIN, the data is permanently lost.';
    } else if (pagesEncrypted) {
        bg = '#fff3cd';
        border = '#ffc107';
        fg = '#332701';
        statusSummary = 'ENCRYPTED (Locked)';
        statusDetail = 'Log in with your username and PIN to decrypt and edit your stored pages.';
    }

    warning.className = 'security-notice';
    warning.style.cssText = `padding: 15px; background: ${bg}; border: 1px solid ${border}; border-radius: 4px; margin-top: 20px; color: ${fg};`;
    warning.innerHTML = `
      <h3>Data Security Status</h3>
      <p>All localhost data is saved directly in your browser <strong>Local Storage</strong>. Current status: <strong>${statusSummary}</strong>.</p>
      <p>${statusDetail}</p>
      <p>Use <strong>Manage Data (Import/Export)</strong> regularly to keep backups.</p>
    `;
    section.appendChild(warning);

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.textContent = 'Clear Memory';
    clearBtn.className = 'delete-btn';
    clearBtn.id = 'clear-ai-memory-btn';
    section.appendChild(clearBtn);

    c.innerHTML = '';
    c.appendChild(section);

    const totalBytes = getLocalStorageBytes();
    const quotaKB = Math.round(LOCAL_STORAGE_QUOTA_BYTES / 1024);
    const usedKB = (totalBytes / 1024).toFixed(1);
    const pct = Math.min((totalBytes / LOCAL_STORAGE_QUOTA_BYTES) * 100, 100).toFixed(1);
    storageStats.textContent = `--- Local Storage Usage ---\nTotal Used: ${usedKB} KB (${pct}%)\nTypical Quota: ~${quotaKB} KB (5 MB)`;

    setHashSilently('#settings');
}

function updateStorageBar() {
    const bar = document.getElementById('storage-bar-inner');
    if (!bar) return;
    const totalBytes = getLocalStorageBytes();
    const pct = Math.min((totalBytes / LOCAL_STORAGE_QUOTA_BYTES) * 100, 100);
    bar.style.width = pct.toFixed(1) + '%';
    bar.style.backgroundColor = pct > 85 ? '#cc3333' : pct > 65 ? '#e6a700' : '';
    const usedKB = (totalBytes / 1024).toFixed(1);
    const quotaKB = Math.round(LOCAL_STORAGE_QUOTA_BYTES / 1024);
    bar.title = `LocalStorage Used: ${usedKB} KB / ~${quotaKB} KB (${pct.toFixed(1)}%)`;
}

function restoreSidebarState() {
    const sidebar = document.getElementById('sidebar');
    if (!sidebar) return;
    try {
        const storedState = _mevStorage.getItem(STORAGE_KEYS.sidebar);
        sidebar.style.display = storedState === 'closed' ? 'none' : 'block';
    } catch (_) {
        sidebar.style.display = 'block';
    }
}

function toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    if (!sidebar) return;
    const isHidden = window.getComputedStyle(sidebar).display === 'none';
    if (isHidden) {
        sidebar.style.display = 'block';
        try { _mevStorage.setItem(STORAGE_KEYS.sidebar, 'open'); } catch (_) {}
    } else {
        sidebar.style.display = 'none';
        try { _mevStorage.setItem(STORAGE_KEYS.sidebar, 'closed'); } catch (_) {}
    }
}

function closeSidebar() {
    const sidebar = document.getElementById('sidebar');
    if (sidebar && window.getComputedStyle(sidebar).display !== 'none') {
        sidebar.style.display = 'none';
        try { _mevStorage.setItem(STORAGE_KEYS.sidebar, 'closed'); } catch (_) {}
    }
}

function setupAuth() {
    const s = {
        modal: 'auth-modal',
        username: 'auth-username',
        pin: 'auth-pin',
        title: 'auth-modal-title',
        createLink: 'create-account-link',
        loginLink: 'login-link',
        logoutLink: 'logout-link',
        userStatus: 'user-status',
        submitBtn: 'submit-auth',
        cancelBtn: 'cancel-auth'
    };

    async function getAllUsers() {
        return await loadData(STORAGE_KEYS.users, []);
    }

    async function saveAllUsers(users) {
        return await saveData(STORAGE_KEYS.users, users);
    }

    function updateUserStatus() {
        const user = getCurrentUser();
        const el = document.getElementById(s.userStatus);
        if (!el) return;
        if (!user) {
            el.textContent = 'Not logged in';
        } else if (!encryptionKey && (isKeyEncrypted(STORAGE_KEYS.pages) || isKeyEncrypted(STORAGE_KEYS.users))) {
            el.textContent = `Locked (${user.name} — Log In to unlock)`;
        } else {
            el.textContent = `Logged in as ${user.name}`;
        }
    }

    function updateAuthUI() {
        const user = getCurrentUser();
        const locked = Boolean(user && !encryptionKey && (isKeyEncrypted(STORAGE_KEYS.pages) || isKeyEncrypted(STORAGE_KEYS.users)));
        document.getElementById(s.createLink)?.classList.toggle('hidden', Boolean(user && !locked));
        document.getElementById(s.loginLink)?.classList.toggle('hidden', Boolean(user && !locked));
        document.getElementById(s.logoutLink)?.classList.toggle('hidden', !user);
        document.getElementById('profile-link')?.classList.toggle('hidden', !user);
    }

    function showModal(isLogin = false) {
        const modal = document.getElementById(s.modal);
        const usernameInput = document.getElementById(s.username);
        const pinInput = document.getElementById(s.pin);
        const titleEl = document.getElementById(s.title);

        if (titleEl) {
            titleEl.textContent = isLogin ? 'Log In' : 'Create Account';
        }
        if (usernameInput) usernameInput.value = '';
        if (pinInput) pinInput.value = '';
        if (modal) {
            modal.style.display = 'block';
            modal.setAttribute('aria-hidden', 'false');
        }
        setTimeout(() => document.getElementById(s.username)?.focus(), 50);
    }

    function closeModal() {
        const modal = document.getElementById(s.modal);
        if (modal) {
            modal.style.display = 'none';
            modal.setAttribute('aria-hidden', 'true');
        }
    }

    async function submitAuth() {
        const input = document.getElementById(s.username);
        const pinInput = document.getElementById(s.pin);
        const name = input ? input.value.trim() : '';
        const pin = pinInput ? pinInput.value.trim() : '';

        if (!name || !pin) {
            console.error('Please enter both username and PIN.');
            speak('Please enter both username and PIN.');
            return;
        }

        const enteredPinHash = await hashPin(pin);
        if (!enteredPinHash) {
            console.error('Hashing failed (Web Crypto unavailable).');
            speak('Error: Pin hashing failed.');
            return;
        }

        const titleContext = document.getElementById(s.title);
        const isExplicitCreateAction = Boolean(titleContext && titleContext.textContent === 'Create Account');
        const backupKey = 'mev_wiki_user_' + name.toLowerCase();

        // Read existing users safely (may be empty if encrypted and locked).
        let users = await getAllUsers();
        let selectedUser = Array.isArray(users)
            ? users.find((u) => u && u.name && u.name.toLowerCase() === name.toLowerCase()) || null
            : null;

        // Read-only secondary vault lookup (NEVER write wiki_users before PIN verification & decryption)
        let fromBackup = false;
        if (!selectedUser) {
            try {
                const rawBackup = _mevStorage.getItem(backupKey);
                if (rawBackup) {
                    const parsedBackup = JSON.parse(rawBackup);
                    if (parsedBackup && parsedBackup.name && parsedBackup.crypto && parsedBackup.crypto.salt) {
                        selectedUser = parsedBackup;
                        fromBackup = true;
                    }
                }
            } catch (err) {
                console.error('Failed to parse secondary user backup:', err);
            }
        }

        if (isExplicitCreateAction && selectedUser) {
            console.error('Account already exists for this username.');
            speak('Account already exists. Please log in instead.');
            return;
        }

        if (!selectedUser && !isExplicitCreateAction) {
            console.error('Account not found for login attempt.');
            speak('Account not found. Please verify your username entry.');
            return;
        }

        let saltArrayBuffer;
        let isNewUser = false;

        if (!selectedUser) {
            if (!encryptionKey && (isKeyEncrypted(STORAGE_KEYS.users) || isKeyEncrypted(STORAGE_KEYS.pages))) {
                console.error('Existing storage is encrypted. Log in with the existing PIN first.');
                speak('Existing storage is locked. Log in with your existing PIN first.');
                return;
            }
            isNewUser = true;
            const salt = crypto.getRandomValues(new Uint8Array(CRYPTO_CONFIG.saltLength));
            saltArrayBuffer = salt.buffer;
            const saltB64 = arrayBufferToBase64(saltArrayBuffer);
            selectedUser = {
                name,
                joined: new Date().toISOString(),
                edits: [],
                pinHash: enteredPinHash,
                crypto: { salt: saltB64 }
            };
        } else {
            if (!selectedUser.pinHash || selectedUser.pinHash !== enteredPinHash) {
                console.error('❌ Invalid PIN.');
                speak('Invalid PIN.');
                return;
            }
            if (!selectedUser.crypto || !selectedUser.crypto.salt) {
                console.error('❌ User found but missing crypto parameters.');
                speak('User data is incomplete.');
                return;
            }
            saltArrayBuffer = base64ToArrayBuffer(selectedUser.crypto.salt);
        }

        let derivedKey;
        try {
            derivedKey = await deriveKey(pin, saltArrayBuffer);
        } catch (e) {
            console.error('❌ Key derivation failed:', e);
            speak('Critical error during key derivation. Cannot log in.');
            return;
        }

        // Verify derived key can actually decrypt existing encrypted storage before committing session
        const previousKey = encryptionKey;
        encryptionKey = derivedKey;
        if (!isNewUser && isKeyEncrypted(STORAGE_KEYS.users)) {
            const unlockedUsers = await getAllUsers();
            if (!Array.isArray(unlockedUsers) || unlockedUsers.length === 0) {
                encryptionKey = previousKey;
                console.error('❌ Unable to decrypt user vault with derived key.');
                speak('Could not unlock encrypted data. Verify your PIN.');
                return;
            }
            users = unlockedUsers;
            const existingDecrypted = users.find((u) => u && u.name && u.name.toLowerCase() === name.toLowerCase());
            if (existingDecrypted) {
                selectedUser = existingDecrypted;
                fromBackup = false;
            }
        }

        if (isNewUser || fromBackup) {
            const updatedUsers = Array.isArray(users) ? [...users] : [];
            if (!updatedUsers.some((u) => u && u.name && u.name.toLowerCase() === name.toLowerCase())) {
                updatedUsers.push(selectedUser);
            }
            const ok = await saveAllUsers(updatedUsers);
            if (!ok) {
                encryptionKey = previousKey;
                return;
            }
            try {
                _mevStorage.setItem(backupKey, JSON.stringify(selectedUser));
            } catch (_) {}
        }

        // Store session metadata without duplicating pinHash inside wiki_current_user
        const sessionUser = {
            name: selectedUser.name,
            joined: selectedUser.joined,
            edits: Array.isArray(selectedUser.edits) ? selectedUser.edits : [],
            crypto: selectedUser.crypto
        };
        try {
            _mevStorage.setItem(STORAGE_KEYS.currentUser, JSON.stringify(sessionUser));
        } catch (_) {}

        if (isNewUser) {
            // Re-save existing unencrypted pages under encryption on new account creation
            const existingPages = await loadData(STORAGE_KEYS.pages, {});
            if (Object.keys(existingPages).length > 0 && !isKeyEncrypted(STORAGE_KEYS.pages)) {
                await saveData(STORAGE_KEYS.pages, existingPages);
            }
            speak(`Account created and encrypted storage initiated for ${name}.`);
        } else {
            speak(`Logged in as ${selectedUser.name}.`);
        }

        closeModal();
        updateAuthUI();
        updateUserStatus();
        updateStorageBar();
        await updatePageListSidebar();
        await generatePageButtonsFindView();
        await showPage('Main_Page');
    }

    function logout() {
        encryptionKey = null;
        window.userCrypto = null;
        try {
            _mevStorage.removeItem(STORAGE_KEYS.currentUser);
        } catch (_) {}
        updateAuthUI();
        updateUserStatus();
        updateStorageBar();
        updatePageListSidebar();
        showAbout();
    }

    document.getElementById(s.createLink)?.addEventListener('click', (e) => { e.preventDefault(); showModal(false); });
    document.getElementById(s.loginLink)?.addEventListener('click', (e) => { e.preventDefault(); showModal(true); });
    document.getElementById(s.logoutLink)?.addEventListener('click', (e) => { e.preventDefault(); logout(); });
    document.getElementById(s.submitBtn)?.addEventListener('click', (e) => { e.preventDefault(); submitAuth(); });
    document.getElementById(s.cancelBtn)?.addEventListener('click', (e) => { e.preventDefault(); closeModal(); });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && document.getElementById(s.modal)?.style.display === 'block') {
            closeModal();
        }
    });

    updateUserStatus();
    updateAuthUI();

    return { logout, updateUserStatus, updateAuthUI };
}

async function createPage(titleFromSearch = null) {
    setMainView(true);
    if (!encryptionKey && isKeyEncrypted(STORAGE_KEYS.pages)) {
        speak('Storage is encrypted. Log in first to create pages.');
        return;
    }

    const title = titleFromSearch || prompt('Enter new page title:');
    if (!title || title.trim() === '') return;

    const cleanTitle = title.toString().trim();
    const lowerTitle = cleanTitle.toLowerCase();

    if (PROTECTED_KEYWORDS.includes(lowerTitle)) {
        handleProtectedKeyword('createPage', lowerTitle);
        return;
    }

    const pages = await loadData(STORAGE_KEYS.pages, {});
    const user = getCurrentUser();

    if (Object.prototype.hasOwnProperty.call(pages, cleanTitle)) {
        speak(`Page ${cleanTitle} already exists.`);
        await showPage(cleanTitle);
        return;
    }

    const safePages = Object.create(null);
    Object.assign(safePages, pages);
    safePages[cleanTitle] = {
        title: cleanTitle,
        content: `== ${cleanTitle} ==\n\nThis is your new page.`,
        lastEdited: new Date().toISOString(),
        createdBy: user ? user.name : 'Guest'
    };

    const saved = await saveData(STORAGE_KEYS.pages, safePages);
    if (!saved) return;

    const newChangeEntry = {
        type: 'create',
        title: cleanTitle,
        time: new Date().toISOString(),
        user: user ? user.name : 'Guest'
    };

    const existingChanges = await loadData(STORAGE_KEYS.changes, []);
    const changes = Array.isArray(existingChanges) ? existingChanges : [];
    changes.unshift(newChangeEntry);
    if (changes.length > MAX_CHANGES_LOG) changes.length = MAX_CHANGES_LOG;
    await saveData(STORAGE_KEYS.changes, changes);

    await updatePageListSidebar();
    if (typeof generatePageButtonsFindView === 'function') {
        await generatePageButtonsFindView();
    }
    await showPage(cleanTitle);
}

async function deletePage(title) {
    const pageKey = (title ?? '').toString().trim();
    const lowerKey = pageKey.toLowerCase();
    if (!pageKey) return;

    if (PROTECTED_KEYWORDS.includes(lowerKey)) {
        handleProtectedKeyword('deletePage', lowerKey);
        return;
    }
    if (!encryptionKey && isKeyEncrypted(STORAGE_KEYS.pages)) {
        speak('Storage is encrypted. Log in first to delete pages.');
        return;
    }

    const pages = await loadData(STORAGE_KEYS.pages, {});
    const user = getCurrentUser();

    if (!window.confirm(`Are you sure you want to delete the page "${pageKey}"? This cannot be undone.`)) {
        return;
    }

    if (!Object.prototype.hasOwnProperty.call(pages, pageKey)) {
        speak(`Page ${pageKey} not found.`);
        return;
    }

    const safePages = Object.create(null);
    Object.assign(safePages, pages);
    delete safePages[pageKey];
    const saved = await saveData(STORAGE_KEYS.pages, safePages);
    if (!saved) return;

    const newChangeEntry = {
        type: 'delete',
        title: pageKey,
        time: new Date().toISOString(),
        user: user ? user.name : 'Guest'
    };

    const existingChanges = await loadData(STORAGE_KEYS.changes, []);
    const changes = Array.isArray(existingChanges) ? existingChanges : [];
    changes.unshift(newChangeEntry);
    if (changes.length > MAX_CHANGES_LOG) changes.length = MAX_CHANGES_LOG;
    await saveData(STORAGE_KEYS.changes, changes);

    if (user) {
        await recordUserEdit(user.name, newChangeEntry);
    }

    await updatePageListSidebar();
    if (typeof generatePageButtonsFindView === 'function') {
        await generatePageButtonsFindView();
    }

    console.log(`✅ Page "${pageKey}" deleted.`);
    speak(`Page ${pageKey} deleted.`);
    await showRecent();
}

async function savePage(title) {
    const pageKey = (title ?? '').toString().trim();
    const lowerKey = pageKey.toLowerCase();
    if (!pageKey) return;

    if (PROTECTED_KEYWORDS.includes(lowerKey)) {
        handleProtectedKeyword('savePage', lowerKey);
        return;
    }
    if (!encryptionKey && isKeyEncrypted(STORAGE_KEYS.pages)) {
        speak('Storage is encrypted. Log in first to save changes.');
        return;
    }

    const editor = document.querySelector('.editor');
    if (!editor) {
        console.error('Editor not found.');
        return;
    }

    const pages = await loadData(STORAGE_KEYS.pages, {});
    const existingPage = Object.prototype.hasOwnProperty.call(pages, pageKey) ? pages[pageKey] : null;
    const user = getCurrentUser();
    const rawContent = editor.value;
    const editorName = user ? user.name : 'Guest';

    const safePages = Object.create(null);
    Object.assign(safePages, pages);
    safePages[pageKey] = {
        title: pageKey,
        content: rawContent,
        lastEdited: new Date().toISOString(),
        createdBy: (existingPage && existingPage.createdBy) ? existingPage.createdBy : editorName,
        lastEditedBy: editorName
    };

    const saved = await saveData(STORAGE_KEYS.pages, safePages);
    if (!saved) return;

    const newChangeEntry = {
        type: 'edit',
        title: pageKey,
        time: new Date().toISOString(),
        user: editorName
    };

    if (user) {
        await recordUserEdit(user.name, newChangeEntry);
    }

    const existingChanges = await loadData(STORAGE_KEYS.changes, []);
    const changes = Array.isArray(existingChanges) ? existingChanges : [];
    changes.unshift(newChangeEntry);
    if (changes.length > MAX_CHANGES_LOG) changes.length = MAX_CHANGES_LOG;
    await saveData(STORAGE_KEYS.changes, changes);

    console.log(`✅ Page "${pageKey}" saved.`);
    speak(`Page ${pageKey} saved.`);

    await updatePageListSidebar();
    if (typeof generatePageButtonsFindView === 'function') {
        await generatePageButtonsFindView();
    }
    await showPage(pageKey);
}

async function recordUserEdit(username, entry) {
    const users = await loadData(STORAGE_KEYS.users, []);
    if (!Array.isArray(users)) return;
    const userIndex = users.findIndex((u) => u && u.name === username);
    if (userIndex === -1) return;

    const userToUpdate = users[userIndex];
    if (!Array.isArray(userToUpdate.edits)) userToUpdate.edits = [];
    userToUpdate.edits.unshift(entry);
    if (userToUpdate.edits.length > MAX_CHANGES_LOG) userToUpdate.edits.length = MAX_CHANGES_LOG;
    await saveData(STORAGE_KEYS.users, users);

    try {
        const sessionUser = {
            name: userToUpdate.name,
            joined: userToUpdate.joined,
            edits: userToUpdate.edits,
            crypto: userToUpdate.crypto
        };
        _mevStorage.setItem(STORAGE_KEYS.currentUser, JSON.stringify(sessionUser));
    } catch (_) {}
}

async function handleSettingsAction(e) {
    const target = e.target;
    if (!target) return;
    if (target.id === 'toggle-theme-btn') {
        toggleTheme();
    } else if (target.id === 'settings-less-toggle-btn') {
        toggleLessMode();
        target.textContent = document.body.classList.contains('less-mode')
            ? 'Exit "Less" Theme'
            : 'Enable "Less" Theme';
    } else if (target.id === 'clear-ai-memory-btn') {
        if (!window.confirm('Clear stored local knowledge/memory?')) return;
        const ok = await saveData(STORAGE_KEYS.knowledge, {});
        if (ok) {
            speak('Memory cleared.');
            await showSettings();
        }
    }
}

if (themeBtn) {
    applyLessModeFromStorage();
    themeBtn.addEventListener('click', toggleLessMode);
}

document.addEventListener('click', async (e) => {
    const target = e.target;
    if (!target) return;

    if (target.id === 'import-trigger-btn') {
        document.getElementById('import-file-input')?.click();
    } else if (target.id === 'run-import-btn') {
        if (typeof runImport === 'function') runImport();
    } else if (target.id === 'export-content-btn') {
        if (typeof exportData === 'function') exportData(true);
    } else if (target.id === 'export-full-btn') {
        if (typeof exportData === 'function') exportData(false);
    } else if (target.id === 'export-data-btn') {
        if (!encryptionKey && isKeyEncrypted(STORAGE_KEYS.pages)) {
            speak('Storage is encrypted. Log in first before exporting.');
            return;
        }
        const pages = await loadData(STORAGE_KEYS.pages, {});
        const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify({ pages }));
        const downloadAnchor = document.createElement('a');
        downloadAnchor.setAttribute('href', dataStr);
        downloadAnchor.setAttribute('download', 'mev_sovereign_backup.json');
        document.body.appendChild(downloadAnchor);
        downloadAnchor.click();
        downloadAnchor.remove();
    }
});

// Sovereign Local Storage Data Serialization Modules (XML-escaped)
function escapeXML(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

const SovereignDataStreams = {
    generateXML: function () {
        try {
            let xml = '<?xml version="1.0" encoding="UTF-8"?>\n<sovereign_database>\n';
            for (let i = 0; i < _mevStorage.length; i++) {
                const key = _mevStorage.key(i) || '';
                const val = _mevStorage.getItem(key) || '';
                const safeKey = escapeXML(key.replace(/[^a-zA-Z0-9_-]/g, '_'));
                xml += `  <variable id="${safeKey}">${escapeXML(val)}</variable>\n`;
            }
            xml += '</sovereign_database>';
            return xml;
        } catch (err) {
            return `<error>${escapeXML(err.message)}</error>`;
        }
    },

    generateRSS: function () {
        try {
            const rawFeed = _mevStorage.getItem('mev_rss_cache') || _mevStorage.getItem('recent_posts') || '';
            if (rawFeed.trim().startsWith('<?xml') || rawFeed.trim().startsWith('<rss')) {
                return rawFeed;
            }
            let rss = '<?xml version="1.0" encoding="UTF-8" ?>\n<rss version="2.0">\n<channel>\n';
            rss += '  <title>Sovereign Feed Stream</title>\n  <link>#recent</link>\n';
            rss += '  <description>Self-Hosted RSS Feed</description>\n';
            for (let i = 0; i < _mevStorage.length; i++) {
                const key = _mevStorage.key(i) || '';
                if (key.startsWith('post_') || key.startsWith('feed_')) {
                    try {
                        const item = JSON.parse(_mevStorage.getItem(key) || '{}');
                        rss += '  <item>\n';
                        rss += `    <title>${escapeXML(item.title || 'Untitled Update')}</title>\n`;
                        rss += `    <link>${escapeXML(item.link || '#')}</link>\n`;
                        rss += `    <description>${escapeXML(item.description || '')}</description>\n`;
                        rss += '  </item>\n';
                    } catch (_) {}
                }
            }
            rss += '</channel>\n</rss>';
            return rss;
        } catch (_) {
            return '<?xml version="1.0"?><error>RSS generation failure</error>';
        }
    },

    generateJSON: function () {
        try {
            const dbMatrix = Object.create(null);
            for (let i = 0; i < _mevStorage.length; i++) {
                const key = _mevStorage.key(i) || '';
                if (PROTECTED_KEYWORDS.includes(key.toLowerCase())) continue;
                const val = _mevStorage.getItem(key);
                try {
                    dbMatrix[key] = JSON.parse(val);
                } catch (_) {
                    dbMatrix[key] = val;
                }
            }
            return JSON.stringify(dbMatrix, null, 2);
        } catch (err) {
            return JSON.stringify({ error: err.message });
        }
    }
};

if (typeof window !== 'undefined') {
    window.SovereignDataStreams = SovereignDataStreams;
}
