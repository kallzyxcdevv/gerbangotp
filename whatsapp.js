import makeWASocket, {
  DisconnectReason, fetchLatestBaileysVersion, initAuthCreds, BufferJSON,
  makeCacheableSignalKeyStore
} from '@whiskeysockets/baileys';
import { db } from './db.js';
import { encrypt, decrypt } from './security.js';

let sock = null;
let state = { connected: false, connecting: false, qr: null, phone: null, lastError: null };
let starting = null;

async function readAuth(id) {
  const { data, error } = await db.from('wa_auth').select('payload').eq('id', id).maybeSingle();
  if (error) throw error;
  return data?.payload ? decrypt(data.payload) : null;
}
async function writeAuth(id, value) {
  const { error } = await db.from('wa_auth').upsert({ id, payload: encrypt(value), updated_at: new Date().toISOString() });
  if (error) throw error;
}
async function removeAuth() {
  const { error } = await db.from('wa_auth').delete().neq('id', '');
  if (error) throw error;
}
async function useSupabaseAuthState() {
  let creds = await readAuth('creds');
  if (!creds) creds = initAuthCreds();
  const keys = {
    get: async (type, ids) => {
      const out = {};
      for (const id of ids) out[id] = await readAuth(`${type}-${id}`);
      return out;
    },
    set: async data => {
      for (const [type, entries] of Object.entries(data)) {
        for (const [id, value] of Object.entries(entries)) {
          const key = `${type}-${id}`;
          if (value) await writeAuth(key, value);
          else {
            const { error } = await db.from('wa_auth').delete().eq('id', key);
            if (error) throw error;
          }
        }
      }
    }
  };
  return {
    state: { creds, keys: makeCacheableSignalKeyStore(keys, console) },
    saveCreds: () => writeAuth('creds', creds)
  };
}
export function getWaStatus() {
  return { connected: state.connected, connecting: state.connecting, phone: state.phone, lastError: state.lastError };
}
export function getQr() { return state.qr; }

export async function startWhatsApp() {
  if (starting) return starting;
  if (state.connected && sock) return;
  starting = (async () => {
    state.connecting = true; state.lastError = null;
    try {
      const auth = await useSupabaseAuthState();
      const { version } = await fetchLatestBaileysVersion();
      sock = makeWASocket({
        version, auth: auth.state, printQRInTerminal: false,
        browser: ['GerbangOTP', 'Chrome', '1.0.0'],
        markOnlineOnConnect: false, syncFullHistory: false,
        connectTimeoutMs: 60_000, defaultQueryTimeoutMs: 60_000
      });
      sock.ev.on('creds.update', auth.saveCreds);
      sock.ev.on('connection.update', async update => {
        if (update.qr) state.qr = update.qr;
        if (update.connection === 'open') {
          state.connected = true; state.connecting = false; state.qr = null;
          state.phone = sock?.user?.id?.split(':')[0] || null;
          try { await db.from('activity_logs').insert({ event: 'Akun berhasil disambungkan', detail: state.phone ? `Nomor ${state.phone}` : 'WhatsApp terhubung' }); } catch {}
        }
        if (update.connection === 'close') {
          state.connected = false; state.connecting = false; state.qr = null;
          const code = update.lastDisconnect?.error?.output?.statusCode;
          state.lastError = code === DisconnectReason.loggedOut ? 'WhatsApp logout. Hapus sesi lalu tautkan ulang.' : 'Koneksi terputus.';
          sock = null;
          if (code !== DisconnectReason.loggedOut) setTimeout(() => startWhatsApp().catch(() => {}), 5000);
        }
      });
    } catch (e) {
      state.connecting = false; state.lastError = e.message; throw e;
    } finally { starting = null; }
  })();
  return starting;
}
export async function pairingCode(phone) {
  if (!/^\d{10,15}$/.test(phone)) throw new Error('Nomor harus format internasional angka saja, contoh 62812xxxx.');
  await startWhatsApp();
  if (!sock) throw new Error('Socket WhatsApp belum siap. Coba lagi beberapa detik.');
  if (state.connected) throw new Error('WhatsApp sudah tersambung.');
  const code = await sock.requestPairingCode(phone);
  return code.match(/.{1,4}/g)?.join('-') || code;
}
export async function qrData() {
  if (!sock) await startWhatsApp();
  return state.qr;
}
export async function sendWhatsApp(phone, message) {
  if (!state.connected || !sock) throw new Error('WhatsApp belum tersambung.');
  const jid = `${phone}@s.whatsapp.net`;
  return sock.sendMessage(jid, { text: message });
}
export async function disconnectWhatsApp() {
  try { sock?.end(undefined); } catch {}
  sock = null; state = { connected: false, connecting: false, qr: null, phone: null, lastError: null };
  await removeAuth();
}
