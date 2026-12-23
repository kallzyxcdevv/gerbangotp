import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

const encKey = () => {
  const key = process.env.SESSION_ENCRYPTION_KEY || '';
  if (Buffer.byteLength(key, 'utf8') !== 32) throw new Error('SESSION_ENCRYPTION_KEY harus tepat 32 byte UTF-8.');
  return Buffer.from(key, 'utf8');
};
export function encrypt(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), body: body.toString('base64') };
}
export function decrypt(payload) {
  if (!payload) return null;
  const decipher = crypto.createDecipheriv('aes-256-gcm', encKey(), Buffer.from(payload.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(payload.tag, 'base64'));
  const body = Buffer.concat([decipher.update(Buffer.from(payload.body, 'base64')), decipher.final()]);
  return JSON.parse(body.toString('utf8'));
}
export const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
export const randomKey = () => 'gotp_' + crypto.randomBytes(32).toString('hex');
export function adminToken() {
  return jwt.sign({ role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '12h' });
}
export function requireAdmin(req, res, next) {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if (payload.role !== 'admin') throw new Error('role');
    next();
  } catch { res.status(401).json({ ok: false, error: 'Sesi admin tidak valid.' }); }
}
export function safeEqual(a, b) {
  const aa = Buffer.from(String(a)); const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
