const API = '/api';
const $ = id => document.getElementById(id);

let token = localStorage.getItem('nexa_token');
let me = null;
let mode = 'movie';
let currentLang = 'en';
let ctx = { id: null, imdb: null, type: 'movie', season: 1, episode: 1, title: '', poster: '', provider: null, claimed: null };
let LIVE_SOURCES = [];

const ROWS = {
    movie: [
        { title: 'Trending Now', path: 'trending/movie/week' },
        { title: 'Adrenaline', path: 'discover/movie', q: { with_genres: 28 } },
        { title: 'Magic & Myth', path: 'discover/movie', q: { with_genres: 14 } },
        { title: 'Laugh Track', path: 'discover/movie', q: { with_genres: 35 } },
        { title: 'Mind Benders', path: 'discover/movie', q: { with_genres: '878,9648' } },
        { title: 'After Dark', path: 'discover/movie', q: { with_genres: 27 } },
        { title: 'Family Night', path: 'discover/movie', q: { with_genres: '10751,16' } },
        { title: 'Slow Burn', path: 'discover/movie', q: { with_genres: '18,10749' } }
    ],
    tv: [
        { title: 'Binge-Worthy', path: 'trending/tv/week' },
        { title: 'Action & Adventure', path: 'discover/tv', q: { with_genres: 10759 } },
        { title: 'Otherworldly', path: 'discover/tv', q: { with_genres: 10765 } },
        { title: 'Sitcom Comfort', path: 'discover/tv', q: { with_genres: 35 } },
        { title: 'Crime Files', path: 'discover/tv', q: { with_genres: 80 } },
        { title: 'Animated', path: 'discover/tv', q: { with_genres: 16 } },
        { title: 'True Stories', path: 'discover/tv', q: { with_genres: 99 } }
    ]
};

/* ---------- TRANSPORT ---------- */
async function apiCall(path, opts = {}) {
    const res = await fetch(API + path, {
        ...opts,
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(opts.headers || {})
        }
    });
    if (res.status === 401) { signOut(); throw new Error('unauthorized'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.message || data.error || 'failed'), { data });
    return data;
}

async function tmdb(path, params = {}) {
    const qs = new URLSearchParams({ path, language: currentLang === 'hi' ? 'hi-IN' : 'en-US', ...params });
    const res = await fetch(`${API}/tmdb?${qs}`);
    return res.json();
}

/* ---------- AUTH FLOW ---------- */
$('login-form').addEventListener('submit', async e => {
    e.preventDefault();
    $('l-error').textContent = '';
    try {
        const data = await apiCall('/login', {
            method: 'POST',
            body: JSON.stringify({ username: $('l-user').value.trim(), password: $('l-pass').value })
        });
        token = data.token;
        localStorage.setItem('nexa_token', token);
        me = data.user;
        if (me.needs_tos) {
            $('login-card').classList.add('hidden');
            $('tos-card').classList.remove('hidden');
        } else {
            await boot();
        }
    } catch (err) {
        $('l-error').textContent = err.data?.error === 'account_banned' ? 'Account suspended.' : 'Wrong username or password.';
    }
});

$('chk-minor').addEventListener('change', e => $('guardian-box').classList.toggle('hidden', !e.target.checked));

$('btn-accept-tos').addEventListener('click', async () => {
    const accepted = $('chk-tos').checked;
    const isMinor = $('chk-minor').checked;
    const guardianName = $('g-name').value.trim();
    if (!accepted) { $('tos-error').textContent = 'You must accept the Terms of Service.'; return; }
    if (isMinor && !guardianName) { $('tos-error').textContent = 'Guardian name is required for minors.'; return; }
    try {
        await apiCall('/consent', { method: 'POST', body: JSON.stringify({ accepted_tos: true, is_minor: isMinor, guardian_name: guardianName }) });
        await boot();
    } catch { $('tos-error').textContent = 'Failed to save consent.'; }
});

$('btn-close-instructions').addEventListener('click', enterApp);
$('logout-btn').onclick = signOut;

function signOut() {
    token = null; me = null;
    localStorage.removeItem('nexa_token');
    $('app').classList.add('hidden');
    $('auth-layer').classList.remove('hidden');
    $('login-card').classList.remove('hidden');
    $('tos-card').classList.add('hidden');
    $('instructions-card').classList.add('hidden');
    $('l-pass').value = '';
    closeDetail();
}

async function boot() {
    $('login-card').classList.add('hidden');
    $('tos-card').classList.add('hidden');
    $('instructions-card').classList.add('hidden');
    $('auth-layer').classList.add('hidden');
    $('app').classList.remove('hidden');
    $('user-display').textContent = me.username;
    $('owner-btn').classList.toggle('hidden', me.role !== 'owner');
    paintQuota();
    $('changelog-modal').classList.remove('hidden');
    await loadHome();
}

function enterApp() {
    $('instructions-card').classList.add('hidden');
    $('auth-layer').classList.add('hidden');
    $('app').classList.remove('hidden');
}

function paintQuota() {
    const pill = $('quota-pill');
    if (me.role !== 'freemium') { pill.classList.add('hidden'); return; }
    pill.classList.remove('hidden');
    pill.textContent = `${me.quota_movies}/4 · ${me.quota_episodes}/20`;
}

/* ---------- HOME ---------- */
async function loadHome() {
    $('results-sec').classList.add('hidden');
    $('content-section').classList.remove('hidden');
    await Promise.all([loadContinue(), loadRows(), loadHero()]);
}

async function loadHero() {
    try {
        const data = await tmdb(`trending/${mode}/week`);
        const pick = (data.results || []).find(r => r.backdrop_path && r.overview);
        if (!pick) { $('hero').classList.add('hidden'); return; }
        $('hero').classList.remove('hidden');
        $('hero-img').src = `https://image.tmdb.org/t/p/original${pick.backdrop_path}`;
        $('hero-title').textContent = pick.title || pick.name;
        $('hero-plot').textContent = pick.overview;
        $('hero-play').onclick = () => openDetail(pick, mode);
    } catch { $('hero').classList.add('hidden'); }
}

async function loadContinue() {
    let items = [];
    try { items = await apiCall('/history'); } catch {}
    const sec = $('continue-section'), rail = $('continue-row');
    if (!items.length) { sec.classList.add('hidden'); return; }
    sec.classList.remove('hidden');
    rail.innerHTML = '';
    items.forEach(h => {
        const card = document.createElement('div');
        card.className = 'media-card';
        card.innerHTML = `
            ${h.type === 'tv' ? `<div class="card-badge">S${h.season} E${h.episode}</div>` : ''}
            <img src="https://image.tmdb.org/t/p/w342${h.poster_path}" alt="${esc(h.title)}">
            <div class="card-body"><h4>${esc(h.title)}</h4><span>${h.type === 'tv' ? 'Series' : 'Film'}</span></div>`;
        card.onclick = () => resume(h);
        rail.appendChild(card);
    });
}

async function loadRows() {
    const host = $('content-grid');
    host.innerHTML = '';
    for (const cfg of ROWS[mode]) {
        try {
            const data = await tmdb(cfg.path, {
                sort_by: 'popularity.desc',
                with_original_language: currentLang === 'hi' ? 'hi' : 'en',
                ...cfg.q
            });
            const items = (data.results || []).filter(r => r.poster_path).slice(0, 14);
            if (!items.length) continue;
            const sec = document.createElement('section');
            sec.className = 'row-block';
            sec.innerHTML = `<h3 class="section-title">${cfg.title}</h3><div class="rail"></div>`;
            const rail = sec.querySelector('.rail');
            items.forEach(item => rail.appendChild(makeCard(item, mode)));
            host.appendChild(sec);
        } catch (err) { console.warn(`Row "${cfg.title}" failed:`, err); }
    }
}

function makeCard(item, type) {
    const title = item.title || item.name;
    const year = (item.release_date || item.first_air_date || '').slice(0, 4);
    const rating = item.vote_average ? item.vote_average.toFixed(1) : '';
    const card = document.createElement('div');
    card.className = 'media-card';
    card.innerHTML = `
        <img loading="lazy" src="https://image.tmdb.org/t/p/w342${item.poster_path}" alt="${esc(title)}">
        <div class="card-body">
            <h4>${esc(title)}</h4>
            <span>${year}${rating ? ' · ★' + rating : ''}</span>
        </div>`;
    card.onclick = () => openDetail(item, type);
    return card;
}

function esc(s = '') { return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

/* ---------- SEARCH ---------- */
let searchTimer;
$('search').addEventListener('input', e => {
    clearTimeout(searchTimer);
    const q = e.target.value.trim();
    if (!q) { loadHome(); return; }
    searchTimer = setTimeout(async () => {
        try {
            const data = await tmdb(`search/${mode}`, { query: q });
            $('hero').classList.add('hidden');
            $('continue-section').classList.add('hidden');
            $('content-section').classList.add('hidden');
            $('results-sec').classList.remove('hidden');
            const grid = $('results');
            grid.innerHTML = '';
            (data.results || []).filter(r => r.poster_path).forEach(r => grid.appendChild(makeCard(r, mode)));
            if (!grid.children.length) grid.innerHTML = '<p style="color:var(--dim);padding:20px;">Nothing matched.</p>';
        } catch (err) { console.error('Search failed:', err); }
    }, 320);
});

document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.onclick = () => {
        document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        mode = btn.dataset.type;
        $('search').value = '';
        loadHome();
    };
});

/* ---------- DYNAMIC SOURCE RESOLUTION ---------- */
async function resolveSources() {
    $('p-sources').innerHTML = '<span style="color:var(--dim)">Finding live sources...</span>';
    try {
        const params = new URLSearchParams({
            tmdbId: ctx.id,
            type: ctx.type,
            season: ctx.season,
            episode: ctx.episode
        });
        const res = await fetch(`${API}/stream?${params}`);
        const data = await res.json();
        if (!res.ok || !data.sources || data.sources.length === 0) {
            $('p-sources').innerHTML = '<span style="color:var(--danger)">No sources found. Try again later.</span>';
            LIVE_SOURCES = [];
            return;
        }
        LIVE_SOURCES = data.sources;
        ctx.provider = LIVE_SOURCES[0].id;
        paintSources();
    } catch (err) {
        console.error('Source resolution failed:', err);
        $('p-sources').innerHTML = '<span style="color:var(--danger)">Failed to resolve sources.</span>';
        LIVE_SOURCES = [];
    }
}

function paintSources() {
    const host = $('p-sources');
    host.innerHTML = '';
    if (LIVE_SOURCES.length === 0) {
        host.innerHTML = '<span style="color:var(--danger)">No sources available.</span>';
        return;
    }
    LIVE_SOURCES.forEach(source => {
        const b = document.createElement('button');
        b.className = 'chip' + (source.id === ctx.provider ? ' on' : '');
        b.textContent = source.name;
        b.onclick = () => {
            ctx.provider = source.id;
            paintSources();
            mountFrame();
        };
        host.appendChild(b);
    });
}

/* ---------- PLAYER ---------- */
async function openDetail(item, type, seed = {}) {
    try {
        const details = await tmdb(`${type}/${item.id}`, { append_to_response: 'external_ids' });
        ctx = {
            id: item.id,
            imdb: details.external_ids?.imdb_id || null,
            type,
            season: seed.season || 1,
            episode: seed.episode || 1,
            title: details.title || details.name,
            poster: details.poster_path,
            provider: null,
            claimed: null
        };

        $('p-title').textContent = ctx.title;
        $('p-meta').innerHTML = '';
        const facts = [];
        const yr = (details.release_date || details.first_air_date || '').slice(0, 4);
        if (yr) facts.push(yr);
        if (details.vote_average) facts.push(`★ ${details.vote_average.toFixed(1)}`);
        if (type === 'movie' && details.runtime) facts.push(`${details.runtime} min`);
        if (type === 'tv' && details.number_of_seasons) facts.push(`${details.number_of_seasons} seasons`);
        (details.genres || []).slice(0, 3).forEach(g => facts.push(g.name));
        facts.forEach(f => {
            const span = document.createElement('span');
            span.textContent = f;
            $('p-meta').appendChild(span);
        });

        $('p-iframe').src = '';
        $('p-loading').classList.remove('hidden');
        $('ep-sec').classList.add('hidden');
        $('player-modal').classList.remove('hidden');
        document.body.style.overflow = 'hidden';

        await resolveSources();
        if (type === 'tv') await paintSeasons(details.seasons || []);
        else await play();
    } catch (err) { console.error('Failed to open detail:', err); alert('Failed to load details.'); }
}

async function paintSeasons(seasons) {
    const tabs = $('season-tabs');
    tabs.innerHTML = '';
    const real = seasons.filter(s => s.season_number > 0);
    real.forEach(s => {
        const b = document.createElement('button');
        b.className = 'chip' + (s.season_number === ctx.season ? ' on' : '');
        b.textContent = `Season ${s.season_number}`;
        b.onclick = () => { ctx.season = s.season_number; ctx.episode = 1; ctx.claimed = null; paintSeasons(seasons); };
        tabs.appendChild(b);
    });
    $('ep-sec').classList.remove('hidden');
    try {
        const data = await tmdb(`tv/${ctx.id}/season/${ctx.season}`);
        const list = $('ep-list');
        list.innerHTML = '';
        (data.episodes || []).forEach(ep => {
            const b = document.createElement('button');
            b.className = 'ep' + (ep.episode_number === ctx.episode ? ' on' : '');
            b.innerHTML = `<b>S${ctx.season} E${ep.episode_number}</b>${esc(ep.name || 'Episode ' + ep.episode_number)}`;
            b.onclick = () => { ctx.episode = ep.episode_number; ctx.claimed = null; paintSeasons(seasons); play(); };
            list.appendChild(b);
        });
    } catch (err) { console.error('Failed to load episodes:', err); }
    await play();
}

async function play() {
    const kind = ctx.type === 'movie' ? 'movie' : 'episode';
    const key = kind === 'movie' ? `m:${ctx.id}` : `e:${ctx.id}:${ctx.season}:${ctx.episode}`;

    if (ctx.claimed !== key) {
        try {
            await apiCall('/limits', {
                method: 'POST',
                body: JSON.stringify({ kind, tmdbId: ctx.id, season: ctx.season, episode: ctx.episode })
            });
            ctx.claimed = key;
            const freshMe = await apiCall('/me');
            me = { ...me, ...freshMe };
            paintQuota();
        } catch (err) {
            $('p-loading').classList.add('hidden');
            $('p-iframe').src = '';
            alert(err.data?.message || 'Playback blocked by quota limits.');
            return;
        }
    }

    mountFrame();
}

function mountFrame() {
    $('p-loading').classList.remove('hidden');
    const iframe = $('p-iframe');
    iframe.src = '';

    const source = LIVE_SOURCES.find(s => s.id === ctx.provider);
    if (!source || !source.url) {
        $('p-loading').classList.add('hidden');
        $('p-sources').innerHTML = '<span style="color:var(--danger)">Source URL missing. Try another.</span>';
        return;
    }

    // Save history ONLY after iframe loads successfully
    iframe.onload = () => {
        $('p-loading').classList.add('hidden');
        apiCall('/history', {
            method: 'POST',
            body: JSON.stringify({
                tmdbId: ctx.id,
                type: ctx.type,
                title: ctx.title,
                poster_path: ctx.poster,
                season: ctx.type === 'tv' ? ctx.season : 0,
                episode: ctx.type === 'tv' ? ctx.episode : 0,
                provider: ctx.provider
            })
        }).then(loadContinue).catch(() => {});
    };

    iframe.src = source.url;
    setTimeout(() => $('p-loading').classList.add('hidden'), 8000);
}

async function resume(h) {
    try {
        const details = await tmdb(`${h.type}/${h.tmdb_id}`);
        await openDetail(details, h.type, { season: h.season, episode: h.episode });
    } catch (err) { console.error('Resume failed:', err); }
}

function closeDetail() {
    $('player-modal').classList.add('hidden');
    $('p-iframe').src = '';
    document.body.style.overflow = '';
}
$('close-player').onclick = closeDetail;
$('player-modal').onclick = e => { if (e.target === $('player-modal')) closeDetail(); };

/* ---------- SETTINGS ---------- */
$('settings-btn').onclick = () => {
    $('settings-modal').classList.remove('hidden');
    $('settings-msg').textContent = '';
    $('set-current-pass').value = '';
    $('set-new-pass').value = '';
};
$('close-settings').onclick = () => $('settings-modal').classList.add('hidden');
$('settings-modal').onclick = e => { if (e.target === $('settings-modal')) $('settings-modal').classList.add('hidden'); };

$('btn-change-pass').onclick = async () => {
    const msg = $('settings-msg');
    const curr = $('set-current-pass').value;
    const next = $('set-new-pass').value;
    if (!curr || !next) { msg.style.color = 'var(--danger)'; msg.textContent = 'Fill both fields.'; return; }
    try {
        const res = await apiCall('/settings', { method: 'POST', body: JSON.stringify({ action: 'change_password', current_password: curr, new_password: next }) });
        msg.style.color = 'var(--success)'; msg.textContent = res.message;
        $('set-current-pass').value = ''; $('set-new-pass').value = '';
    } catch (err) {
        msg.style.color = 'var(--danger)'; msg.textContent = err.data?.error === 'incorrect_current_password' ? 'Current password is wrong.' : 'Failed to update.';
    }
};

/* ---------- CHANGELOG ---------- */
$('btn-close-changelog').onclick = () => $('changelog-modal').classList.add('hidden');

/* ---------- OWNER CONSOLE ---------- */
$('owner-btn').onclick = () => { $('owner-modal').classList.remove('hidden'); loadDashboard(); };
$('close-owner').onclick = () => $('owner-modal').classList.add('hidden');
$('owner-modal').onclick = e => { if (e.target === $('owner-modal')) $('owner-modal').classList.add('hidden'); };

$('btn-create-user').onclick = async () => {
    const username = $('new-user').value.trim();
    const password = $('new-pass').value;
    const role = $('new-role').value;
    if (!username || !password) { alert('Username and password required.'); return; }
    try {
        await apiCall('/admin', { method: 'POST', body: JSON.stringify({ action: 'create_user', target_username: username, password, role }) });
        $('new-user').value = ''; $('new-pass').value = '';
        await loadDashboard();
    } catch (err) { alert(err.data?.error === 'username_taken' ? 'Username already exists.' : 'Failed to create user.'); }
};

async function loadDashboard() {
    try {
        const data = await apiCall('/admin?data=dashboard');
        $('stat-users').textContent = data.users.length;
        $('stat-minors').textContent = data.users.filter(u => u.is_minor).length;
        $('stat-banned').textContent = data.users.filter(u => u.role === 'banned').length;

        const userList = $('user-list');
        userList.innerHTML = '';
        data.users.forEach(u => {
            const card = document.createElement('div');
            card.className = 'user-card';
            card.innerHTML = `
                <div class="user-card-header">
                    <span class="user-card-name">${esc(u.username)}</span>
                    <span class="badge ${u.role}">${u.role}</span>
                </div>
                <div class="user-card-meta">
                    ${u.is_minor ? '🛡️ Minor Account<br>' : ''}
                    Quota: ${u.quota_movies}/4 movies · ${u.quota_episodes}/20 eps<br>
                    Joined: ${new Date(u.created_at).toLocaleDateString()}
                </div>
                <div class="user-card-actions">
                    ${u.role !== 'owner' ? `
                        ${u.role === 'banned'
                            ? `<button class="action-btn success" onclick="adminAction('update_role', ${u.id}, 'freemium')">✅ Unban</button>`
                            : `<button class="action-btn danger" onclick="adminAction('update_role', ${u.id}, 'banned')">🚫 Ban</button>`}
                        <button class="action-btn" onclick="adminAction('update_role', ${u.id}, '${u.role === 'premium' ? 'freemium' : 'premium'}')">${u.role === 'premium' ? '📺 Downgrade' : '⭐ Premium'}</button>
                        <button class="action-btn" onclick="adminAction('reset_quota', ${u.id})">🔄 Reset Quota</button>
                        <button class="action-btn danger" onclick="adminAction('delete_user', ${u.id})">🗑️ Delete Forever</button>
                    ` : '<span style="font-size:0.75rem;color:gold">👑 System Admin</span>'}
                </div>`;
            userList.appendChild(card);
        });

        const auditList = $('audit-list');
        auditList.innerHTML = data.logs.map(log => `
            <div class="log-entry">
                <span class="log-time">${new Date(log.created_at).toLocaleTimeString()}</span>
                <span class="log-action">${log.action}</span>
                <span>${log.details ? JSON.stringify(log.details) : ''}</span>
            </div>
        `).join('') || '<p style="color:var(--dim);padding:10px;">No activity yet.</p>';
    } catch (err) { console.error('Dashboard load failed:', err); }
}

window.adminAction = async function(action, target_id, role = null) {
    if (action === 'delete_user') {
        if (!confirm('Permanently delete this account? This cannot be undone.')) return;
    }
    await apiCall('/admin', { method: 'POST', body: JSON.stringify({ action, target_id, role }) });
    await loadDashboard();
};

/* ---------- TABS ---------- */
document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.onclick = () => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(c => c.classList.add('hidden'));
        btn.classList.add('active');
        const tabEl = $(`tab-${btn.dataset.tab}`);
        if (tabEl) tabEl.classList.remove('hidden');
    };
});

/* ---------- MISC ---------- */
addEventListener('scroll', () => { const nav = $('nav'); if (nav) nav.classList.toggle('solid', scrollY > 40); });
addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!$('player-modal').classList.contains('hidden')) closeDetail();
    else if (!$('owner-modal').classList.contains('hidden')) $('owner-modal').classList.add('hidden');
    else if (!$('settings-modal').classList.contains('hidden')) $('settings-modal').classList.add('hidden');
    else if (!$('changelog-modal').classList.contains('hidden')) $('changelog-modal').classList.add('hidden');
});

if (token) {
    apiCall('/me').then(userData => { me = userData; boot(); }).catch(signOut);
}
