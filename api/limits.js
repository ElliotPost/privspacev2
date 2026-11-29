import { requireUser } from './_lib/auth.js';
import { query } from './_lib/db.js';

export default async function handler(req, res) {
    try {
        const user = await requireUser(req, res);
        if (!user) return;

        console.log('[LIMITS] User:', user.username, 'Role:', user.role);

        // OWNER AND PREMIUM SKIP QUOTA ENTIRELY
        if (user.role === 'owner' || user.role === 'premium') {
            return res.json({ allowed: true, message: 'unlimited_access' });
        }

        // BANNED USERS BLOCKED
        if (user.role === 'banned') {
            return res.status(403).json({ error: 'account_banned', message: 'Your account has been suspended.' });
        }

        // FREEMIUM QUOTA LOGIC
        const today = new Date().toISOString().split('T')[0]; // 'YYYY-MM-DD' UTC
        console.log('[LIMITS] Today:', today, 'User quota_day:', user.quota_day);

        // Initialize quota fields if null
        let quotaMovies = user.quota_movies || 0;
        let quotaEpisodes = user.quota_episodes || 0;
        let quotaDay = user.quota_day;

        // Reset quota if it's a new day or first time
        if (!quotaDay || quotaDay !== today) {
            console.log('[LIMITS] New day, resetting quota');
            await query(
                'UPDATE users SET quota_movies = 0, quota_episodes = 0, quota_day = $1 WHERE id = $2',
                [today, user.id]
            );
            quotaMovies = 0;
            quotaEpisodes = 0;
        }

        const { kind, tmdbId, season, episode } = req.body;

        if (kind === 'movie') {
            if (quotaMovies >= 4) {
                return res.status(429).json({ 
                    error: 'quota_exceeded', 
                    message: 'Freemium limit reached: 4 movies per day. Upgrade to Premium for unlimited access.' 
                });
            }
            await query('UPDATE users SET quota_movies = quota_movies + 1 WHERE id = $1', [user.id]);
            console.log('[LIMITS] Movie quota incremented for user:', user.username);
            
        } else if (kind === 'episode') {
            if (quotaEpisodes >= 20) {
                return res.status(429).json({ 
                    error: 'quota_exceeded', 
                    message: 'Freemium limit reached: 20 episodes per day. Upgrade to Premium for unlimited access.' 
                });
            }
            await query('UPDATE users SET quota_episodes = quota_episodes + 1 WHERE id = $1', [user.id]);
            console.log('[LIMITS] Episode quota incremented for user:', user.username);
        }

        res.json({ allowed: true, message: 'playback_granted' });

    } catch (err) {
        console.error('[LIMITS] Error:', err);
        res.status(500).json({ error: 'server_error', details: err.message });
    }
}
