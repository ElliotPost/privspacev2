// Hybrid Stream Resolver
// Phase 1: Hit aggregator sites that already track live providers
// Phase 2: DNS probe as fallback

const AGGREGATORS = [
    { id: 'vidsrc_to', base: 'https://vidsrc.to' },
    { id: 'vidsrc_me', base: 'https://vidsrc.me' },
    { id: 'vidsrc_cc', base: 'https://vidsrc.cc' },
    { id: 'multiembed', base: 'https://multiembed.mov' },
    { id: '2embed', base: 'https://2embed.cc' },
    { id: 'autoembed', base: 'https://autoembed.co' },
    { id: 'embed_su', base: 'https://embed.su' }
];

const PROVIDER_BASES = [
    'vidrock', 'vidlink', 'vidfast', 'vidcore', 'vidbolt',
    'fmov', 'primesrc', 'atlantic', '0vidads'
];

const TLDS = ['.to', '.pro', '.vc', '.cc', '.st', '.io', '.my', '.me', '.top', '.net', '.co', '.xyz', '.lol'];

// In-memory cache (persists across warm serverless invocations)
let cache = { data: null, timestamp: 0 };
const CACHE_MS = 4 * 60 * 60 * 1000; // 4 hours

export default async function handler(req, res) {
    if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });

    const { tmdbId, type, season, episode, imdbId } = req.query;
    if (!tmdbId || !type) return res.status(400).json({ error: 'missing_params' });

    // Return cache if fresh
    if (cache.data && Date.now() - cache.timestamp < CACHE_MS) {
        res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
        return res.json(cache.data);
    }

    const sources = [];

    // ═══════════════════════════════════════════
    // PHASE 1: Aggregator sites
    // ═══════════════════════════════════════════
    for (const agg of AGGREGATORS) {
        try {
            let url = '';
            if (type === 'movie') {
                url = `${agg.base}/embed/movie/${tmdbId}`;
            } else {
                url = `${agg.base}/embed/tv/${tmdbId}/${season}/${episode}`;
            }

            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 4000);

            const response = await fetch(url, {
                signal: controller.signal,
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                    'Accept': 'text/html,application/xhtml+xml'
                },
                redirect: 'follow'
            });

            clearTimeout(timeout);

            if (response.ok) {
                sources.push({
                    id: agg.id,
                    name: agg.base.replace('https://', '').split('.')[0],
                    url: url
                });
                console.log(`[STREAM] ✓ Aggregator alive: ${agg.id}`);
            }
        } catch (err) {
            console.log(`[STREAM] ✗ Aggregator failed: ${agg.id}`);
        }
    }

    // ═══════════════════════════════════════════
    // PHASE 2: DNS Probe for direct providers
    // ═══════════════════════════════════════════
    for (const base of PROVIDER_BASES) {
        let found = false;

        for (const tld of TLDS) {
            const domain = `${base}${tld}`;
            const testUrl = `https://${domain}/`;

            try {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 2500);

                const response = await fetch(testUrl, {
                    method: 'HEAD',
                    signal: controller.signal,
                    headers: { 'User-Agent': 'Mozilla/5.0' },
                    redirect: 'follow'
                });

                clearTimeout(timeout);

                if (response.status >= 200 && response.status < 400) {
                    // Build the embed URL using the correct format for each provider
                    const embedUrl = buildEmbedUrl(base, `https://${domain}`, tmdbId, type, season, episode, imdbId);
                    
                    sources.push({
                        id: base,
                        name: base.charAt(0).toUpperCase() + base.slice(1),
                        url: embedUrl
                    });

                    console.log(`[STREAM] ✓ Provider alive: ${domain}`);
                    found = true;
                    break;
                }
            } catch {
                continue;
            }
        }

        if (!found) {
            console.log(`[STREAM] ✗ Provider dead: ${base}`);
        }
    }

    const result = { sources, count: sources.length, scanned_at: new Date().toISOString() };

    // Update cache
    cache.data = result;
    cache.timestamp = Date.now();

    res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
    res.json(result);
}

// Keeps the exact URL format for each provider
function buildEmbedUrl(id, base, tmdbId, type, season, episode, imdbId) {
    if (type === 'movie') {
        switch (id) {
            case 'vidrock': return `${base}/embed/movie/${tmdbId}`;
            case 'vidfast':
            case 'vidcore': return `${base}/movie/${tmdbId}?autoPlay=true`;
            case 'vidlink':
            case 'vidbolt': return `${base}/movie/${tmdbId}`;
            case 'fmov':
            case 'atlantic': return `${base}/embed/movie/${tmdbId}`;
            case 'primesrc': return `${base}/embed/movie?imdb=${imdbId || tmdbId}`;
            case '0vidads': return `${base}/embed/movie/${tmdbId}?nextEpisode=true&autoplayNextEpisode=true&episodeSelector=true&overlay=true&color=8B5CF6&branding=0vidads&subtitle=english&server=valstrax`;
            default: return `${base}/movie/${tmdbId}`;
        }
    } else {
        switch (id) {
            case 'vidrock': return `${base}/embed/tv/${tmdbId}/${season}/${episode}`;
            case 'vidfast':
            case 'vidcore': return `${base}/tv/${tmdbId}/${season}/${episode}?autoPlay=true`;
            case 'vidlink':
            case 'vidbolt': return `${base}/tv/${tmdbId}/${season}/${episode}`;
            case 'fmov':
            case 'atlantic': return `${base}/embed/tv/${tmdbId}/${season}/${episode}`;
            case 'primesrc': return `${base}/embed/tv?imdb=${imdbId || tmdbId}&season=${season}&episode=${episode}`;
            case '0vidads': return `${base}/embed/tv/${tmdbId}/${season}/${episode}?nextEpisode=true&autoplayNextEpisode=true&episodeSelector=true&overlay=true&color=8B5CF6&branding=0vidads&subtitle=english&server=valstrax`;
            default: return `${base}/tv/${tmdbId}/${season}/${episode}`;
        }
    }
}
