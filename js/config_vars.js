/**
 * MEV Sovereign Module: config_vars.js
 * Shared configuration, storage keys, crypto settings, and globals.
 */

const MEV_VERSION = '1.6.7';
const MAX_CHANGES_LOG = 200;
const LOCAL_STORAGE_QUOTA_BYTES = 5 * 1024 * 1024; // ~5 MB typical browser quota

const handleSearch = (event) => {
    const rawInput = event && event.target ? String(event.target.value || '') : '';
    const cleanInput = (
        window.DOMPurify && typeof window.DOMPurify.sanitize === 'function'
            ? window.DOMPurify.sanitize(rawInput, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] })
            : rawInput
    ).trim();

    if (cleanInput.length > 0) {
        console.log(`[Perimeter] Processing sanitized search: ${cleanInput}`);
        if (typeof performWikiSearch === 'function') {
            performWikiSearch(cleanInput);
        }
    }
};

const searchInput = document.getElementById('filterInput-splash');

const STORAGE_KEYS = {
    pages: 'wiki_pages',
    users: 'wiki_users',
    currentUser: 'wiki_current_user',
    changes: 'wiki_changes',
    theme: 'wiki_theme',
    lessMode: 'wiki_theme_less',
    sidebar: 'wiki_sidebar',
    knowledge: 'wiki_knowledge',
    cryptoParams: 'wiki_crypto_params'
};

const CRYPTO_CONFIG = {
    iterations: 600000, // High iteration count to resist brute-force
    saltLength: 16,
    ivLength: 12,
    algo: 'AES-GCM',
    hash: 'SHA-256'
};

let encryptionKey = null;

const htmlEscapes = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;',
    '/': '&#x2F;'
};

const themeBtn = document.getElementById('theme-toggle-btn');
