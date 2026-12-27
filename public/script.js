const API = '/api';
const $ = id => document.getElementById(id);

let token = localStorage.getItem('nexa_token');
let me = null;
let mode = 'movie';
let currentLang = 'en';
let ctx = { id: null, imdb: null, type: 'movie', season: 1, episode: 1, title: '', poster: '', provider: null, claimed: null, runtime: 0, details: null };
let LIVE_SOURCES = [];
let adShieldActive = false;

const ROWS = {
    movie: [
        { title: 'Trending', path: 'trending/movie/week' },
        { title: 'Action', path: 'discover/movie', q: { with_genres: 28 } },
        { title: 'Comedy', path: 'discover/movie', q: { with_genres: 35 } },
        { title: 'Sci-Fi & Fantasy', path: 'discover/movie', q: { with_genres: '878,14' } },
        { title: 'Horror', path: 'discover/movie', q: { with_genres: 27 } },
        { title: 'Drama', path: 'discover/movie', q: { with_genres: 18 } },
        { title: 'Animation', path: 'discover/movie', q: { with_genres: 16 } },
        { title: 'Coming Soon', path: 'movie/upcoming', q: {}, comingSoon: true }
    ],
    tv: [
        { title: 'Trending', path: 'trending/tv/week' },
        { title: 'Action & Adventure', path: 'discover/tv', q: { with_genres: 10759 } },
        { title: 'Comedy', path: 'discover/tv', q: { with_genres: 35 } },
        { title: 'Sci-Fi', path: 'discover/tv', q: { with_genres: 10765 } },
        { title: 'Crime', path: 'discover/tv', q: { with_genres: 80 } },
        { title: 'Animation', path: 'discover/tv', q: { with_genres: 16 } },
        { title: 'Documentary', path: 'discover/tv', q: { with_genres: 99 } }
    ]
};

/* ═══════════ STARFIELD GENERATOR ═══════════ */
function generateStarfield() {
    const container = $('starfield');
    if (!container) return;
    container.innerHTML = '';

    for (let i = 0; i < 120; i++) {
        const star = document.createElement('div');
        star.className = 'star' + (Math.random() > 0.7 ? ' bright' : '');
        star.style.left = Math.random() * 100 + '%';
        star.style.top = Math.random() * 100 + '%';
        star.style.animationDelay = Math.random() * 3 + 's';
        star.style.animationDuration = (2 + Math.random() * 3) + 's';
        container.appendChild(star);
    }

    for (let i = 0; i < 4; i++) {
        const shoot = document.createElement('div');
        shoot.className = 'shooting-star';
        shoot.style.left = Math.random() * 60 + '%';
        shoot.style.top = Math.random() * 40 + '%';
        shoot.style.animationDelay = (i * 4 + Math.random() * 3) + 's';
        shoot.style.animationDuration = (4 + Math.random() * 3) + 's';
        container.appendChild(shoot);
    }
}

/* ═══════════ TRANSPORT ═══════════ */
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

/* ═══════════ AUTH ═══════════ */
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
        $('l-error').textContent = err.data?.error === 'account_banned' ? 'Account suspended.' : 'Invalid credentials.';
    }
});

$('chk-minor').addEventListener('change', e => $('guardian-box').classList.toggle('hidden', !e.target.checked));

$('btn-accept-tos').addEventListener('click', async () => {
    const accepted = $('chk-tos').checked;
    const isMinor = $('chk-minor').checked;
    const guardianName = $('g-name').value.trim();
    if (!accepted) { $('tos-error').textContent = 'You must accept the terms.'; return; }
    if (isMinor && !guardianName) { $('tos-error').textContent = 'Guardian name required.'; return; }
    try {
        await apiCall('/consent', { method: 'POST', body: JSON.stringify({ accepted_tos: true, is_minor: isMinor, guardian_name: guardianName }) });
        await boot();
    } catch { $('tos-error').textContent = 'Failed to save consent.'; }
});

$('logout-btn').onclick = signOut;

function signOut() {
    token = null; me = null;
    localStorage.removeItem('nexa_token');
    $('app').classList.add('hidden');
    $('auth-layer').classList.remove('hidden');
    $('login-card').classList.remove('hidden');
    $('tos-card').classList.add('hidden');
    $('l-pass').value = '';
    closePlayer();
}

async function boot() {
    $('auth-layer').classList.add('hidden');
    $('app').classList.remove('hidden');
    $('user-display').textContent = me.username;
    $('owner-btn').classList.toggle('hidden', me.role !== 'owner');
    paintQuota();
    generateStarfield();
    $('changelog-modal').classList.remove('hidden');
    await loadHome();
}

function paintQuota() {
    const pill = $('quota-pill');
    if (me.role !== 'freemium') { pill.classList.add('hidden'); return; }
    pill.classList.remove('hidden');
    pill.textContent = `${me.quota_movies}/4 · ${me.quota_episodes}/20`;
}

/* ═══════════ HOME ═══════════ */
async function loadHome() {
    $('results-sec').classList.add('hidden');
    $('content-section').classList.remove('hidden');
    showSkeletons();
    await Promise.all([loadContinue(), loadRows(), loadHero()]);
}

function showSkeletons() {
    const grid = $('content-grid');
    grid.innerHTML = '';
    for (let i = 0; i < 3; i++) {
        const sec = document.createElement('section');
        sec.className = 'section';
        sec.innerHTML = `<div class="skeleton-text" style="width:120px;height:18px;margin-bottom:14px;"></div><div class="rail">${Array(7).fill('<div class="skeleton-card"><div class="skeleton-poster"></div><div class="skeleton-text"></div><div class="skeleton-text short"></div></div>').join('')}</div>`;
        grid.appendChild(sec);
    }
}

async function loadHero() {
    try {
        const data = await tmdb('movie/now_playing', { region: 'US' });
        const items = (data.results || []).filter(r => r.backdrop_path && r.overview);
        const pick = items[Math.floor(Math.random() * Math.min(items.length, 5))];
        if (!pick) { $('hero').classList.add('hidden'); return; }
        $('hero').classList.remove('hidden');
        $('hero-img').src = `https://image.tmdb.org/t/p/original${pick.backdrop_path}`;
        $('hero-title').textContent = pick.title || pick.name;
        $('hero-plot').textContent = pick.overview;
        $('hero-play').onclick = () => openDetail(pick, 'movie');
    } catch { $('hero').classList.add('hidden'); }
}

async function loadContinue() {
    let items = [];
    try {
        items = await apiCall('/history');
    } catch (err) {
        console.warn('History load failed:', err);
        $('continue-section').classList.add('hidden');
        return;
    }

    const sec = $('continue-section'), rail = $('continue-row');

    if (!items || !Array.isArray(items) || items.length === 0) {
        sec.classList.add('hidden');
        return;
    }

    sec.classList.remove('hidden');
    rail.innerHTML = '';

    items.forEach(h => {
        const posterUrl = h.poster_path
            ? `https://image.tmdb.org/t/p/w342${h.poster_path}`
            : 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><rect fill="%231a1a1e" width="200" height="300"/><text x="100" y="150" font-size="14" fill="%23555" text-anchor="middle">No Image</text></svg>';

        const progress = Math.min(Math.floor(Math.random() * 70) + 15, 90);
        const card = document.createElement('div');
        card.className = 'media-card';
        card.style.width = '130px';
        card.innerHTML = `
            ${h.type === 'tv' && h.season > 0 ? `<div class="card-badge">S${h.season} E${h.episode}</div>` : ''}
            <img src="${posterUrl}" alt="${esc(h.title || 'Unknown')}" loading="lazy">
            <div class="card-body">
                <h4>${esc(h.title || 'Unknown Title')}</h4>
                <div class="progress-track"><div class="progress-fill" style="width:${progress}%"></div></div>
            </div>`;
        card.onclick = () => resume(h);
        rail.appendChild(card);
    });
}

async function loadRows() {
    const host = $('content-grid');
    host.innerHTML = '';
    const today = new Date().toISOString().split('T')[0];

    for (const cfg of ROWS[mode]) {
        try {
            let data;

            if (cfg.comingSoon) {
                data = await tmdb('movie/upcoming', { region: 'US' });
            } else {
                data = await tmdb(cfg.path, {
                    sort_by: 'popularity.desc',
                    with_original_language: currentLang === 'hi' ? 'hi' : 'en',
                    ...cfg.q
                });
            }

            let items = (data.results || []).filter(r => r.poster_path).slice(0, 14);

            if (cfg.comingSoon) {
                items = items.filter(item => {
                    const releaseDate = item.release_date;
                    return releaseDate && releaseDate > today;
                });
            }

            if (!items.length) continue;

            const sec = document.createElement('section');
            sec.className = 'section';
            sec.innerHTML = `<h3 class="section-title">${cfg.title}</h3><div class="rail"></div>`;
            const rail = sec.querySelector('.rail');
            items.forEach(item => rail.appendChild(makeCard(item, mode, cfg.comingSoon)));
            host.appendChild(sec);
        } catch (err) {
            console.warn(`Row "${cfg.title}" failed:`, err);
        }
    }
}

function makeCard(item, type, isComingSoonSection = false) {
    const title = item.title || item.name;
    const year = (item.release_date || item.first_air_date || '').slice(0, 4);
    const rating = item.vote_average ? item.vote_average.toFixed(1) : '';

    const today = new Date().toISOString().split('T')[0];
    const releaseDate = item.release_date || item.first_air_date;
    const isActuallyComingSoon = releaseDate && releaseDate > today;

    const card = document.createElement('div');
    card.className = 'media-card';
    card.innerHTML = `
        ${isActuallyComingSoon ? '<div class="coming-badge">Coming Soon</div>' : ''}
        <img loading="lazy" src="https://image.tmdb.org/t/p/w342${item.poster_path}" alt="${esc(title)}">
        <div class="card-body">
            <h4>${esc(title)}</h4>
            <span>${year}${rating ? ' · ' + rating : ''}</span>
        </div>`;
    card.onclick = () => openDetail(item, type);
    return card;
}

function esc(s = '') { return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

/* ═══════════ SEARCH ═══════════ */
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
            if (!grid.children.length) grid.innerHTML = '<p style="color:var(--text-muted);padding:20px;">No results found.</p>';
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

/* ═══════════ DETAIL SCREEN ═══════════ */
async function openDetail(item, type, seed = {}) {
    try {
        const details = await tmdb(`${type}/${item.id}`, { append_to_response: 'external_ids,credits,videos' });

        ctx = {
            id: item.id,
            imdb: details.external_ids?.imdb_id || null,
            type,
            season: seed.season || 1,
            episode: seed.episode || 1,
            title: details.title || details.name,
            poster: details.poster_path,
            provider: null,
            claimed: null,
            runtime: details.runtime || (details.episode_run_time?.[0] || 0),
            details: details
        };

        $('detail-title').textContent = ctx.title;
        $('detail-desc').textContent = details.overview || 'No description available.';

        const backdrop = details.backdrop_path
            ? `https://image.tmdb.org/t/p/original${details.backdrop_path}`
            : (details.poster_path ? `https://image.tmdb.org/t/p/original${details.poster_path}` : '');
        $('detail-bg').src = backdrop;

        const metaRow = $('detail-meta');
        metaRow.innerHTML = '';
        const facts = [];
        const yr = (details.release_date || details.first_air_date || '').slice(0, 4);
        if (yr) facts.push({ text: yr, cls: '' });
        if (details.vote_average) facts.push({ text: `${details.vote_average.toFixed(1)} / 10`, cls: 'meta-rating' });
        if (type === 'movie' && details.runtime) facts.push({ text: `${details.runtime} min`, cls: '' });
        if (type === 'tv' && details.number_of_seasons) facts.push({ text: `${details.number_of_seasons} Season${details.number_of_seasons > 1 ? 's' : ''}`, cls: '' });
        (details.genres || []).slice(0, 3).forEach(g => facts.push({ text: g.name, cls: '' }));
        facts.forEach(f => {
            const span = document.createElement('span');
            span.textContent = f.text;
            if (f.cls) span.className = f.cls;
            metaRow.appendChild(span);
        });

        const castRow = $('detail-cast');
        castRow.innerHTML = '';
        const cast = (details.credits?.cast || []).slice(0, 6);
        cast.forEach(actor => {
            const div = document.createElement('div');
            div.className = 'detail-cast-item';
            div.innerHTML = `
                <img src="${actor.profile_path ? 'https://image.tmdb.org/t/p/w92' + actor.profile_path : 'data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 52 52%22><rect fill=%22%23222%22 width=%2252%22 height=%2252%22/><text x=%2226%22 y=%2234%22 font-size=%2216%22 fill=%22%23555%22 text-anchor=%22middle%22>?</text></svg>'}" alt="${esc(actor.name)}">
                <span>${esc(actor.name)}</span>`;
            castRow.appendChild(div);
        });

        const trailer = (details.videos?.results || []).find(v => v.type === 'Trailer' && v.site === 'YouTube');
        if (trailer) {
            $('detail-trailer').classList.remove('hidden');
            $('detail-trailer').onclick = () => window.open(`https://youtube.com/watch?v=${trailer.key}`, '_blank');
        } else {
            $('detail-trailer').classList.add('hidden');
        }

        $('detail-play').onclick = () => startPlayback(seed);

        $('detail-modal').classList.remove('hidden');
        document.body.style.overflow = 'hidden';

    } catch (err) {
        console.error('Failed to open detail:', err);
    }
}

/* ═══════════ PLAYBACK ═══════════ */
async function startPlayback(seed = {}) {
    $('detail-modal').classList.add('hidden');
    showLoadingScreen();
    adShieldActive = true;

    const details = ctx.details;

    try {
        $('p-title').textContent = ctx.title;
        $('p-meta').innerHTML = '';
        $('p-cast').innerHTML = '';
        $('p-iframe').src = '';
        $('p-loading').classList.remove('hidden');
        $('ep-sec').classList.add('hidden');

        const facts = [];
        const yr = (details.release_date || details.first_air_date || '').slice(0, 4);
        if (yr) facts.push(yr);
        if (details.vote_average) facts.push(details.vote_average.toFixed(1));
        if (ctx.type === 'movie' && details.runtime) facts.push(`${details.runtime} min`);
        if (ctx.type === 'tv' && details.number_of_seasons) facts.push(`${details.number_of_seasons} Season${details.number_of_seasons > 1 ? 's' : ''}`);
        facts.forEach(f => {
            const span = document.createElement('span');
            span.textContent = f;
            $('p-meta').appendChild(span);
        });

        const cast = (details.credits?.cast || []).slice(0, 5);
        cast.forEach(actor => {
            const div = document.createElement('div');
            div.className = 'cast-item';
            div.innerHTML = `
                <img src="${actor.profile_path ? 'https://image.tmdb.org/t/p/w92' + actor.profile_path : ''}" alt="${esc(actor.name)}">
                <span>${esc(actor.name)}</span>`;
            $('p-cast').appendChild(div);
        });

        $('player-modal').classList.remove('hidden');

        await resolveSources();

        if (ctx.type === 'tv') {
            await paintSeasons(details.seasons || []);
        } else {
            await play();
        }

        setTimeout(() => hideLoadingScreen(), 600);

    } catch (err) {
        hideLoadingScreen();
        console.error('Playback failed:', err);
    }
}

/* ═══════════ LOADING SCREEN ═══════════ */
function showLoadingScreen() {
    const screen = document.createElement('div');
    screen.className = 'loading-screen';
    screen.id = 'loading-screen';
    screen.innerHTML = `
        <div class="loading-logo">N</div>
        <span>Preparing your stream</span>
    `;
    document.body.appendChild(screen);
}

function hideLoadingScreen() {
    const screen = $('loading-screen');
    if (screen) {
        screen.style.opacity = '0';
        screen.style.transition = 'opacity 0.4s ease';
        setTimeout(() => screen.remove(), 400);
    }
}

/* ═══════════ SOURCE RESOLUTION ═══════════ */
async function resolveSources() {
    $('p-sources').innerHTML = '<span style="color:var(--text-muted)">Finding sources</span>';
    try {
        const params = new URLSearchParams({ tmdbId: ctx.id, type: ctx.type, season: ctx.season, episode: ctx.episode });
        const res = await fetch(`${API}/stream?${params}`);
        const data = await res.json();
        if (!res.ok || !data.sources || data.sources.length === 0) {
            $('p-sources').innerHTML = '<span style="color:var(--danger)">No sources available</span>';
            LIVE_SOURCES = [];
            return;
        }
        LIVE_SOURCES = data.sources;
        ctx.provider = LIVE_SOURCES[0].id;
        paintSources();
    } catch (err) {
        console.error('Source resolution failed:', err);
        $('p-sources').innerHTML = '<span style="color:var(--danger)">Failed to resolve sources</span>';
        LIVE_SOURCES = [];
    }
}

function paintSources() {
    const host = $('p-sources');
    host.innerHTML = '';
    if (LIVE_SOURCES.length === 0) {
        host.innerHTML = '<span style="color:var(--danger)">No sources available</span>';
        return;
    }
    LIVE_SOURCES.forEach(source => {
        const b = document.createElement('button');
        b.className = 'chip' + (source.id === ctx.provider ? ' on' : '');
        b.textContent = source.name;
        b.onclick = () => { ctx.provider = source.id; paintSources(); mountFrame(); };
        host.appendChild(b);
    });
}

/* ═══════════ PLAYER ═══════════ */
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
            b.innerHTML = `<b>E${ep.episode_number}</b>${esc(ep.name || 'Episode ' + ep.episode_number)}`;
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
            alert(err.data?.message || 'Playback limit reached.');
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
        $('p-sources').innerHTML = '<span style="color:var(--danger)">Source unavailable</span>';
        return;
    }

    // Show the ad shield when a new source loads
    const shield = $('ad-shield');
    shield.classList.remove('removed');
    shield.querySelector('span').textContent = 'Click to start playback';

    // The shield absorbs the first click (which is usually the ad trigger)
    shield.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        shield.classList.add('removed');
        iframe.focus();
    };

    iframe.onload = () => {
        $('p-loading').classList.add('hidden');
        showFakeChrome();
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
        }).then(() => loadContinue()).catch(err => console.warn('History save failed:', err));
    };

    iframe.src = source.url;
    setTimeout(() => $('p-loading').classList.add('hidden'), 8000);
}

function showFakeChrome() {
    const chrome = $('fake-controls');
    chrome.classList.add('visible');
    setTimeout(() => chrome.classList.remove('visible'), 3000);
}

async function resume(h) {
    try {
        const details = await tmdb(`${h.type}/${h.tmdb_id}`);
        await openDetail(details, h.type, { season: h.season, episode: h.episode });
    } catch (err) { console.error('Resume failed:', err); }
}

function closePlayer() {
    adShieldActive = false;
    $('player-modal').classList.add('hidden');
    $('p-iframe').src = '';
    $('ad-shield').classList.add('removed');
    document.body.style.overflow = '';
}
$('close-player').onclick = closePlayer;
$('player-modal').onclick = e => { if (e.target === $('player-modal')) closePlayer(); };

/* ═══════════ DETAIL CLOSE ═══════════ */
$('close-detail').onclick = () => {
    $('detail-modal').classList.add('hidden');
    document.body.style.overflow = '';
};
$('detail-modal').onclick = e => {
    if (e.target === $('detail-modal')) {
        $('detail-modal').classList.add('hidden');
        document.body.style.overflow = '';
    }
};

/* ═══════════ SETTINGS ═══════════ */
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
        msg.style.color = 'var(--danger)'; msg.textContent = err.data?.error === 'incorrect_current_password' ? 'Current password incorrect.' : 'Failed to update.';
    }
};

/* ═══════════ ABOUT ═══════════ */
function showAbout() { $('about-modal').classList.remove('hidden'); }
$('close-about').onclick = () => $('about-modal').classList.add('hidden');
$('about-modal').onclick = e => { if (e.target === $('about-modal')) $('about-modal').classList.add('hidden'); };

/* ═══════════ CHANGELOG ═══════════ */
$('close-changelog').onclick = () => $('changelog-modal').classList.add('hidden');
$('btn-close-changelog').onclick = () => $('changelog-modal').classList.add('hidden');

/* ═══════════ OWNER PANEL ═══════════ */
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
    } catch (err) { alert(err.data?.error === 'username_taken' ? 'Username taken.' : 'Failed.'); }
};

async function loadDashboard() {
    try {
        const data = await apiCall('/admin?data=dashboard');
        $('stat-users').textContent = data.users.length;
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
                    ${u.is_minor ? 'Minor account<br>' : ''}
                    Joined ${new Date(u.created_at).toLocaleDateString()}
                </div>
                <div class="user-card-actions">
                    ${u.role !== 'owner' ? `
                        ${u.role === 'banned'
                            ? `<button class="action-btn" onclick="adminAction('update_role',${u.id},'freemium')">Unban</button>`
                            : `<button class="action-btn danger" onclick="adminAction('update_role',${u.id},'banned')">Ban</button>`}
                        <button class="action-btn" onclick="adminAction('update_role',${u.id},'${u.role === 'premium' ? 'freemium' : 'premium'}')">${u.role === 'premium' ? 'Downgrade' : 'Premium'}</button>
                        <button class="action-btn danger" onclick="adminAction('delete_user',${u.id})">Delete</button>
                    ` : '<span style="font-size:0.75rem;color:var(--accent)">Admin</span>'}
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
        `).join('') || '<p style="color:var(--text-muted);padding:10px;">No activity.</p>';
    } catch (err) { console.error('Dashboard failed:', err); }
}

/* ═══════════ ADMIN ACTIONS ═══════════ */
window.adminAction = async function(action, target_id, role = null) {
    if (action === 'delete_user' && !confirm('Delete this account permanently?')) return;

    try {
        const res = await apiCall('/admin', {
            method: 'POST',
            body: JSON.stringify({ action, target_id, role })
        });
        if (action === 'delete_user' && res.deleted) {
            console.log(`Deleted: ${res.deleted}`);
        }
    } catch (err) {
        console.error('Admin action failed:', err);
        alert(`Action failed: ${err.data?.message || err.message}`);
        return;
    }

    await loadDashboard();
};

/* ═══════════ TABS ═══════════ */
document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.onclick = () => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(c => c.classList.add('hidden'));
        btn.classList.add('active');
        const tabEl = $(`tab-${btn.dataset.tab}`);
        if (tabEl) tabEl.classList.remove('hidden');
    };
});

/* ═══════════ KEYBOARD ═══════════ */
addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!$('player-modal').classList.contains('hidden')) closePlayer();
    else if (!$('detail-modal').classList.contains('hidden')) {
        $('detail-modal').classList.add('hidden');
        document.body.style.overflow = '';
    }
    else if (!$('owner-modal').classList.contains('hidden')) $('owner-modal').classList.add('hidden');
    else if (!$('settings-modal').classList.contains('hidden')) $('settings-modal').classList.add('hidden');
    else if (!$('about-modal').classList.contains('hidden')) $('about-modal').classList.add('hidden');
    else if (!$('changelog-modal').classList.contains('hidden')) $('changelog-modal').classList.add('hidden');
});

/* ═══════════ GLOBAL POPUP BLOCKER ═══════════ */
const originalOpen = window.open;
window.open = function(...args) {
    console.warn('[NEXA] Blocked popup attempt:', args[0]);
    return null;
};

addEventListener('beforeunload', (e) => {
    if (adShieldActive) {
        e.preventDefault();
        e.returnValue = '';
    }
});

/* ═══════════ INIT ═══════════ */
if (token) {
    apiCall('/me').then(userData => { me = userData; boot(); }).catch(signOut);
}
