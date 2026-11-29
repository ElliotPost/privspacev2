import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { query } from './_lib/db.js';

const CURRENT_TOS_VERSION = 'v2.0-privacy-guardian';

export default async function handler(req, res) {
    try {
        if (req.method !== 'POST') {
            return res.status(405).json({ error: 'method_not_allowed' });
        }

        const { username, password } = req.body;
        if (!username || !password) {
            return res.status(400).json({ error: 'missing_fields' });
        }

        // Auto-create owner if not exists
        const ownerCheck = await query('SELECT id FROM users WHERE username = $1', ['Kris']);
        if (ownerCheck.rows.length === 0 && username === 'Kris') {
            const ownerPass = process.env.OWNER_PASSWORD || 'Krismas';
            const hash = await bcrypt.hash(ownerPass, 12);
            await query(
                'INSERT INTO users (username, password_hash, role) VALUES ($1, $2, $3)',
                ['Kris', hash, 'owner']
            );
        }

        // Get user
        const result = await query('SELECT * FROM users WHERE username = $1', [username]);
        if (result.rows.length === 0) {
            return res.status(401).json({ error: 'invalid_credentials' });
        }

        const user = result.rows[0];

        // Check password
        const valid = await bcrypt.compare(password, user.password_hash);
        if (!valid) {
            return res.status(401).json({ error: 'invalid_credentials' });
        }

        // Check if banned
        if (user.role === 'banned') {
            return res.status(403).json({ error: 'account_banned' });
        }

        // Generate JWT with role
        const token = jwt.sign(
            { id: user.id, username: user.username, role: user.role },
            process.env.JWT_SECRET,
            { expiresIn: '30d' }
        );

        const today = new Date().toISOString().split('T')[0];
        const needsQuotaReset = user.quota_day !== today;

        res.json({
            token,
            user: {
                id: user.id,
                username: user.username,
                role: user.role,
                is_minor: user.is_minor,
                needs_tos: user.tos_version !== CURRENT_TOS_VERSION,
                quota_movies: needsQuotaReset ? 0 : (user.quota_movies || 0),
                quota_episodes: needsQuotaReset ? 0 : (user.quota_episodes || 0)
            }
        });

    } catch (err) {
        console.error('[LOGIN] Error:', err);
        res.status(500).json({ error: 'server_error', details: err.message });
    }
}
