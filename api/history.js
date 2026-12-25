import { requireUser } from './_lib/auth.js';
import { query } from './_lib/db.js';

export default async function handler(req, res) {
    try {
        const user = await requireUser(req, res);
        if (!user) return;

        if (req.method === 'GET') {
            // Clean up old entries
            await query(`DELETE FROM watch_history WHERE updated_at < NOW() - INTERVAL '15 days'`).catch(() => {});

            const result = await query(
                'SELECT * FROM watch_history WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 20',
                [user.id]
            );
            return res.json(result.rows);
        }

        if (req.method === 'POST') {
            const { tmdbId, type, title, poster_path, season, episode, provider } = req.body;

            if (!tmdbId || !type) {
                return res.status(400).json({ error: 'missing_params' });
            }

            const s = season || 0;
            const e = episode || 0;

            try {
                // Try upsert with constraint
                await query(
                    `INSERT INTO watch_history (user_id, tmdb_id, type, title, poster_path, season, episode, provider, updated_at)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
                     ON CONFLICT ON CONSTRAINT watch_history_unique_entry
                     DO UPDATE SET
                        provider = EXCLUDED.provider,
                        title = EXCLUDED.title,
                        poster_path = EXCLUDED.poster_path,
                        updated_at = NOW()`,
                    [user.id, tmdbId, type, title, poster_path || null, s, e, provider]
                );
            } catch (upsertErr) {
                // If constraint doesn't exist, fall back to delete + insert
                console.warn('[HISTORY] Upsert failed, using delete+insert fallback:', upsertErr.message);
                await query(
                    `DELETE FROM watch_history WHERE user_id = $1 AND tmdb_id = $2 AND type = $3 AND season = $4 AND episode = $5`,
                    [user.id, tmdbId, type, s, e]
                );
                await query(
                    `INSERT INTO watch_history (user_id, tmdb_id, type, title, poster_path, season, episode, provider, updated_at)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())`,
                    [user.id, tmdbId, type, title, poster_path || null, s, e, provider]
                );
            }

            return res.json({ success: true });
        }

        res.status(405).json({ error: 'method_not_allowed' });
    } catch (err) {
        console.error('[HISTORY]', err);
        res.status(500).json({ error: 'server_error', details: err.message });
    }
}
