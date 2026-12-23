import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { db } from './db.js';
import { adminToken, requireAdmin, safeEqual, sha256, randomKey } from './security.js';
import { getWaStatus, getQr, startWhatsApp, pairingCode, sendWhatsApp, disconnectWhatsApp, qrData } from './whatsapp.js';

const required = ['ADMIN_PASSWORD', 'JWT_SECRET', 'SESSION_ENCRYPTION_KEY'];
for (const name of required) if (!process.env[name]) throw new Error(`${name} wajib diisi.`);
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));
const origins = (process.env.FRONTEND_ORIGIN || '').split(',').map(x => x.trim()).filter(Boolean);
app.use(cors({ origin(origin, cb) { if (!origin || origins.length === 0 || origins.includes(origin)) return cb(null, true); cb(new Error('Origin tidak diizinkan')); } }));

const fail = (res, e, status = 400) => res.status(status).json({ ok: false, error: e.message || 'Terjadi kesalahan.' });
const phoneOk = p => typeof p === 'string' && /^62\d{8,13}$/.test(p);
const admin = requireAdmin;

app.get('/health', (_req, res) => res.json({ ok: true, app: 'GerbangOTP API', wa: getWaStatus().connected ? 'connected' : 'disconnected' }));
app.post('/api/admin/login', (req, res) => {
  if (!safeEqual(req.body?.password || '', process.env.ADMIN_PASSWORD)) return res.status(401).json({ ok: false, error: 'Password salah.' });
  res.json({ ok: true, token: adminToken() });
});
app.get('/api/admin/status', admin, async (_req, res) => {
  const { data: key } = await db.from('api_keys').select('created_at,last4').eq('active', true).maybeSingle();
  const { count } = await db.from('otp_logs').select('*', { count: 'exact', head: true });
  res.json({ ok: true, wa: getWaStatus(), key: key ? { created_at: key.created_at, last4: key.last4 } : null, total: count || 0 });
});
app.post('/api/wa/connect', admin, async (_req, res) => { try { await startWhatsApp(); res.json({ ok: true, status: getWaStatus() }); } catch(e) { fail(res,e,500); } });
app.get('/api/wa/qr', admin, async (_req,res) => {
  try { let qr = getQr(); if (!qr) { await qrData(); qr = getQr(); } res.json({ ok: true, qr: qr ? await QRCode.toDataURL(qr, { margin: 1, width: 280 }) : null, status: getWaStatus() }); } catch(e) { fail(res,e,500); }
});
app.post('/api/wa/pairing-code', admin, async (req,res) => { try { const code = await pairingCode(String(req.body?.phone || '').replace(/\D/g,'')); res.json({ ok:true, code }); } catch(e) { fail(res,e); } });
app.post('/api/wa/disconnect', admin, async (_req,res) => { try { await disconnectWhatsApp(); res.json({ok:true}); } catch(e) { fail(res,e,500); } });
app.post('/api/key/create', admin, async (_req,res) => {
  if (!getWaStatus().connected) return res.status(409).json({ok:false,error:'Sambungkan WhatsApp dulu.'});
  const key = randomKey();
  const { error } = await db.from('api_keys').update({ active:false }).eq('active',true);
  if (error) return fail(res,error,500);
  const ins = await db.from('api_keys').insert({ key_hash:sha256(key), last4:key.slice(-4), active:true });
  if (ins.error) return fail(res,ins.error,500);
  res.json({ok:true, apiKey:key, warning:'Simpan sekarang. Key lengkap hanya ditampilkan sekali.'});
});
app.post('/api/key/rotate', admin, async (_req,res) => {
  if (!getWaStatus().connected) return res.status(409).json({ok:false,error:'WhatsApp belum tersambung.'});
  const key = randomKey();
  const off = await db.from('api_keys').update({active:false}).eq('active',true);
  if (off.error) return fail(res,off.error,500);
  const ins = await db.from('api_keys').insert({key_hash:sha256(key),last4:key.slice(-4),active:true});
  if (ins.error) return fail(res,ins.error,500);
  res.json({ok:true,apiKey:key,warning:'Key lama sudah tidak berlaku. Simpan key baru sekarang.'});
});
async function requireApiKey(req,res,next) {
  const raw = (req.headers.authorization || '').replace(/^Bearer\s+/i,'');
  if (!raw) return res.status(401).json({ok:false,error:'API key dibutuhkan.'});
  const { data, error } = await db.from('api_keys').select('id').eq('key_hash',sha256(raw)).eq('active',true).maybeSingle();
  if (error || !data) return res.status(401).json({ok:false,error:'API key tidak valid.'});
  req.apiKeyId = data.id; next();
}
app.post('/api/request', requireApiKey, async (req,res) => {
  const phone = String(req.body?.phone || '').replace(/\D/g,'');
  if (!phoneOk(phone)) return res.status(400).json({ok:false,error:'Nomor harus format 62, contoh 62812xxxx.'});
  if (!getWaStatus().connected) return res.status(503).json({ok:false,error:'WhatsApp sedang tidak tersambung.'});
  const cooldown = Number(process.env.OTP_RATE_LIMIT_SECONDS || 60);
  const { data: recent } = await db.from('otp_logs').select('created_at').eq('phone',phone).order('created_at',{ascending:false}).limit(1).maybeSingle();
  if (recent && Date.now() - new Date(recent.created_at).getTime() < cooldown*1000) return res.status(429).json({ok:false,error:`Tunggu ${cooldown} detik sebelum meminta OTP lagi.`});
  const code = String(crypto.randomInt(0,1000000)).padStart(6,'0');
  const ttl = Number(process.env.OTP_TTL_SECONDS || 300);
  const expires = new Date(Date.now()+ttl*1000).toISOString();
  const hash = sha256(`${phone}:${code}:${process.env.JWT_SECRET}`);
  const { data: row, error } = await db.from('otp_codes').insert({phone,code_hash:hash,expires_at:expires,used:false}).select('id').single();
  if (error) return fail(res,error,500);
  try {
    await sendWhatsApp(phone, `Kode OTP GerbangOTP kamu: ${code}\nBerlaku ${Math.ceil(ttl/60)} menit. Jangan berikan kode ini kepada siapa pun.`);
    await db.from('otp_logs').insert({phone,status:'terkirim',otp_code_id:row.id});
    res.json({ok:true,message:'OTP dikirim jika nomor WhatsApp dapat menerima pesan.',expiresIn:ttl});
  } catch(e) {
    await db.from('otp_codes').delete().eq('id',row.id);
    await db.from('otp_logs').insert({phone,status:'gagal',detail:e.message});
    fail(res,e,502);
  }
});
app.post('/api/verify', requireApiKey, async (req,res) => {
  const phone = String(req.body?.phone || '').replace(/\D/g,'');
  const code = String(req.body?.code || '');
  if (!phoneOk(phone) || !/^\d{6}$/.test(code)) return res.status(400).json({ok:false,error:'Nomor atau kode tidak valid.'});
  const { data, error } = await db.from('otp_codes').select('id,code_hash,expires_at,used').eq('phone',phone).eq('used',false).order('created_at',{ascending:false}).limit(1).maybeSingle();
  if (error) return fail(res,error,500);
  if (!data || new Date(data.expires_at).getTime() < Date.now()) return res.status(400).json({ok:false,verified:false,error:'OTP tidak ditemukan atau sudah kedaluwarsa.'});
  if (!safeEqual(data.code_hash,sha256(`${phone}:${code}:${process.env.JWT_SECRET}`))) return res.status(400).json({ok:false,verified:false,error:'Kode OTP salah.'});
  const { error: upd } = await db.from('otp_codes').update({used:true}).eq('id',data.id);
  if (upd) return fail(res,upd,500);
  await db.from('otp_logs').insert({phone,status:'terverifikasi',otp_code_id:data.id});
  res.json({ok:true,verified:true,message:'OTP berhasil diverifikasi.'});
});
app.get('/api/history', admin, async (_req,res) => {
  const {data,error} = await db.from('otp_logs').select('phone,status,created_at,detail').order('created_at',{ascending:false}).limit(100);
  if (error) return fail(res,error,500);
  res.json({ok:true,items:data});
});
app.get('/api/connection-history', admin, async (_req,res) => {
  const {data,error} = await db.from('activity_logs').select('event,detail,created_at').order('created_at',{ascending:false}).limit(30);
  if (error) return fail(res,error,500);
  res.json({ok:true,items:data});
});
app.use((err,_req,res,_next) => { console.error('Request error:',err.message); res.status(500).json({ok:false,error:'Server error.'}); });
const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`GerbangOTP backend listening on ${port}`));
