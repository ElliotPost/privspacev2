const BLOCKED_PATTERNS = [
    'ads', 'advertis', 'banner', 'pop', 'promo',
    'trailer', 'preview', 'sponsor', 'captcha', 'verify',
    'redirect', 'click', 'bet', 'casino', 'poker', 'slot',
    'doubleclick', 'googlesyndication', 'adsterra', 'propeller',
    'popunder', 'popads', 'juicyads', 'exoclick'
];

const VALID_EMBED_PATTERNS = [
    '/embed/', '/movie/', '/tv/', '/watch/', '/play/',
    '/stream/', '/video/', '/v/', '/e/'
];

function isValidEmbedUrl(url, tmdbId) {
    try {
        const parsed = new URL(url);
        if (!parsed.protocol.startsWith('http')) return false;

        const lower = url.toLowerCase();

        // Block known garbage
        if (BLOCKED_PATTERNS.some(p => lower.includes(p))) return false;

        // Must contain at least one valid embed pattern
        if (!VALID_EMBED_PATTERNS.some(p => lower.includes(p))) return false;

        // CRITICAL: The URL must contain the actual tmdbId we requested
        // This prevents "I Play Rocky" or any other default movie from being served
        if (tmdbId && !lower.includes(String(tmdbId))) return false;

        return true;
    } catch {
        return false;
    }
}

function extractName(url) {
    try {
        const host = new URL(url).hostname.replace('www.', '').split('.')[0];
        return host.charAt(0).toUpperCase() + host.slice(1);
    } catch {
        return 'Unknown';
    }
}

export default async function handler(req, res) {
    if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });

    const { tmdbId, type, season, episode } = req.query;
    if (!tmdbId || !type) return res.status(400).json({ error: 'missing_params' });

    const sources = [];
    const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
    };

    const aggregatorUrls = [];

    if (type === 'movie') {
        aggregatorUrls.push(
            `https://vidsrc.to/embed/movie/${tmdbId}`,
            `https://vidsrc.xyz/embed/movie/${tmdbId}`,
            `https://vidsrc.me/embed/movie/${tmdbId}`,
            `https://vidsrc.cc/embed/movie/${tmdbId}`,
            `https://multiembed.mov/directstream.php?video_id=${tmdbId}&tmdb=1`,
            `https://2embed.cc/embed/movie/${tmdbId}`,
            `https://autoembed.co/movie/${tmdbId}`,
            `https://embed.su/embed/movie/${tmdbId}`
        );
    } else {
        aggregatorUrls.push(
            `https://vidsrc.to/embed/tv/${tmdbId}/${season}/${episode}`,
            `https://vidsrc.xyz/embed/tv/${tmdbId}/${season}/${episode}`,
            `https://vidsrc.me/embed/tv/${tmdbId}/${season}/${episode}`,
            `https://vidsrc.cc/embed/tv/${tmdbId}/${season}/${episode}`,
            `https://multiembed.mov/directstream.php?video_id=${tmdbId}&tmdb=0&s=${season}&e=${episode}`,
            `https://2embed.cc/embed/tv/${tmdbId}/${season}/${episode}`,
            `https://autoembed.co/tv/${tmdbId}/${season}/${episode}`,
            `https://embed.su/embed/tv/${tmdbId}/${season}/${episode}`
        );
    }

    for (const aggUrl of aggregatorUrls) {
        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 5000);

            const response = await fetch(aggUrl, {
                headers,
                signal: controller.signal,
                redirect: 'follow'
            });
            clearTimeout(timeout);

            if (!response.ok) continue;

            const html = await response.text();

            // Extract all iframe sources
            const iframeRegex = /<iframe[^>]+(?:src|data-src|data-lazy-src)=["']([^"']+)["'][^>]*>/gi;
            let match;

            while ((match = iframeRegex.exec(html)) !== null) {
                let url = match[1].trim();
                if (url.startsWith('//')) url = `https:${url}`;
                if (url.startsWith('/')) {
                    try {
                        const base = new URL(aggUrl);
                        url = `${base.origin}${url}`;
                    } catch { continue; }
                }
                if (!url.startsWith('http')) continue;

                // THE KEY FIX: validate URL contains our tmdbId
                if (!isValidEmbedUrl(url, tmdbId)) continue;

                sources.push({
                    id: `src_${sources.length}`,
                    name: extractName(url),
                    url: url
                });
            }

            // Also check data attributes and script-embedded URLs
            const dataUrlRegex = /(?:data-embed|data-src|data-url|src)["\s:=]+["'](https?:\/\/[^"']+)["']/gi;
            while ((match = dataUrlRegex.exec(html)) !== null) {
                let url = match[1].trim();
                if (!isValidEmbedUrl(url, tmdbId)) continue;
                if (sources.some(s => s.url === url)) continue;

                sources.push({
                    id: `src_${sources.length}`,
                    name: extractName(url),
                    url: url
                });
            }

            if (sources.length > 0) break;

        } catch (err) {
            continue;
        }
    }

    // Deduplicate
    const uniqueSources = Array.from(new Map(sources.map(s => [s.url, s])).values());

    res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=1800');
    res.json({ sources: uniqueSources, count: uniqueSources.length });
}
