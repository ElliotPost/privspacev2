import bcrypt from 'bcryptjs';
import { query } from './_lib/db.js';
import { requireOwner } from './_lib/auth.js';

export default async function handler(req, res) {
    try {
        const admin = await requireOwner(req, res);
        if (!admin) return;

        if (req.method === 'GET') {
            const users = await query('SELECT id, username, role, is_minor, quota_movies, quota_episodes, guardian_name, created_at FROM users ORDER BY created_at DESC');
            const logs = await query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 50');
            return res.json({ users: users.rows, logs: logs.rows });
        }

        if (req.method === 'POST') {
            const { action, target_username, target_id, role, password } = req.body;

            if (action === 'create_user') {
                if (!target_username || !password || !role) return res.status(400).json({ error: 'missing_fields' });
                const hash = await bcrypt.hash(password, 12);
                try {
                    await query('INSERT INTO users (username, password_hash, role) VALUES ($1, $2, $3)', [target_username, hash, role]);
                    await query('INSERT INTO audit_logs (admin_id, action, details) VALUES ($1, $2, $3)', [admin.id, 'USER_CREATED', JSON.stringify({ username: target_username, role })]);
                    return res.json({ success: true });
                } catch (e) {
                    return res.status(400).json({ error: 'username_taken' });
                }
            }

            if (action === 'update_role') {
                if (!target_id || !role) return res.status(400).json({ error: 'missing_fields' });
                await query('UPDATE users SET role = $1 WHERE id = $2', [role, target_id]);
                await query('INSERT INTO audit_logs (admin_id, action, target_user_id, details) VALUES ($1, $2, $3, $4)', [admin.id, 'ROLE_UPDATED', target_id, JSON.stringify({ new_role: role })]);
                return res.json({ success: true });
            }

            if (action === 'reset_quota') {
                await query('UPDATE users SET quota_movies = 0, quota_episodes = 0 WHERE id = $1', [target_id]);
                return res.json({ success: true });
            }

            // PERMANENT DELETE
            if (action === 'delete_user') {
                if (!target_id) return res.status(400).json({ error: 'missing_target' });
                if (target_id === admin.id) return res.status(400).json({ error: 'cannot_delete_self' });

                try {
                    // 1. Get username BEFORE anything else
                    const userResult = await query('SELECT username FROM users WHERE id = $1', [target_id]);
                    if (userResult.rows.length === 0) {
                        return res.status(404).json({ error: 'user_not_found' });
                    }
                    const username = userResult.rows[0].username;

                    // 2. Delete watch history first
                    await query('DELETE FROM watch_history WHERE user_id = $1', [target_id]);

                    // 3. Delete the user BEFORE inserting audit log (avoids FK conflict)
                    await query('DELETE FROM users WHERE id = $1', [target_id]);

                    // 4. Log it with target_user_id = NULL since user no longer exists
                    await query(
                        'INSERT INTO audit_logs (admin_id, action, target_user_id, details) VALUES ($1, $2, $3, $4)',
                        [admin.id, 'USER_DELETED', null, JSON.stringify({ deleted_user_id: target_id, deleted_username: username })]
                    );

                    console.log(`[ADMIN] User deleted: ${username} (ID ${target_id})`);
                    return res.json({ success: true, deleted: username });

                } catch (err) {
                    console.error('[ADMIN] Delete failed:', err.message);
                    return res.status(500).json({ error: 'delete_failed', message: err.message });
                }
            }

            return res.status(400).json({ error: 'invalid_action' });
        }

        res.status(405).json({ error: 'method_not_allowed' });
    } catch (err) {
        console.error('[ADMIN]', err);
        res.status(500).json({ error: 'server_error' });
    }
}
