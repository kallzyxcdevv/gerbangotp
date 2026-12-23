# GerbangOTP

Project dipisah menjadi frontend statis (Vercel) dan backend Node.js (Render), dengan Supabase sebagai database. Baileys berjalan di backend Render karena koneksi WhatsApp Web perlu proses Node.js yang hidup.

## Catatan penting sebelum dipakai
- Ini implementasi awal yang perlu kamu deploy dan uji dengan nomor cadangan. Aku tidak bisa menguji login WhatsApp dari sini.
- Render Free bisa sleep dan memutus koneksi WhatsApp. Jadi tidak ada jaminan koneksi 24/7 pada paket gratis.
- Baileys adalah integrasi WhatsApp Web tidak resmi. Nomor dapat dibatasi atau diblokir. Gunakan nomor cadangan dan hanya kirim OTP yang diminta pengguna.
- Jangan pernah menaruh Supabase `service_role` key di frontend.
- Jangan commit `.env` atau password admin ke GitHub.
- OTP dikirim melalui WhatsApp dan tidak dicatat sebagai plaintext. Batasi penggunaan API key dan monitor pemakaian.

## 1. Buat project Supabase
1. Buka https://supabase.com dan buat project Free.
2. Buka **SQL Editor → New query**.
3. Salin seluruh isi `backend/schema.sql`, lalu klik **Run**.
4. Buka **Project Settings → API**. Catat `Project URL` dan `service_role` key. Simpan secara privat, jangan kirim ke siapa pun.

## 2. Deploy backend ke Render
1. Upload folder project ini ke GitHub (bisa lewat browser HP). Jangan upload file `.env`.
2. Render → New → Web Service → pilih repository.
3. Isi **Root Directory**: `backend`.
4. Build Command: `npm install`
5. Start Command: `npm start`
6. Pilih Free untuk percobaan. Tambahkan Environment Variables:
   - `SUPABASE_URL` = Project URL Supabase
   - `SUPABASE_SERVICE_ROLE_KEY` = service_role key
   - `ADMIN_PASSWORD` = password admin BARU yang kuat
   - `JWT_SECRET` = string acak minimal 32 karakter
   - `SESSION_ENCRYPTION_KEY` = tepat 32 byte UTF-8. Contoh format: `0123456789abcdef0123456789abcdef` (ganti dengan nilai acak milikmu)
   - `FRONTEND_ORIGIN` = URL Vercel frontend, isi setelah frontend deploy; sementara boleh kosong.
   - `OTP_TTL_SECONDS` = `300`
   - `OTP_RATE_LIMIT_SECONDS` = `60`
7. Deploy. Buka `https://URL-RENDER/health`, harus keluar JSON `ok:true`.

**Penting:** password admin yang pernah dikirim di chat sebelumnya sebaiknya diganti. Jangan gunakan ulang password yang sudah pernah dibagikan.

## 3. Deploy frontend ke Vercel
1. Vercel → Add New → Project → pilih repository.
2. Atur **Root Directory** ke `frontend`.
3. Framework Preset: Other. Build Command kosong, Output Directory `.`.
4. Sebelum deploy, edit `frontend/config.js` dan ganti URL `https://YOUR-RENDER-SERVICE.onrender.com` dengan URL backend Render.
5. Deploy, lalu catat URL Vercel.

## 4. Atur CORS
Kembali ke Render → Environment. Isi `FRONTEND_ORIGIN` dengan URL Vercel, contoh `https://gerbangotp.vercel.app`. Kalau ada custom domain, boleh pisahkan dengan koma. Redeploy backend.

## 5. Tautkan WhatsApp
1. Buka website Vercel dan login dengan `ADMIN_PASSWORD`.
2. Klik **Mulai koneksi / tampilkan QR**.
3. Di WhatsApp nomor cadangan: Perangkat tertaut → Tautkan perangkat → scan QR.
4. Alternatif: tab **Kode tautan**, isi nomor format 62, tekan **Buat kode tautan**, lalu masukkan kode melalui menu Perangkat tertaut.
5. Tunggu status menjadi **WhatsApp tersambung**.
6. Baru tekan **Buat API key**. Salin dan simpan. Key lengkap hanya tampil saat dibuat.

## 6. Contoh panggil API
```bash
curl -X POST https://URL-RENDER/api/request \
  -H "Authorization: Bearer gotp_API_KEY_KAMU" \
  -H "Content-Type: application/json" \
  -d '{"phone":"6281234567890"}'

curl -X POST https://URL-RENDER/api/verify \
  -H "Authorization: Bearer gotp_API_KEY_KAMU" \
  -H "Content-Type: application/json" \
  -d '{"phone":"6281234567890","code":"123456"}'
```

## Troubleshooting
- **QR tidak muncul:** cek Render Logs. Tunggu beberapa detik dan tekan mulai koneksi lagi.
- **Render sleep / WhatsApp putus:** buka backend `/health`, lalu dashboard dan mulai koneksi lagi. Free plan tidak menjamin always-on.
- **Pairing code gagal:** nomor harus format internasional angka saja, misalnya `62812...`. Coba QR jika pairing tidak tersedia.
- **API key belum muncul:** pastikan status WhatsApp sudah tersambung, baru buat key.
- **Database error:** pastikan schema SQL sudah dijalankan dan `SUPABASE_SERVICE_ROLE_KEY` benar.
