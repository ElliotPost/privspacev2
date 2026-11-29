import { requireUser } from './_lib/auth.js';
import { query } from './_lib/db.js';

export default async function handler(req, res) {
    try {
        const user = await requireUser(req, res);
        if (!user) return;

        if (req.method === 'GET') {
            const result = await query(
                'SELECT * FROM watch_history WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 20',
                [user.id]
            );
            return res.json(result.rows);
        }

        if (req.method === 'POST') {
            const { tmdbId, type, title, poster_path, season, episode, provider } = req.body;

            await query(
                `INSERT INTO watch_history (user_id, tmdb_id, type, title, poster_path, season, episode, provider, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
                 ON CONFLICT (user_id, tmdb_id, type, season, episode) 
                 DO UPDATE SET 
                    provider = EXCLUDED.provider,
                    updated_at = NOW()`,
                [user.id, tmdbId, type, title, poster_path, season, episode, provider]
            );

            return res.json({ success: true });
        }

        res.status(405).json({ error: 'method_not_allowed' });

    } catch (err) {
        console.error('[HISTORY] Error:', err);
        res.status(500).json({ error: 'server_error', details: err.message });
    }
}
