# Monitoring Ticket — Contact Center Iconnet

Aplikasi web integrasi **Google Spreadsheet Live** untuk pemantauan tiket eskalasi dan mutasi dengan backend **Node.js + Express + TypeScript + MariaDB**, pemisahan hak akses **Admin & CSO**, sinkronisasi otomatis setiap 15 detik, pencarian server-side, serta tampilan responsif untuk desktop, tablet, dan mobile.

## Fitur Utama

- **Integrasi Google Spreadsheet Real-Time**
  - Mendukung tautan Google Sheets standar (`/spreadsheets/d/{ID}/edit#gid=...`), URL dengan `?sheet=...`, maupun tautan *Publish to the web* (`/d/e/...`).
  - Deteksi worksheet otomatis (`/htmlview`) serta penambahan tab manual via GID, nama sheet, atau URL tab.
  - Auto-sync latar belakang (default 15 detik), *in-memory caching*, sanitasi CSV injection, proteksi SSRF domain Google, dan penyimpanan snapshot terakhir di MariaDB jika terjadi error koneksi sementara.
- **Dashboard Monitoring & Urutan Terbaru**
  - Tampilan 2 panel sejajar (*Tiket Eskalasi* & *Tiket Mutasi*) atau 1 panel, dengan deteksi kolom tanggal otomatis (*Terbaru di Atas* secara default).
  - Pencarian operator (`Di dalam`, `Sama dengan`, `Diawali`, `Tidak memuat`), detail baris lengkap via modal popup, dan salin nilai 1-klik.
- **Data Viewer Lengkap**
  - Pencarian global, filter per kolom dengan saran nilai, sorting kolom, pagination server-side, tampilan Tabel/Kartu otomatis, dan ekspor CSV aman.
- **Manajemen Hak Akses (RBAC)**
  - **Admin**: akses Dashboard, Data Viewer, menu **Settings** bertab (*Spreadsheet Integration*, *Users & Akses*, *Preferensi Aplikasi*), dan pratinjau *Mode CSO*.
  - **CSO**: otomatis masuk ke tampilan pencarian tiket yang ringkas dan fokus (`CsoMonitorPage`), filter cepat *Semua / Hari Ini*, dan modal detail tiket tanpa menu konfigurasi Admin.

## Teknologi

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, React Router, PapaParse, Lucide Icons
- **Backend**: Node.js 24, Express 5, TypeScript, `mysql2/promise`, `dotenv`, `cors`
- **Database**: MariaDB 10.4+ / MySQL
- **Testing**: Vitest, Testing Library, Supertest

## Kredensial Default

Saat tabel `users` masih kosong pada startup pertama, backend membuat 2 akun awal (nilai password dapat diatur melalui environment variable `SEED_ADMIN_PASSWORD` dan `SEED_CSO_PASSWORD`):

| Role | Username | Password Default | Akses |
| :--- | :--- | :--- | :--- |
| Admin | `admin` | `admin123` | Penuh (Dashboard, Data Viewer, Settings, Mode CSO) |
| CSO | `cso` | `cso123` | Tampilan pencarian & detail tiket CSO |

> **Penting**: segera ubah password default maupun `AUTH_SECRET` sebelum digunakan di lingkungan produksi.

## Menjalankan dengan Docker Compose (Disarankan untuk Deploy)

Prasyarat: **Docker Desktop / Docker Engine** dengan **Docker Compose v2**.

1. Salin template konfigurasi Docker:

   ```bash
   cp .env.docker.example .env
   ```

   *(Di Windows CMD: `copy .env.docker.example .env`)* — lalu ubah `AUTH_SECRET`, `DB_PASSWORD`, `DB_ROOT_PASSWORD`, dan password akun awal di `.env`.

2. Build dan jalankan seluruh container (`db` MariaDB, `backend` Express API, dan `frontend` Nginx):

   ```bash
   docker compose up -d --build
   ```

3. Akses aplikasi di browser:
   - **Aplikasi Web (Nginx + Reverse Proxy `/api`)**: `http://localhost:8082`
   - **Healthcheck Backend API**: `http://localhost:3001/api/health`
   - **MariaDB Host Port** *(opsional untuk DB client)*: `127.0.0.1:3307` (database `monit_tiket`)

4. Perintah Docker yang sering digunakan:

   ```bash
   # Cek status & log container
   docker compose ps
   docker compose logs -f backend

   # Hentikan container (data database tetap tersimpan di volume)
   docker compose down

   # Hentikan & hapus volume database (reset total)
   docker compose down -v
   ```

## Menjalankan secara Lokal di Windows (`run.bat` & `stop.bat`)

Prasyarat: **Node.js 20+** dan **MariaDB / MySQL** (misalnya modul MySQL di **XAMPP** port `3306`).

1. Pastikan modul **MySQL/MariaDB** di XAMPP sudah dijalankan.
2. Sesuaikan konfigurasi backend bila perlu di `server/.env` (akan otomatis dibuat dari `server/.env.example` oleh `run.bat` jika belum ada).
3. Jalankan aplikasi (membuka jendela CMD terpisah untuk Backend API port `3001` dan Frontend Vite port `5173`):

   ```bat
   run.bat
   ```

   Mode lain yang tersedia:
   - `run.bat preview` — build produksi lalu jalankan preview (`http://localhost:4173`) + backend (`3001`)
   - `run.bat build` — build TypeScript & Vite (Frontend + Backend)
   - `run.bat test` — jalankan seluruh test suite Vitest (Frontend + Backend)
   - `run.bat status` — cek status port `3001`, `5173`, `4173`
   - `stop.bat` atau `run.bat stop` — hentikan seluruh server dan tutup jendela CMD terkait

## Struktur Proyek

```text
eskal/
├── public/                 # Aset statis publik (iconnet_logo.png)
├── src/
│   ├── components/         # Komponen layout, dashboard, modal, tabel data, UI
│   ├── context/            # AuthContext, SpreadsheetContext, ToastContext
│   ├── hooks/              # useDataTable
│   ├── pages/              # LoginPage, DashboardPage, ViewerPage, SettingsPage, CsoMonitorPage, UsersPage
│   ├── services/           # apiClient & layanan parser/sync Google Sheets
│   └── utils/              # dateParser & formatters
├── server/
│   ├── src/
│   │   ├── config/         # Environment loader
│   │   ├── db/             # Skema MariaDB & seeding
│   │   ├── middleware/     # Autentikasi token live DB, RBAC, rate limiter
│   │   ├── repositories/   # Query persistence MariaDB
│   │   ├── routes/         # REST API routes
│   │   └── services/       # Google Sheets fetcher (SSRF-guarded), cache, scheduler
│   └── Dockerfile          # Multi-stage image Node.js backend
├── docker/nginx.conf       # Konfigurasi Nginx SPA & reverse proxy /api
├── Dockerfile              # Multi-stage image Frontend Nginx
├── docker-compose.yml      # Orchestration db + backend + frontend
├── .env.docker.example     # Contoh konfigurasi env Docker
├── run.bat / stop.bat      # Script launcher & stop Windows
└── package.json
```

## Catatan Integrasi Google Spreadsheet

- Agar Google Sheets dapat ditarik langsung melalui endpoint export CSV tanpa OAuth, setel akses spreadsheet ke **Anyone with the link -> Viewer** atau gunakan tautan **Publish to the web**.
- Seluruh validasi URL sisi server menolak domain selain `docs.google.com` dan pengalihan di luar domain resmi Google untuk mencegah SSRF.
