/**
 * MEV Sovereign Module: core_functions.js
 * Helpers, crypto primitives, wiki parser, navigation, search, import/export, splash.
 */

function debounce(func, delay) {
    let timeoutId;
    return (...args) => {
        clearTimeout(timeoutId);
        timeoutId = setTimeout(() => {
            func.apply(null, args);
        }, delay);
    };
}

function performWikiSearch(query) {
    console.log(`🔍 Wiki is now searching for: ${query}`);
    if (typeof updatePageListSidebar === 'function') {
        updatePageListSidebar(query);
    }
}

function setHashSilently(hash) {
    const normalized = hash.startsWith('#') ? hash : `#${hash}`;
    if (window.location.hash === normalized) return;
    try {
        history.replaceState(null, '', normalized);
    } catch (_) {
        window.location.hash = normalized;
    }
}

function base64ToArrayBuffer(base64) {
    const binaryString = window.atob(base64);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes.buffer;
}

function arrayBufferToBase64(buffer) {
    let binary = '';
    const bytes = new Uint8Array(buffer);
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return window.btoa(binary);
}

async function deriveKey(pin, salt) {
    const pinBuffer = new TextEncoder().encode(pin);
    const keyMaterial = await crypto.subtle.importKey(
        'raw',
        pinBuffer,
        { name: 'PBKDF2' },
        false,
        ['deriveKey']
    );
    return crypto.subtle.deriveKey(
        {
            name: 'PBKDF2',
            salt,
            iterations: CRYPTO_CONFIG.iterations,
            hash: CRYPTO_CONFIG.hash
        },
        keyMaterial,
        { name: CRYPTO_CONFIG.algo, length: 256 },
        false,
        ['encrypt', 'decrypt']
    );
}

async function encryptData(plaintext) {
    if (!encryptionKey) throw new Error('Encryption key not set.');
    const iv = crypto.getRandomValues(new Uint8Array(CRYPTO_CONFIG.ivLength));
    const encoded = new TextEncoder().encode(plaintext);
    const ciphertextBuffer = await crypto.subtle.encrypt(
        { name: CRYPTO_CONFIG.algo, iv },
        encryptionKey,
        encoded
    );
    return {
        ciphertext: arrayBufferToBase64(ciphertextBuffer),
        iv: arrayBufferToBase64(iv.buffer)
    };
}

async function decryptData(encryptedData) {
    if (!encryptionKey) throw new Error('Encryption key not set.');
    const ciphertextBuffer = base64ToArrayBuffer(encryptedData.ciphertext);
    const ivBuffer = base64ToArrayBuffer(encryptedData.iv);
    const decryptedBuffer = await crypto.subtle.decrypt(
        { name: CRYPTO_CONFIG.algo, iv: new Uint8Array(ivBuffer) },
        encryptionKey,
        ciphertextBuffer
    );
    return new TextDecoder().decode(decryptedBuffer);
}

function speak(text) {
    if ('speechSynthesis' in window) {
        try {
            const msg = new SpeechSynthesisUtterance(String(text || ''));
            msg.lang = 'en-US';
            msg.pitch = 1;
            msg.rate = 1;
            window.speechSynthesis.speak(msg);
        } catch (_) {}
    }
}

async function updatePageListSidebar(filter = '') {
    const listEl = document.getElementById('page-list');
    if (!listEl) return;
    listEl.innerHTML = '';
    const pages = await loadData(STORAGE_KEYS.pages, {});
    const titles = Object.keys(pages)
        .filter((t) => t !== 'Formatting_Examples')
        .sort();
    const filterLower = String(filter || '').toLowerCase();

    let resultsCount = 0;
    titles.forEach((title) => {
        if (filterLower === '' || title.toLowerCase().includes(filterLower)) {
            const li = document.createElement('li');
            const link = document.createElement('a');
            link.href = `#${encodeURIComponent(title)}`;
            link.textContent = title;
            link.setAttribute('data-page-link', title);
            li.appendChild(link);
            listEl.appendChild(li);
            resultsCount++;
        }
    });

    if (filterLower !== '') {
        const statusLi = document.createElement('li');
        statusLi.style.cssText = 'font-size: 0.85rem; color: #888; padding: 5px;';
        statusLi.textContent = `(${resultsCount} pages found)`;
        listEl.prepend(statusLi);
    }
}

function titleInputSidebar() {
    const input = document.getElementById('ai-input');
    updatePageListSidebar(input ? input.value : '');
}

async function showRecent() {
    setMainView(true);
    closeSidebar();
    let changes = await loadData(STORAGE_KEYS.changes, []);
    const c = document.getElementById('page-container');
    if (!c) return;

    const section = document.createElement('section');
    section.className = 'page';
    const heading = document.createElement('h2');
    heading.textContent = 'Recent Changes';
    section.appendChild(heading);

    const ul = document.createElement('ul');
    if (Array.isArray(changes)) {
        changes = [...changes].sort((a, b) => new Date(b.time) - new Date(a.time));
    } else {
        console.warn('Changes data is not an array, resetting view to empty.');
        changes = [];
    }

    if (changes.length === 0) {
        const emptyLi = document.createElement('li');
        emptyLi.textContent = 'No recent changes found. Start editing pages!';
        ul.appendChild(emptyLi);
    } else {
        const colorMap = {
            create: '#2e7d32',
            delete: '#cc3333',
            edit: '#e67e22'
        };
        changes.slice(0, 50).forEach((ch) => {
            if (!ch || typeof ch !== 'object') return;
            const li = document.createElement('li');
            const badge = document.createElement('strong');
            const typeStr = String(ch.type || 'edit').toLowerCase();
            badge.style.color = colorMap[typeStr] || '#e67e22';
            badge.textContent = typeStr.toUpperCase();
            li.appendChild(badge);
            li.append(' — ');

            const titleStr = String(ch.title || 'Untitled');
            const link = document.createElement('a');
            link.href = `#${encodeURIComponent(titleStr)}`;
            link.textContent = titleStr;
            link.setAttribute('data-page-link', titleStr);
            li.appendChild(link);

            const when = ch.time && !Number.isNaN(Date.parse(ch.time))
                ? new Date(ch.time).toLocaleString()
                : 'unknown time';
            li.append(` by ${String(ch.user || 'Guest')} at ${when}`);
            ul.appendChild(li);
        });
    }

    section.appendChild(ul);
    c.innerHTML = '';
    c.appendChild(section);
    setHashSilently('#recent');
}

async function showAbout() {
    setMainView(true);
    closeSidebar();
    const c = document.getElementById('page-container');
    if (!c) return;
    const version = typeof MEV_VERSION !== 'undefined' ? MEV_VERSION : '1.6.9';
    c.innerHTML = `<section class="page"><h2>About</h2>
    <p><strong>localhost</strong> is an offline-first encyclopedia powered by your browser. It uses browser localStorage to save your data. No tracking, no server needed.</p>
    <h3>Features</h3>
    <ul>
      <li>Offline Editing and Viewing</li>
      <li><strong>Encrypted Storage (PIN required to unlock data)</strong></li>
      <li>Page title search and sidebar filtering</li>
      <li>Voice Search Filtering</li>
      <li>Basic Markup (==Headers==, ===Subheaders===, '''Bold''', ''Italics'', [[Links]], \`inline code\`, fenced code blocks)</li>
    </ul>
    <p>Source Version: localhost v${escapeHTML(version)}</p>
    </section>`;
    setHashSilently('#about');
}

function escapeHTML(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/[&<>"'/]/g, (match) => htmlEscapes[match] || match);
}

function parseWiki(text) {
    if (!text) return '';
    const lines = String(text).replace(/\r\n/g, '\n').split('\n');
    let finalHtml = '';
    let inUL = false;
    let inOL = false;
    let inCodeBlock = false;
    let codeBuffer = [];

    const closeLists = () => {
        if (inUL) { finalHtml += '</ul>'; inUL = false; }
        if (inOL) { finalHtml += '</ol>'; inOL = false; }
    };

    lines.forEach((line) => {
        if (/^```/.test(line.trim())) {
            closeLists();
            if (!inCodeBlock) {
                inCodeBlock = true;
                codeBuffer = [];
            } else {
                finalHtml += `<pre><code>${escapeHTML(codeBuffer.join('\n'))}</code></pre>`;
                inCodeBlock = false;
                codeBuffer = [];
            }
            return;
        }

        if (inCodeBlock) {
            codeBuffer.push(line);
            return;
        }

        if (/^\*\s+/.test(line)) {
            if (inOL) { finalHtml += '</ol>'; inOL = false; }
            if (!inUL) { finalHtml += '<ul>'; inUL = true; }
            finalHtml += `<li>${inlineParse(line.replace(/^\*\s+/, ''))}</li>`;
        } else if (/^#\s+/.test(line)) {
            if (inUL) { finalHtml += '</ul>'; inUL = false; }
            if (!inOL) { finalHtml += '<ol>'; inOL = true; }
            finalHtml += `<li>${inlineParse(line.replace(/^#\s+/, ''))}</li>`;
        } else {
            closeLists();
            const h3Match = line.match(/^===\s*(.*?)\s*===$/);
            const h2Match = line.match(/^==\s*(.*?)\s*==$/);
            if (h3Match) {
                finalHtml += `<h3>${inlineParse(h3Match[1].trim())}</h3>`;
            } else if (h2Match) {
                finalHtml += `<h2>${inlineParse(h2Match[1].trim())}</h2>`;
            } else if (line.trim() !== '') {
                finalHtml += `${inlineParse(line)}<br>`;
            } else {
                finalHtml += '<br>';
            }
        }
    });

    if (inCodeBlock) {
        finalHtml += `<pre><code>${escapeHTML(codeBuffer.join('\n'))}</code></pre>`;
    }
    closeLists();
    return finalHtml;
}

function inlineParse(str) {
    // 1. Pull out inline code and wiki links first so markup rules do not mangle them
    const tokens = [];
    const stash = (html) => {
        const key = `\u0000TK${tokens.length}\u0000`;
        tokens.push(html);
        return key;
    };

    let out = String(str || '').replace(/`([^`]+)`/g, (_, code) => stash(`<code>${escapeHTML(code)}</code>`));
    out = out.replace(/\[\[([^\]]+)\]\]/g, (_, target) => {
        const clean = escapeHTML(target.trim());
        return stash(`<a href="#" data-page-link="${clean}">${clean}</a>`);
    });

    // 2. Escape remaining raw HTML completely (including apostrophes as &#039;)
    out = escapeHTML(out);

    // 3. Apply bold/italic markup matching escaped apostrophe entities
    out = out.replace(/(?:&#039;){5}(.*?)(?:&#039;){5}/g, '<strong><em>$1</em></strong>');
    out = out.replace(/(?:&#039;){3}(.*?)(?:&#039;){3}/g, '<strong>$1</strong>');
    out = out.replace(/(?:&#039;){2}(.*?)(?:&#039;){2}/g, '<em>$1</em>');

    // 4. Restore safe stashed HTML tokens
    return out.replace(/\u0000TK(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] || '');
}

async function hashPin(pin) {
    if (!window.crypto || !crypto.subtle) return null;
    const encoder = new TextEncoder();
    const data = encoder.encode(pin);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

setupAuth.getAuthFunctions = setupAuth;

function sanitizeContent(input) {
    if (window.DOMPurify && typeof window.DOMPurify.sanitize === 'function') {
        return window.DOMPurify.sanitize(input);
    }
    const div = document.createElement('div');
    div.textContent = String(input || '');
    return div.innerHTML;
}

function setMainView(showMain) {
    const findView = document.getElementById('find-view');
    const pageContainer = document.getElementById('page-container');
    if (findView) findView.style.display = showMain ? 'none' : 'block';
    if (pageContainer) pageContainer.style.display = showMain ? 'block' : 'none';
}

function renderImportPage() {
    return `
        <section class="page">
            <h2>Import / Export Data</h2>
            <p>Back up and restore your localhost wiki content. The full backup includes user records (hashed PIN and salt), so keep it private.</p>

            <h3>1. Import Data (Paste JSON)</h3>
            <p>Paste a JSON backup below and select <strong>Import Wiki Content</strong> to merge pages into local storage.</p>

            <textarea
                id="importDataInput"
                class="editor"
                placeholder="Paste your localhost JSON backup code here..."
                rows="10"
            ></textarea>
            <button type="button" id="run-import-btn" class="edit-btn">Import Wiki Content</button>
            <p id="importStatus" style="margin-top: 10px; font-size: 0.9rem;"></p>

            <h3 style="margin-top: 24px;">2. Export Data</h3>
            <button type="button" id="export-content-btn" class="edit-btn">Show Content-Only Backup (Safe to Share)</button>
            <button type="button" id="export-full-btn" class="edit-btn">Show Full Backup (Includes Users &amp; Salts)</button>
        </section>
    `;
}

async function createExampleWikiPage() {
    if (!encryptionKey && isKeyEncrypted(STORAGE_KEYS.pages)) return;
    const title = 'Formatting_Examples';
    const pages = await loadData(STORAGE_KEYS.pages, {});
    if (Object.prototype.hasOwnProperty.call(pages, title)) return;
    const content = `== Page Formatting_Examples ==

This localhost wiki uses simple, lightweight markup for fast and clean formatting.

=== Headings ===
Use '=' symbols at the start and end of a line:
== Level 2 Header (Section) ==
=== Level 3 Header (Subsection) ===

=== Text Styles ===
* '''Bold:''' Use triple apostrophes. Example: '''word'''
* ''Italic:'' Use double apostrophes. Example: ''word''
* '''Bold & Italic:''' Combine them. Example: '''''word'''''

=== Lists ===
* Item One (Unordered List / Bullet)
* Item Two
# Step One (Ordered List / Numbered)
# Step Two
# Step Three

=== Internal Links ===
Link to another page in localhost using double square brackets:
[[Main_Page]]

=== Code Blocks ===
Inline code: Wrap short snippets in backticks. Example: \`const x = 5;\`

Block code uses three backticks:
\`\`\`
function exampleCode() {
  // Code block preserves spaces and new lines
  console.log("Hello World!");
}
\`\`\`
`;
    const safePages = Object.create(null);
    Object.assign(safePages, pages);
    safePages[title] = { title, content, createdBy: 'System', lastEdited: new Date().toISOString() };
    await saveData(STORAGE_KEYS.pages, safePages);
}

async function ensureMainPage() {
    if (!encryptionKey && isKeyEncrypted(STORAGE_KEYS.pages)) return;
    const pages = await loadData(STORAGE_KEYS.pages, {});
    if (Object.prototype.hasOwnProperty.call(pages, 'Main_Page')) return;
    const safePages = Object.create(null);
    Object.assign(safePages, pages);
    safePages.Main_Page = {
        title: 'Main_Page',
        content: '== Welcome to localhost ==\n\nAn offline-first encyclopedia powered by your browser. No tracking, no server. Search using the bar above, check [[Formatting_Examples]] for markup help, or create a new page now!',
        lastEdited: new Date().toISOString(),
        createdBy: 'System'
    };
    await saveData(STORAGE_KEYS.pages, safePages);
}

async function answerAI(query) {
    setMainView(true);
    const txt = String(query || '').trim();
    if (!txt) {
        await showPage('Main_Page');
        return;
    }

    const queryLower = txt.toLowerCase();
    if (PROTECTED_KEYWORDS.includes(queryLower)) {
        handleProtectedKeyword('answerAI', queryLower);
        return;
    }

    const pages = await loadData(STORAGE_KEYS.pages, {});
    if (Object.prototype.hasOwnProperty.call(pages, txt)) {
        await showPage(txt);
        return;
    }

    const suggestedTitles = Object.keys(pages).filter((t) => t.toLowerCase().includes(queryLower));
    const c = document.getElementById('page-container');
    if (!c) return;

    const safeTxt = escapeHTML(txt);
    if (suggestedTitles.length) {
        const itemsHtml = suggestedTitles
            .map((t) => `<li><a href="#" data-page-link="${escapeHTML(t)}">${escapeHTML(t)}</a></li>`)
            .join('');
        c.innerHTML = `<section class="page">
          <h2>Closest matches for "${safeTxt}"</h2>
          <p>Found ${suggestedTitles.length} pages matching your query:</p>
          <ul>${itemsHtml}</ul>
          <p>Or you can create a new page.</p>
          <button type="button" class="edit-btn" data-create-page="${safeTxt}">Create Page "${safeTxt}"</button>
        </section>`;
        speak(`Found ${suggestedTitles.length} similar pages for ${txt}.`);
    } else {
        c.innerHTML = `<section class="page">
          <h2>No page found for "${safeTxt}"</h2>
          <p>There are no existing pages matching your search query. Would you like to create this page?</p>
          <button type="button" class="edit-btn" data-create-page="${safeTxt}">Create Page "${safeTxt}"</button>
        </section>`;
        speak(`No local page found for ${txt}.`);
    }
    setHashSilently('#search');
}

async function generatePageButtonsFindView() {
    const listEl = document.getElementById('page-list-find');
    if (!listEl) return;
    const pages = await loadData(STORAGE_KEYS.pages, {});
    listEl.innerHTML = '';

    const staticLinks = [
        { title: 'Main_Page', hash: 'main', isPage: true },
        { title: 'Recent Changes', hash: 'recent', isPage: false },
        { title: 'Settings', hash: 'settings', isPage: false },
        { title: 'About', hash: 'about', isPage: false }
    ];

    staticLinks.forEach((link) => {
        listEl.appendChild(createButtonElementFindView(link.title, link.hash, !link.isPage));
    });

    Object.keys(pages)
        .filter((t) => t !== 'Formatting_Examples' && t !== 'Main_Page')
        .sort()
        .forEach((title) => {
            listEl.appendChild(createButtonElementFindView(title, encodeURIComponent(title), false));
        });

    titleInputFindView();
}

function titleInputFindView() {
    const inputEl = document.getElementById('filterInput-find');
    const statusEl = document.getElementById('status-message-find');
    if (!inputEl) return;

    const input = inputEl.value.toLowerCase().trim();
    const items = document.querySelectorAll('#page-list-find .titleInput-find');
    let visibleCount = 0;

    items.forEach((li) => {
        const btn = li.querySelector('button');
        const buttonText = btn ? btn.textContent.toLowerCase() : '';
        if (buttonText.includes(input)) {
            li.style.display = 'list-item';
            visibleCount++;
        } else {
            li.style.display = 'none';
        }
    });

    if (statusEl) {
        statusEl.textContent = input
            ? `Pages Matching "${input}": ${visibleCount}`
            : `Total Pages Found: ${items.length}`;
    }

    const aiInput = document.getElementById('ai-input');
    if (aiInput) aiInput.value = inputEl.value;
}

function updateConnectionStatus() {
    const el = document.getElementById('status-indicator');
    const banner = document.getElementById('offline-message');
    const online = navigator.onLine;
    if (el) {
        el.textContent = online ? '🟢 Online' : '🔴 Offline';
        el.style.color = online ? '#4caf50' : '#f44336';
    }
    if (banner) {
        banner.style.display = online ? 'none' : 'block';
    }
}

function resetHashAndScroll(hash = '#main') {
    setHashSilently(hash);
    setTimeout(() => {
        window.scrollTo(0, 0);
        document.body.scrollTop = 0;
        document.documentElement.scrollTop = 0;
        const main = document.getElementById('main-content-wrapper');
        if (main) main.scrollTop = 0;
    }, 50);
}

function createButtonElementFindView(title, navHash, isNavOnly) {
    const li = document.createElement('li');
    li.className = 'titleInput-find';
    li.setAttribute('data-static', String(Boolean(isNavOnly)));

    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = title;
    if (isNavOnly) {
        button.setAttribute('data-nav-target', navHash);
    } else {
        button.setAttribute('data-page-target', title);
    }

    li.appendChild(button);
    return li;
}

async function handleLinkClick(e) {
    const target = e.target && typeof e.target.closest === 'function'
        ? e.target.closest('[data-page-link], [data-page-target], [data-nav-target], [data-create-page]')
        : null;
    if (!target) return;

    e.preventDefault();
    if (target.hasAttribute('data-page-link')) {
        await showPage(target.getAttribute('data-page-link'));
    } else if (target.hasAttribute('data-page-target')) {
        await showPage(target.getAttribute('data-page-target'));
    } else if (target.hasAttribute('data-nav-target')) {
        const hash = target.getAttribute('data-nav-target');
        if (hash === 'recent') await showRecent();
        else if (hash === 'settings') await showSettings();
        else if (hash === 'about') await showAbout();
        else if (hash === 'main') await showPage('Main_Page');
    } else if (target.hasAttribute('data-create-page')) {
        await createPage(target.getAttribute('data-create-page'));
    }

    const aiInput = document.getElementById('ai-input');
    const findInput = document.getElementById('filterInput-find');
    if (aiInput) aiInput.value = '';
    if (findInput) findInput.value = '';
}

function sanitizeImportedPages(rawPages) {
    const clean = Object.create(null);
    if (!rawPages || typeof rawPages !== 'object' || Array.isArray(rawPages)) {
        return clean;
    }
    for (const key of Object.keys(rawPages)) {
        const trimmed = String(key || '').trim();
        if (!trimmed || PROTECTED_KEYWORDS.includes(trimmed.toLowerCase())) continue;
        const page = rawPages[key];
        if (!page || typeof page !== 'object' || Array.isArray(page)) continue;
        const rawContent = typeof page.content === 'string' ? page.content.replace(/\u00e2\u20ac\u2011/g, '-') : '';
        clean[trimmed] = {
            title: trimmed,
            content: rawContent,
            createdBy: typeof page.createdBy === 'string' ? page.createdBy : 'Imported',
            lastEdited: page.lastEdited && !Number.isNaN(Date.parse(page.lastEdited))
                ? page.lastEdited
                : new Date().toISOString()
        };
    }
    return clean;
}

async function mergeImportedPayload(importedData) {
    if (!encryptionKey && isKeyEncrypted(STORAGE_KEYS.pages)) {
        throw new Error('Storage is encrypted. Log in first before importing.');
    }
    if (!importedData || typeof importedData !== 'object' || Array.isArray(importedData)) {
        throw new Error('Backup JSON must be an object.');
    }

    delete importedData.users;
    delete importedData.currentUser;
    delete importedData.pinHash;

    const currentPages = await loadData(STORAGE_KEYS.pages, {});
    const mergedPages = Object.create(null);
    Object.assign(mergedPages, currentPages);

    const safeImportedPages = sanitizeImportedPages(importedData.pages);
    const importedCount = Object.keys(safeImportedPages).length;
    Object.assign(mergedPages, safeImportedPages);

    if (importedCount > 0) {
        const savedPages = await saveData(STORAGE_KEYS.pages, mergedPages);
        if (!savedPages) throw new Error('Failed to save imported pages (storage full or locked).');
    }

    if (Array.isArray(importedData.changes)) {
        const currentChanges = await loadData(STORAGE_KEYS.changes, []);
        const validChanges = importedData.changes.filter((c) => c && typeof c === 'object' && typeof c.title === 'string');
        const combined = [...validChanges, ...(Array.isArray(currentChanges) ? currentChanges : [])];
        if (combined.length > MAX_CHANGES_LOG) combined.length = MAX_CHANGES_LOG;
        await saveData(STORAGE_KEYS.changes, combined);
    }

    return importedCount;
}

async function runImport() {
    const inputEl = document.getElementById('importDataInput');
    const statusMsg = document.getElementById('importStatus');
    const input = inputEl ? inputEl.value.trim() : '';
    if (!statusMsg) return;

    statusMsg.textContent = 'Processing...';
    if (!input) {
        statusMsg.textContent = 'Please paste the backup JSON first.';
        return;
    }

    try {
        const importedData = JSON.parse(input);
        const count = await mergeImportedPayload(importedData);
        statusMsg.textContent = `Import successful (${count} page${count === 1 ? '' : 's'} merged). Refreshing view...`;
        await updatePageListSidebar();
        if (typeof generatePageButtonsFindView === 'function') {
            await generatePageButtonsFindView();
        }
        setTimeout(() => showPage('Main_Page'), 800);
    } catch (e) {
        console.error('Import Error:', e);
        statusMsg.textContent = `Error importing data: ${e.message}`;
    }
}

async function exportData(isContentOnly) {
    const textareaField = document.getElementById('importDataInput');
    const statusMsg = document.getElementById('importStatus');

    if (!encryptionKey && (isKeyEncrypted(STORAGE_KEYS.pages) || isKeyEncrypted(STORAGE_KEYS.users))) {
        const msg = 'Storage is encrypted and locked. Log in with your PIN before exporting.';
        if (statusMsg) statusMsg.textContent = msg;
        speak(msg);
        return;
    }

    const exportObj = {
        pages: await loadData(STORAGE_KEYS.pages, {}),
        changes: await loadData(STORAGE_KEYS.changes, []),
        knowledge: await loadData(STORAGE_KEYS.knowledge, {})
    };
    if (!isContentOnly) {
        exportObj.users = await loadData(STORAGE_KEYS.users, []);
        exportObj.currentUser = getCurrentUser();
    }

    const jsonString = JSON.stringify(exportObj, null, 2);
    if (textareaField) {
        textareaField.value = jsonString;
        textareaField.focus();
        textareaField.select();
    }
    if (statusMsg) {
        statusMsg.textContent = isContentOnly
            ? 'Content-only backup ready in the text box.'
            : 'Full backup ready in the text box (keep private).';
    }
    speak('Exported data to the text box for copying.');
}

// Persistent storage hint
if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().then((granted) => {
        console.log(granted
            ? '✅ Sovereign Data Status: Persistent.'
            : '⚠️ Sovereign Data Status: Best-effort.');
    }).catch(() => {});
}

// Splash screen initialization (auto-dismisses when deep-linking to another hash)
(function initSovereignSplash() {
    const HUMAN_KEY = 'mev_human_verified';

    function exitSplash(target) {
        try { localStorage.setItem(HUMAN_KEY, 'true'); } catch (_) {}
        const splash = document.getElementById('mev-splash-screen');
        if (splash) splash.style.display = 'none';
        if (typeof window.showPage === 'function') {
            window.showPage(target);
        }
    }

    function createSplashButton(title, pageName) {
        const li = document.createElement('li');
        const button = document.createElement('button');
        button.textContent = title.replace(/_/g, ' ');
        button.className = 'mev-button';
        button.type = 'button';
        button.addEventListener('click', () => exitSplash(pageName));
        li.appendChild(button);
        return li;
    }

    async function setupSplash() {
        const splash = document.getElementById('mev-splash-screen');
        const listEl = document.getElementById('page-list-splash');
        const inputEl = document.getElementById('filterInput-splash');
        const formEl = document.getElementById('splash-form');
        if (!splash || !listEl) return;

        // If user arrived with an explicit deep-link hash (not empty or #search), hide splash automatically
        const rawHash = decodeURIComponent(window.location.hash.replace(/^#/, ''));
        if (rawHash && rawHash !== 'search') {
            splash.style.display = 'none';
            return;
        }

        listEl.innerHTML = '';
        const pages = await loadData(STORAGE_KEYS.pages, {});
        const fragment = document.createDocumentFragment();
        fragment.appendChild(createSplashButton('Main_Page', 'Main_Page'));

        Object.keys(pages)
            .filter((t) => t !== 'Main_Page')
            .sort()
            .forEach((title) => fragment.appendChild(createSplashButton(title, title)));

        listEl.appendChild(fragment);

        formEl?.addEventListener('submit', (e) => {
            e.preventDefault();
            const firstVisible = listEl.querySelector('li:not([style*="display: none"]) button');
            if (firstVisible) firstVisible.click();
        });

        inputEl?.addEventListener('input', function () {
            const filter = this.value.toLowerCase();
            listEl.querySelectorAll('li').forEach((li) => {
                li.style.display = li.textContent.toLowerCase().includes(filter) ? 'block' : 'none';
            });
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', setupSplash);
    } else {
        setupSplash();
    }
})();

// Dynamic View Switching Module for XML, RSS, and JSON streams
function isSafeStreamLink(url) {
    const val = String(url || '').trim();
    return /^https?:\/\//i.test(val) || val.startsWith('#') || val.startsWith('./') || val.startsWith('/');
}

function switchSovereignView(targetPanel) {
    const activePanel = document.getElementById(targetPanel);
    if (!activePanel) {
        console.warn(`Stream panel "#${targetPanel}" is not present in this build.`);
        return false;
    }

    const splash = document.getElementById('mev-splash-screen');
    if (splash) splash.style.display = 'none';

    const mainWrapper = document.getElementById('main-content-wrapper');
    if (mainWrapper) mainWrapper.style.display = 'none';

    document.querySelectorAll('.view-panel').forEach((panel) => {
        panel.style.display = 'none';
    });
    activePanel.style.display = 'block';

    if (typeof window.SovereignDataStreams !== 'undefined') {
        if (targetPanel === 'xml') {
            const xmlDisplay = document.getElementById('xml-display');
            if (xmlDisplay) xmlDisplay.value = window.SovereignDataStreams.generateXML();
        } else if (targetPanel === 'json') {
            const jsonOutput = document.getElementById('json-output');
            if (jsonOutput) jsonOutput.textContent = window.SovereignDataStreams.generateJSON();
        } else if (targetPanel === 'rss') {
            const container = document.getElementById('recent-feed-container');
            if (container) {
                container.innerHTML = '';
                const rawRss = window.SovereignDataStreams.generateRSS();
                const parser = new DOMParser();
                const xmlDoc = parser.parseFromString(rawRss, 'text/xml');
                const items = xmlDoc.getElementsByTagName('item');
                if (items.length === 0) {
                    const emptyP = document.createElement('p');
                    emptyP.textContent = 'Empty RSS pipeline.';
                    container.appendChild(emptyP);
                } else {
                    for (let i = 0; i < items.length; i++) {
                        const title = items[i].getElementsByTagName('title')[0]?.textContent || 'Untitled Update';
                        const rawLink = items[i].getElementsByTagName('link')[0]?.textContent || '#';
                        const desc = items[i].getElementsByTagName('description')[0]?.textContent || '';

                        const itemDiv = document.createElement('div');
                        itemDiv.className = 'feed-item';
                        const h4 = document.createElement('h4');
                        const a = document.createElement('a');
                        a.href = isSafeStreamLink(rawLink) ? rawLink.trim() : '#';
                        a.textContent = title;
                        h4.appendChild(a);
                        const p = document.createElement('p');
                        p.textContent = desc;
                        itemDiv.appendChild(h4);
                        itemDiv.appendChild(p);
                        container.appendChild(itemDiv);
                    }
                }
            }
        }
    }
    return true;
}

if (typeof window !== 'undefined') {
    window.switchSovereignView = switchSovereignView;
}
