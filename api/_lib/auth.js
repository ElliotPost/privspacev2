import jwt from 'jsonwebtoken';
import { query } from './db.js';

export function authMiddleware(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'no_token' });
    }

    const token = authHeader.split(' ')[1];
    
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        req.user = decoded; // Contains: { id, username, role }
        next();
    } catch (err) {
        return res.status(401).json({ error: 'invalid_token' });
    }
}

export async function requireUser(req, res) {
    return new Promise((resolve) => {
        authMiddleware(req, res, async () => {
            try {
                const result = await query('SELECT * FROM users WHERE id = $1', [req.user.id]);
                if (result.rows.length === 0) {
                    res.status(404).json({ error: 'user_not_found' });
                    return resolve(null);
                }
                resolve(result.rows[0]);
            } catch (err) {
                res.status(500).json({ error: 'server_error' });
                resolve(null);
            }
        });
    });
}

export async function requireOwner(req, res) {
    const user = await requireUser(req, res);
    if (!user) return null;
    if (user.role !== 'owner') {
        res.status(403).json({ error: 'forbidden' });
        return null;
    }
    return user;
}
