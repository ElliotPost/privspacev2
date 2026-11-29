import { requireUser } from './_lib/auth.js';
import { query } from './_lib/db.js';

export default async function handler(req, res) {
    try {
        const user = await requireUser(req, res);
        if (!user) return;

        const today = new Date().toISOString().split('T')[0];
        const needsQuotaReset = user.quota_day !== today;

        res.json({
            id: user.id,
            username: user.username,
            role: user.role,
            is_minor: user.is_minor,
            quota_movies: needsQuotaReset ? 0 : (user.quota_movies || 0),
            quota_episodes: needsQuotaReset ? 0 : (user.quota_episodes || 0)
        });

    } catch (err) {
        console.error('[ME] Error:', err);
        res.status(500).json({ error: 'server_error', details: err.message });
    }
}
