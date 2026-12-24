/**
 * MEV Sovereign Module: event_listeners.js
 * Input sanitization, page rendering/editing, startup routing, and SW registration.
 */

if (searchInput && typeof debounce === 'function' && typeof handleSearch === 'function') {
    searchInput.addEventListener('input', debounce(handleSearch, 300));
}

(function secureClientApp() {
    const sanitize = (el) => {
        if (!el || !el.value) return;
        // Only scrub single-line non-password inputs; never corrupt wiki editor textareas or passphrases
        if (typeof el.matches !== 'function' || !el.matches('input:not([type="password"]):not([type="file"]):not([type="hidden"])')) {
            return;
        }
        if (el.pattern) {
            try {
                if (!new RegExp(el.pattern).test(el.value)) {
                    console.warn('⚠️ MEV Firewall: Regex Pattern Mismatch.');
                }
            } catch (_) {}
        }
        if (!window.DOMPurify || typeof window.DOMPurify.sanitize !== 'function') {
            return;
        }
        const clean = window.DOMPurify.sanitize(el.value, {
            ALLOWED_TAGS: [],
            ALLOWED_ATTR: []
        });
        if (el.value !== clean) {
            el.value = clean;
            console.warn('⚠️ MEV Firewall: Blocked potential script injection.');
        }
    };

    document.addEventListener('input', (e) => sanitize(e.target));
    document.addEventListener('blur', (e) => sanitize(e.target), true);

    // Keep right-click / drag functional inside inputs, textareas, and article content
    document.addEventListener('dragstart', (e) => {
        if (e.target && typeof e.target.closest === 'function' && e.target.closest('input, textarea, .content')) {
            return;
        }
        e.preventDefault();
    });
})();

async function showProfile() {
    setMainView(true);
    closeSidebar();
    const c = document.getElementById('page-container');
    if (!c) return;

    const user = getCurrentUser();
    const section = document.createElement('section');
    section.className = 'page';

    const locked = Boolean(user && !encryptionKey && (isKeyEncrypted(STORAGE_KEYS.pages) || isKeyEncrypted(STORAGE_KEYS.users)));
    const statusText = encryptionKey
        ? 'Encrypted (unlocked)'
        : (locked ? 'Locked — log in with PIN to decrypt' : 'Unencrypted');

    const title = document.createElement('h2');
    title.textContent = `User Profile: ${user ? user.name : 'Guest'}`;
    section.appendChild(title);

    if (user) {
        const joinedStr = user.joined && !Number.isNaN(Date.parse(user.joined))
            ? new Date(user.joined).toLocaleDateString()
            : 'Unknown';
        const editsCount = Array.isArray(user.edits) ? user.edits.length : 0;

        section.insertAdjacentHTML('beforeend', `
            <p><strong>Status:</strong> ${escapeHTML(statusText)}</p>
            <p><strong>Joined:</strong> ${escapeHTML(joinedStr)}</p>
            <p><strong>Total Edits Tracked:</strong> ${editsCount}</p>
            <p>This profile tracks local edits in your browser storage.</p>
            <button type="button" class="delete-btn" id="profile-logout-btn">Log Out</button>
        `);
    } else {
        const msg = document.createElement('p');
        msg.textContent = 'You are not currently logged in. Please log in or create an account to manage your profile.';
        section.appendChild(msg);
    }

    c.innerHTML = '';
    c.appendChild(section);
    setHashSilently('#profile');

    const logoutBtn = document.getElementById('profile-logout-btn');
    if (logoutBtn && !logoutBtn.getAttribute('data-listener-bound')) {
        logoutBtn.addEventListener('click', (e) => {
            e.preventDefault();
            document.getElementById('logout-link')?.click();
        });
        logoutBtn.setAttribute('data-listener-bound', 'true');
    }
}

async function showPage(title) {
    if (title === 'find-view') {
        setMainView(false);
        return;
    }
    setMainView(true);
    closeSidebar();

    const c = document.getElementById('page-container');
    if (!c) return;

    if (title === 'Import_Data') {
        c.innerHTML = renderImportPage();
        document.title = 'Import/Export Data – localhost';
        setHashSilently('#Import_Data');
        return;
    }

    const pages = await loadData(STORAGE_KEYS.pages, {});
    const page = Object.prototype.hasOwnProperty.call(pages, title) ? pages[title] : null;

    if (!page) {
        const locked = !encryptionKey && isKeyEncrypted(STORAGE_KEYS.pages);
        if (locked) {
            c.innerHTML = `<section class="page">
                <h2>Storage Locked</h2>
                <p>Your wiki pages are encrypted. Please click <strong>Log In</strong> in the sidebar and enter your PIN to unlock them.</p>
            </section>`;
            setHashSilently('#search');
            return;
        }
        const suggest = Object.keys(pages).filter((t) => t.toLowerCase().includes(String(title).toLowerCase()));
        const safeTitle = escapeHTML(title);
        let html = `<section class="page"><h2>No page found for "${safeTitle}"</h2>`;
        if (suggest.length) {
            html += `<p>Did you mean: ${suggest.map((t) => `<a href="#" data-page-link="${escapeHTML(t)}">${escapeHTML(t)}</a>`).join(', ')}</p>`;
        }
        html += `<p>Would you like to create it?</p><button type="button" class="edit-btn" data-create-page="${safeTitle}">Create Page "${safeTitle}"</button></section>`;
        c.innerHTML = html;
        speak(`No page found for ${title}.`);
        setHashSilently('#notfound');
        return;
    }

    const resolvedTitle = page.title || title;
    const finalSafeHTML = sanitizeContent(parseWiki(page.content));
    const pageUrl = `${location.origin}${location.pathname}#${encodeURIComponent(resolvedTitle)}`;
    const parsedDate = page.lastEdited && !Number.isNaN(Date.parse(page.lastEdited))
        ? new Date(page.lastEdited)
        : new Date();
    const dateMod = parsedDate.toISOString();
    const authorName = escapeHTML(page.lastEditedBy || page.createdBy || 'Guest');
    let iconUrl = './icon-192.webp';
    try { iconUrl = new URL('./icon-192.webp', location.href).href; } catch (_) {}

    c.innerHTML = `
      <article class="page"
               itemscope
               itemtype="https://schema.org/Article"
               itemid="${escapeHTML(pageUrl)}">
        <meta itemprop="mainEntityOfPage" content="${escapeHTML(pageUrl)}">
        <h2 itemprop="headline">${escapeHTML(resolvedTitle)}</h2>

        <div class="meta-info" style="font-size: 0.85rem; color: #888; margin-bottom: 10px;">
          Last edited: <time itemprop="dateModified" datetime="${escapeHTML(dateMod)}">${escapeHTML(parsedDate.toLocaleString())}</time>
          by <span itemprop="author" itemscope itemtype="https://schema.org/Person"><span itemprop="name">${authorName}</span></span>
        </div>

        <meta itemprop="image" content="${escapeHTML(iconUrl)}">

        <div class="content" itemprop="articleBody">${finalSafeHTML}</div>

        <hr style="margin-top:20px; border-top: 1px solid #ccc;">
        <button type="button" class="edit-btn" id="edit-btn">Edit</button>
        <button type="button" class="delete-btn" id="delete-btn">Delete Page</button>
        <div class="semantic-status">Semantic HTML Loaded</div>
      </article>
    `;

    document.title = `${resolvedTitle} – localhost knowledge base`;
    document.getElementById('edit-btn')?.addEventListener('click', () => editPage(resolvedTitle));
    document.getElementById('delete-btn')?.addEventListener('click', () => deletePage(resolvedTitle));

    setHashSilently(resolvedTitle === 'Main_Page' ? '#main' : `#${encodeURIComponent(resolvedTitle)}`);
}

async function editPage(title) {
    setMainView(true);
    const user = getCurrentUser();
    if (!user) {
        console.error('You must be logged in to edit pages.');
        speak('You must be logged in to edit pages.');
        return;
    }
    if (!encryptionKey && isKeyEncrypted(STORAGE_KEYS.pages)) {
        console.error('Storage is encrypted and locked. Please log in with your PIN.');
        speak('Storage is locked. Please log in with your PIN.');
        return;
    }

    const pages = await loadData(STORAGE_KEYS.pages, {});
    const page = Object.prototype.hasOwnProperty.call(pages, title) ? pages[title] : null;
    if (!page) {
        speak(`Page ${title} not found.`);
        await showPage(title);
        return;
    }

    const c = document.getElementById('page-container');
    if (!c) return;

    c.innerHTML = `<section class="page">
      <h2>Editing: ${escapeHTML(title)}</h2>
      <p style="font-size: 0.85rem; color: #888;">Using simple localhost markup. See Formatting_Examples for help.</p>
      <textarea class="editor">${escapeHTML(page.content || '')}</textarea>
      <button type="button" class="edit-btn" id="save-page-btn">Save Changes</button>
      <button type="button" class="delete-btn" id="cancel-edit-btn">Cancel</button>
    </section>`;

    document.getElementById('save-page-btn')?.addEventListener('click', () => savePage(title));
    document.getElementById('cancel-edit-btn')?.addEventListener('click', () => showPage(title));
    document.querySelector('.editor')?.focus();
}

async function routeCurrentHash() {
    const raw = decodeURIComponent((window.location.hash || '').replace(/^#/, ''));
    if (['xml', 'rss', 'json'].includes(raw) && typeof window.switchSovereignView === 'function') {
        if (window.switchSovereignView(raw)) return;
        await showPage('Main_Page');
        return;
    }
    if (!raw || raw === 'main') await showPage('Main_Page');
    else if (raw === 'settings') await showSettings();
    else if (raw === 'about') await showAbout();
    else if (raw === 'recent') await showRecent();
    else if (raw === 'profile') await showProfile();
    else if (raw === 'Import_Data') await showPage('Import_Data');
    else if (raw === 'search' || raw === 'notfound') {
        if (document.getElementById('page-container')?.childElementCount === 0) {
            await showPage('Main_Page');
        }
    } else {
        await showPage(raw);
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    applyThemeFromStorage();
    setupAuth();
    updateConnectionStatus();
    updateStorageBar();

    await createExampleWikiPage();
    await ensureMainPage();
    await updatePageListSidebar();
    await generatePageButtonsFindView();
    restoreSidebarState();

    // Render initial route so page-container is never blank (less.html, deep links, etc.)
    await routeCurrentHash();

    window.addEventListener('online', updateConnectionStatus);
    window.addEventListener('offline', updateConnectionStatus);
    window.addEventListener('hashchange', routeCurrentHash);

    document.getElementById('menu-btn')?.addEventListener('click', toggleSidebar);

    const aiInput = document.getElementById('ai-input');
    if (aiInput) {
        aiInput.addEventListener('input', titleInputSidebar);
        aiInput.addEventListener('input', function () {
            const originalValue = this.value;
            const newValue = originalValue.replace(/\s+/g, '_');
            if (originalValue !== newValue) {
                const start = this.selectionStart;
                const end = this.selectionEnd;
                this.value = newValue;
                try {
                    if (typeof start === 'number' && typeof end === 'number') {
                        this.setSelectionRange(start, end);
                    }
                } catch (_) {}
            }
        });
        aiInput.addEventListener('paste', function () {
            setTimeout(() => {
                this.value = this.value.replace(/\s+/g, '_');
            }, 0);
        });
    }

    document.getElementById('filterInput-find')?.addEventListener('input', titleInputFindView);

    document.getElementById('ai-button')?.addEventListener('click', async () => {
        const inp = document.getElementById('ai-input');
        const findInp = document.getElementById('filterInput-find');
        const query = ((inp && inp.value.trim()) || (findInp && findInp.value.trim()) || '');
        if (query) {
            await answerAI(query);
        } else {
            await showPage('Main_Page');
        }
        if (inp) inp.value = '';
        if (findInp) findInp.value = '';
    });

    const searchHandler = (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            document.getElementById('ai-button')?.click();
        }
    };
    document.getElementById('ai-input')?.addEventListener('keydown', searchHandler);
    document.getElementById('filterInput-find')?.addEventListener('keydown', searchHandler);

    document.getElementById('create-page-btn')?.addEventListener('click', (e) => {
        e.preventDefault();
        createPage();
    });

    document.getElementById('main-content-wrapper')?.addEventListener('click', handleLinkClick);
    document.getElementById('sidebar')?.addEventListener('click', handleLinkClick);
    document.getElementById('find-view')?.addEventListener('click', handleLinkClick);

    document.getElementById('profile-link')?.addEventListener('click', (e) => {
        e.preventDefault();
        showProfile();
    });

    document.getElementById('page-container')?.addEventListener('click', handleSettingsAction);

    // Register Service Worker (root scope)
    if ('serviceWorker' in navigator) {
        const hadController = Boolean(navigator.serviceWorker.controller);
        const registerSW = () => {
            navigator.serviceWorker.register('./sw.js', { scope: './' })
                .then((reg) => {
                    console.log('✅ Service Worker registered. Scope:', reg.scope);
                })
                .catch((err) => {
                    console.error('❌ SW registration failed:', err);
                });
        };
        if (document.readyState === 'complete') registerSW();
        else window.addEventListener('load', registerSW);

        // Only reload when replacing an existing active SW, not on very first install
        if (hadController) {
            navigator.serviceWorker.addEventListener('controllerchange', () => {
                window.location.reload();
            }, { once: true });
        }
    }
});

document.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'import-file-input' && e.target.files && e.target.files[0]) {
        const reader = new FileReader();
        reader.onload = async (event) => {
            try {
                const data = JSON.parse(String(event.target.result || ''));
                const count = await mergeImportedPayload(data);
                alert(`Data imported successfully (${count} pages merged).`);
                window.location.reload();
            } catch (err) {
                alert(`Error importing backup: ${err.message}`);
            }
        };
        reader.readAsText(e.target.files[0]);
    }
});
