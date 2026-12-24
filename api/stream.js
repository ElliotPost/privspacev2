const DIRECT_PROVIDERS = [
    { id: 'vidrock',  name: 'Roc',  domains: ['vidrock.net', 'vidrock.org', 'vidrock.online', 'vidrock.to', 'vidrock.pro'] },
    { id: 'vidlink',  name: 'Lin',  domains: ['vidlink.pro', 'vidlink.to', 'vidlink.io', 'vidlink.net'] },
    { id: 'vidfast',  name: 'Fas',  domains: ['vidfast.vc', 'vidfast.pro', 'vidfast.to', 'vidfast.net'] },
    { id: 'vidcore',  name: 'Cor',  domains: ['vidcore.org', 'vidcore.io', 'vidcore.pro', 'vidcore.to', 'vidcore.net'] },
    { id: 'vidbolt',  name: 'Bol',  domains: ['vidbolt.pro', 'vidbolt.to', 'vidbolt.io', 'vidbolt.net'] },
    { id: 'fmov',     name: 'Fmo',  domains: ['fmov.my', 'fmov.to', 'fmov.pro', 'fmov.net'] },
    { id: 'primesrc', name: 'Pri',  domains: ['primesrc.me', 'primesrc.pro', 'primesrc.to', 'primesrc.net'] },
    { id: '0vidads',  name: '0vi',  domains: ['0vidads.top', '0vidads.to', '0vidads.pro', '0vidads.net'] },
];

const BLOCKED_PATTERNS = [
    'ads', 'advertis', 'banner', 'pop', 'promo',
    'trailer', 'preview', 'sponsor', 'captcha', 'verify',
    'redirect', 'click', 'bet', 'casino', 'poker', 'slot',
    'doubleclick', 'googlesyndication', 'adsterra',
    'youtube.com', 'youtu.be', 'dailymotion', 'vimeo',
    'facebook.com', 'twitter.com', 'tiktok.com'
];

function buildDirectUrl(provider, domain, tmdbId, type, season, episode) {
    const base = `https://${domain}`;
    const pid = provider.id;
    if (type === 'movie') {
        switch (pid) {
            case 'vidrock': return `${base}/embed/movie/${tmdbId}`;
            case 'vidfast':
            case 'vidcore': return `${base}/movie/${tmdbId}?autoPlay=true`;
            case 'vidlink':
            case 'vidbolt': return `${base}/movie/${tmdbId}`;
            case 'fmov': return `${base}/embed/movie/${tmdbId}`;
            case 'primesrc': return `${base}/embed/movie?tmdb=${tmdbId}`;
            case '0vidads': return `${base}/embed/movie/${tmdbId}?nextEpisode=true&autoplayNextEpisode=true&episodeSelector=true&overlay=true&color=8B5CF6&branding=0vidads&subtitle=english&server=valstrax`;
            default: return `${base}/movie/${tmdbId}`;
        }
    } else {
        switch (pid) {
            case 'vidrock': return `${base}/embed/tv/${tmdbId}/${season}/${episode}`;
            case 'vidfast':
            case 'vidcore': return `${base}/tv/${tmdbId}/${season}/${episode}?autoPlay=true`;
            case 'vidlink':
            case 'vidbolt': return `${base}/tv/${tmdbId}/${season}/${episode}`;
            case 'fmov': return `${base}/embed/tv/${tmdbId}/${season}/${episode}`;
            case 'primesrc': return `${base}/embed/tv?tmdb=${tmdbId}&season=${season}&episode=${episode}`;
            case '0vidads': return `${base}/embed/tv/${tmdbId}/${season}/${episode}?nextEpisode=true&autoplayNextEpisode=true&episodeSelector=true&overlay=true&color=8B5CF6&branding=0vidads&subtitle=english&server=valstrax`;
            default: return `${base}/tv/${tmdbId}/${season}/${episode}`;
        }
    }
}

function isValidScrapedUrl(url) {
    try {
        const parsed = new URL(url);
        if (!parsed.protocol.startsWith('http')) return false;
        const lower = url.toLowerCase();
        if (BLOCKED_PATTERNS.some(p => lower.includes(p))) return false;
        return true;
    } catch { return false; }
}

function extractName(url) {
    try {
        let host = new URL(url).hostname.replace('www.', '').split('.')[0];
        if (host.startsWith('vid')) host = host.slice(3);
        const short = host.slice(0, 3);
        return short.charAt(0).toUpperCase() + short.slice(1);
    } catch { return 'Unknown'; }
}

export default async function handler(req, res) {
    if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });
    const { tmdbId, type, season, episode, debug } = req.query;
    if (!tmdbId || !type) return res.status(400).json({ error: 'missing_params' });

    const sources = [];
    const logs = [];

    // ═══════════════════════════════════════════
    // PHASE 1: Direct construction
    // ═══════════════════════════════════════════
    for (const provider of DIRECT_PROVIDERS) {
        let found = false;
        for (const domain of provider.domains) {
            try {
                const controller = new AbortController();
                const timeout = setTimeout(() => controller.abort(), 5000);

                const response = await fetch(`https://${domain}/`, {
                    method: 'HEAD',
                    signal: controller.signal,
                    headers: {
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
                        'Accept': 'text/html'
                    },
                    redirect: 'follow'
                });
                clearTimeout(timeout);

                if (response.status >= 200 && response.status < 400) {
                    const embedUrl = buildDirectUrl(provider, domain, tmdbId, type, season, episode);
                    sources.push({ id: provider.id, name: provider.name, url: embedUrl });
                    logs.push(`OK ${provider.name} → ${domain} (${response.status})`);
                    found = true;
                    break;
                } else {
                    logs.push(`FAIL ${provider.name} → ${domain} (status ${response.status})`);
                }
            } catch (err) {
                logs.push(`ERR ${provider.name} → ${domain} (${err.name}: ${err.message})`);
                continue;
            }
        }
        if (!found) {
            logs.push(`DEAD ${provider.name} → all domains failed`);
        }
    }

    // ═══════════════════════════════════════════
    // PHASE 2: Aggregator scraping
    // ═══════════════════════════════════════════
    const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    };

    const aggregatorUrls = type === 'movie'
        ? [
            `https://vidsrc.to/embed/movie/${tmdbId}`,
            `https://vidsrc.xyz/embed/movie/${tmdbId}`,
            `https://multiembed.mov/directstream.php?video_id=${tmdbId}&tmdb=1`,
            `https://2embed.cc/embed/movie/${tmdbId}`,
            `https://embed.su/embed/movie/${tmdbId}`
        ]
        : [
            `https://vidsrc.to/embed/tv/${tmdbId}/${season}/${episode}`,
            `https://vidsrc.xyz/embed/tv/${tmdbId}/${season}/${episode}`,
            `https://multiembed.mov/directstream.php?video_id=${tmdbId}&tmdb=0&s=${season}&e=${episode}`,
            `https://2embed.cc/embed/tv/${tmdbId}/${season}/${episode}`,
            `https://embed.su/embed/tv/${tmdbId}/${season}/${episode}`
        ];

    for (const aggUrl of aggregatorUrls) {
        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 5000);
            const response = await fetch(aggUrl, { headers, signal: controller.signal, redirect: 'follow' });
            clearTimeout(timeout);
            if (!response.ok) {
                logs.push(`AGG FAIL ${new URL(aggUrl).hostname} (${response.status})`);
                continue;
            }
            const html = await response.text();
            const iframeRegex = /<iframe[^>]+(?:src|data-src|data-lazy-src)=["']([^"']+)["'][^>]*>/gi;
            let match;
            let aggCount = 0;
            while ((match = iframeRegex.exec(html)) !== null) {
                let url = match[1].trim();
                if (url.startsWith('//')) url = `https:${url}`;
                if (url.startsWith('/')) { try { url = `${new URL(aggUrl).origin}${url}`; } catch { continue; } }
                if (!url.startsWith('http')) continue;
                if (!isValidScrapedUrl(url)) continue;
                if (sources.some(s => s.url === url)) continue;
                sources.push({ id: `agg_${sources.length}`, name: extractName(url), url });
                aggCount++;
            }
            const dataUrlRegex = /(?:data-embed|data-src|data-url|data-href)["\s:=]+["'](https?:\/\/[^"']+)["']/gi;
            while ((match = dataUrlRegex.exec(html)) !== null) {
                let url = match[1].trim();
                if (!isValidScrapedUrl(url)) continue;
                if (sources.some(s => s.url === url)) continue;
                sources.push({ id: `agg_${sources.length}`, name: extractName(url), url });
                aggCount++;
            }
            logs.push(`AGG OK ${new URL(aggUrl).hostname} → ${aggCount} sources`);
        } catch (err) {
            logs.push(`AGG ERR ${new URL(aggUrl).hostname} (${err.name})`);
            continue;
        }
    }

    const uniqueSources = Array.from(new Map(sources.map(s => [s.url, s])).values());

    // Debug mode: return logs instead of sources
    if (debug === 'true') {
        return res.json({ logs, totalSources: uniqueSources.length });
    }

    res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=1800');
    res.json({ sources: uniqueSources, count: uniqueSources.length });
}
