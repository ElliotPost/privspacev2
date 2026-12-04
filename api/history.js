import { requireUser } from './_lib/auth.js';
import { query } from './_lib/db.js';

export default async function handler(req, res) {
    try {
        const user = await requireUser(req, res);
        if (!user) return;

        // AUTO-CLEANUP: Delete history older than 15 days to save storage
        await query(`DELETE FROM watch_history WHERE updated_at < NOW() - INTERVAL '15 days'`);

        if (req.method === 'GET') {
            const result = await query(
                'SELECT * FROM watch_history WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 20',
                [user.id]
            );
            return res.json(result.rows);
        }

        if (req.method === 'POST') {
            const { tmdbId, type, title, poster_path, season, episode, provider } = req.body;

            // UPSERT: This prevents duplicates. If the movie/episode exists, it updates it instead of creating a new row.
            await query(
                `INSERT INTO watch_history (user_id, tmdb_id, type, title, poster_path, season, episode, provider, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
                 ON CONFLICT (user_id, tmdb_id, type, COALESCE(season, 0), COALESCE(episode, 0)) 
                 DO UPDATE SET 
                    provider = EXCLUDED.provider,
                    title = EXCLUDED.title,
                    poster_path = EXCLUDED.poster_path,
                    updated_at = NOW()`,
                [user.id, tmdbId, type, title, poster_path, season || 0, episode || 0, provider]
            );

            return res.json({ success: true });
        }

        res.status(405).json({ error: 'method_not_allowed' });
    } catch (err) {
        console.error('[HISTORY]', err);
        res.status(500).json({ error: 'server_error' });
    }
}
