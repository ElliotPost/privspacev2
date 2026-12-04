import bcrypt from 'bcryptjs';
import { requireUser } from './_lib/auth.js';
import { query } from './_lib/db.js';

export default async function handler(req, res) {
    try {
        const user = await requireUser(req, res);
        if (!user) return;
        if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

        const { action, current_password, new_password } = req.body;

        if (action === 'change_password') {
            if (!current_password || !new_password) {
                return res.status(400).json({ error: 'missing_fields' });
            }

            const valid = await bcrypt.compare(current_password, user.password_hash);
            if (!valid) return res.status(401).json({ error: 'incorrect_current_password' });

            const hash = await bcrypt.hash(new_password, 12);
            await query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, user.id]);
            
            return res.json({ success: true, message: 'Password updated.' });
        }

        res.status(400).json({ error: 'invalid_action' });
    } catch (err) {
        console.error('[SETTINGS]', err);
        res.status(500).json({ error: 'server_error' });
    }
}
