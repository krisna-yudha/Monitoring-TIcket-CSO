# Dokumentasi Pertanyaan & Alur Form Responden (Call Ratting MyICON+ dan VoIP)

Dokumen ini mendokumentasikan seluruh pertanyaan, opsi jawaban, dan alur percabangan (*branching*) untuk menu khusus **Call Ratting Myicon+ dan Voip** berdasarkan diagram [`formmycon.drawio`](./formmycon.drawio).

Menu ini terpisah dari antrean *Bucket Saya* (`Gangguan` & `Aktivasi`) sehingga Agent CX dapat melakukan panggilan dan mengisi form rating tanpa memerlukan upload dataset MyICON+ terlebih dahulu.

---

## Ringkasan Struktur & Cabang Utama

1. **Pintu Masuk Call**:
   - **Call Terhubung (`Apakah berhasil terhubung ? = Ya`)**: dimulai dari **Bagian 1 (`Data Responden`)** -> **Bagian 3 (`Greeting`)**.
   - **Tidak Terhubung (`Apakah berhasil terhubung ? = Tidak`)**: langsung diarahkan menuju **Bagian 14 (`STATUS`)** -> **Bagian 15 (`KETERANGAN`)** beserta pilihan penyebab tidak terhubung (`Tidak Diangkat`, `Sibuk`, `Nomor Salah / Tidak Aktif`, `Minta Callback`).
2. **Cabang Identitas (`Greeting`)**:
   - `Benar` -> **Bagian 4 (`Kesediaan mengikuti survei`)**.
   - `Salah` *(fallback aman)* -> langsung menuju **Bagian 14 (`STATUS`)** (`Tidak lengkap` / penyesuaian outcome panggilan).
3. **Cabang Kesediaan (`Kesediaan mengikuti survei`)**:
   - `Bersedia` -> **Bagian 7 (`Kepuasan Aplikasi MyICON+`)**.
   - `Tidak bersedia` -> **Bagian 5 (`Tidak bersedia mengikuti survei`)**:
     - `Ya` *(dapat dihubungi di jam lain)* -> **Bagian 6 (`Waktu dihubungi`)** -> **Bagian 14 (`STATUS`, bawaan `Callback`)** -> **Bagian 15 (`KETERANGAN`)**.
     - `Tidak` -> langsung ke **Bagian 14 (`STATUS`)**.
     - `Call terputus` -> **Mode Cut Off** langsung ke **Bagian 14 (`STATUS`, `Callback`)** -> **Bagian 15 (`KETERANGAN`)**.
   - `Call terputus` -> **Mode Cut Off** langsung ke **Bagian 14 (`STATUS`, `Callback`)** -> **Bagian 15 (`KETERANGAN`)**.
4. **Cabang Kepuasan Aplikasi MyICON+ (`Bagian 7`)**:
   - `Puas` -> **Bagian 8 (`Puas terhadap MyICON+`: Smartphone & Fitur Bermanfaat)** -> **Bagian 9 (`Pernah menggunakan VoIP MyICON+`)**:
     - `Ya` -> **Bagian 10 (`VoIP / Call Center`)** -> **Bagian 11 (`Hemat Biaya VoIP`)** -> **Bagian 12 (`Kendala VoIP`)**:
       - `Ya` -> **Bagian 12a (`Detail kendala VoIP`)** -> **Bagian 13 (`Saran terhadap MyICON+`)** -> **Bagian 13b (`Closing`)** -> **STATUS** -> **KETERANGAN**.
       - `Tidak` -> **Bagian 12b (`Saran VoIP`)** -> **Bagian 13b (`Closing`)** -> **STATUS** -> **KETERANGAN**.
       - `Call terputus` -> **Mode Cut Off** langsung ke **STATUS** (`Callback`) -> **KETERANGAN**.
     - `Tidak` *(belum pernah menggunakan fitur VoIP)* -> **Bagian 13 (`Saran terhadap MyICON+`)** -> **Bagian 13b (`Closing`)** -> **STATUS** -> **KETERANGAN** *(atau lewat Saran VoIP opsional tidak diperlukan karena belum pernah menggunakan VoIP)*.
     - `Call terputus` -> **Mode Cut Off** langsung ke **STATUS** (`Callback`) -> **KETERANGAN**.
   - `Tidak puas` -> **Bagian 7b (`Kendala MyICON+`)**:
     - `Ya` -> **Bagian 12a (`Detail kendala MyICON+ / VoIP`)** -> **Bagian 13 (`Saran terhadap MyICON+`)** -> **Bagian 13b (`Closing`)** -> **STATUS** -> **KETERANGAN**.
     - `Tidak` -> **Bagian 13 (`Saran terhadap MyICON+`)** -> **Bagian 13b (`Closing`)** -> **STATUS** -> **KETERANGAN**.
     - `Call terputus` -> **Mode Cut Off** langsung ke **STATUS** (`Callback`) -> **KETERANGAN**.
   - `Call terputus` -> **Mode Cut Off** langsung ke **STATUS** (`Callback`) -> **KETERANGAN**.

---

## Rincian Pertanyaan per Bagian

### Bagian 1 — Data Responden (`sec_1`)

| Field | Wajib (`*`) | Keterangan |
| :--- | :---: | :--- |
| **Nama Online CSO** | Ya | Nama Agent CX yang melakukan panggilan *(otomatis terisi dari akun login)* |
| **Nama Pelanggan** | Ya | Nama pelanggan yang dihubungi |
| **No telepon** | Ya | Nomor telepon pelanggan |
| **ID Pelanggan** | Ya | ID Pelanggan ICONNET |
| **ID Permohonan** | Ya | ID Permohonan layanan |
| **SBU** | Ya | Pilihan 10 wilayah SBU ICONNET |

Pilihan **SBU** (`radio`, wajib):
`Jakarta dan Banten`, `Jawa Barat`, `Jawa Tengah`, `Jawa Timur`, `Bali dan Nusa Tenggara`, `Indonesia Bagian Timur`, `Sumatera Utara`, `Sumatera Tengah`, `Sumatera Selatan`, `Kalimantan`.

---

### Bagian 2 — Apakah Berhasil Terhubung (`sec_2` / Switcher Header)
- **Pertanyaan**: `Apakah berhasil terhubung ? *`
- **Opsi**: `Ya` -> ke **Bagian 3 (`Greeting`)** | `Tidak` -> ke **Bagian 14 (`STATUS`)**

---

### Bagian 3 — Greeting (`sec_3`)
- **Naskah & Pertanyaan**:
  `Selamat {pagi/siang/sore}, Saya <Nama CSO> dari Tim Customer Experience ICONNET, Apakah benar saat ini terhubung dengan Bapak/Ibu <Nama Pelanggan>? *`
- **Opsi**:
  - `Benar` -> ke **Bagian 4 (`Kesediaan mengikuti survei`)**
  - `Salah` -> ke **Bagian 14 (`STATUS`)**

---

### Bagian 4 — Kesediaan Mengikuti Survei (`sec_4`)
- **Naskah & Pertanyaan**:
  `Sebagai upaya peningkatan kualitas aplikasi MyICON+. Mohon kesediaannya bapak/ ibu untuk menjawab beberapa pertanyaan dalam waktu 3 menit kedepan. Apakah Bapak/ Ibu bersedia? *`
- **Opsi**:
  - `Bersedia` -> ke **Bagian 7 (`Kepuasan Aplikasi MyICON+`)**
  - `Tidak bersedia` -> ke **Bagian 5 (`Tidak bersedia mengikuti survei`)**
  - `Call terputus` -> Cut Off ke **Bagian 14 (`STATUS` — `Callback`)**

---

### Bagian 5 — Tidak Bersedia Mengikuti Survei (`sec_5`)
- **Pertanyaan**: `Apakah kami dapat menghubungi Bpk /Ibu di jam yang lain? *`
- **Opsi**:
  - `Ya` -> ke **Bagian 6 (`Waktu dihubungi`)**
  - `Tidak` -> ke **Bagian 14 (`STATUS`)**
  - `Call terputus` -> Cut Off ke **Bagian 14 (`STATUS` — `Callback`)**

---

### Bagian 6 — Waktu Dihubungi (`sec_6`)
- **Input wajib**:
  - `Waktu ingin dihubungi (tanggal) *` (`dd/mm/yyyy`)
  - `Jam ingin dihubungi *` (`HH:mm` / cepat pilih jam)
- Otomatis tersinkron ke jadwal `Callback` antrean dan lanjut ke **Bagian 14 (`STATUS`)**.

---

### Bagian 7 — Bersedia Mengikuti Survei: Kepuasan MyICON+ (`sec_7`)
- **Pertanyaan**:
  `Pada data kami, Bapak/Ibu telah menggunakan aplikasi MyICON+ sebagai media pelaporan ICONNET, Apakah saat ini Bapak/Ibu puas terhadap aplikasi MyICON+? *`
- **Opsi**:
  - `Puas` -> ke **Bagian 8 (`Puas terhadap MyICON+`)** *(tercatat pada grafik Dashboard CX sebagai `Puas Menggunakan MyIcon+`)*
  - `Tidak puas` -> ke **Bagian 7b (`Kendala MyICON+`)** *(tercatat pada grafik Dashboard CX sebagai `Tidak Puas Menggunakan MyIcon+`)*
  - `Call terputus` -> Cut Off ke **Bagian 14 (`STATUS` — `Callback`)**

---

### Bagian 7b — Kendala Aplikasi MyICON+ *(Cabang Tidak Puas)* (`sec_7b`)
- **Pertanyaan**: `Apakah Bapak/Ibu pernah mengalami kendala pada saat menggunakan aplikasi MYICON+? *`
- **Opsi**:
  - `Ya` -> ke **Bagian 12a (`Detail kendala`)**
  - `Tidak` -> ke **Bagian 13 (`Saran terhadap MyICON+`)**
  - `Call terputus` -> Cut Off ke **Bagian 14 (`STATUS` — `Callback`)**

---

### Bagian 8 — Puas Terhadap MyICON+ (`sec_8`)
1. **Pertanyaan 1**: `Jenis smartphone apa yang Bapak/Ibu gunakan untuk mengakases MyICON+? *`
   - Opsi: `Android`, `IOS`, `Call terputus` *(bila `Call terputus` -> Cut Off ke `STATUS`)*
2. **Pertanyaan 2**: `Fitur apa yang sangat bermaanfaat untuk Bapak/ibu? *`
   - Opsi: `Call Center (VoIP)`, `Live Chat`, `Buat Laporan`, `Upgrade`, `Tanya Jawab / FAQ`, `Notifikasi`, `Info Tagihan`, `Info Produk`, `Refund`, `Deposit`, `Yang lain:` *(input teks wajib diisi bila memilih `Yang lain:`)*

Lanjut ke **Bagian 9 (`Pernah menggunakan VoIP MyICON+`)**.

---

### Bagian 9 — Pernah Menggunakan VoIP MyICON+ (`sec_9`)
- **Pertanyaan**: `Apakah sudah pernah menggunakan fitur telepon digital atau Call Center pada MyICON+? *`
- **Opsi**:
  - `Ya` -> ke **Bagian 10 (`VoIP / Call Center`)**
  - `Tidak` -> ke **Bagian 13 (`Saran terhadap MyICON+`)**
  - `Call terputus` -> Cut Off ke **Bagian 14 (`STATUS` — `Callback`)**

---

### Bagian 10 — VoIP / Call Center (`sec_10`)
1. **Pertanyaan 1**: `Seberapa sering Bapak/Ibu menggunakan fitur telepon digital atau Call Center MyICON+? *`
   - Opsi: `Setiap Hari`, `Sering (>= 3 kali/minggu)`, `Jarang (< 3 kali/minggu)`, `Call terputus`
2. **Pertanyaan 2**: `Apakah puas dengan kualitas suara saat menggunakan fitur telepon digital atau Call Center pada MyICON+? *`
   - Opsi: `Ya`, `Tidak`, `Call terputus`

Bila salah satu memilih `Call terputus`, aktifkan **Cut Off** ke **Bagian 14 (`STATUS` — `Callback`)**. Selain itu lanjut ke **Bagian 11 (`Hemat Biaya VoIP`)**.

---

### Bagian 11 — Hemat Biaya VoIP (`sec_11`)
- **Pertanyaan**:
  `Apakah Bapak/Ibu merasa fitur telepon digital atau Call Center lebih hemat biaya dibandingkan dengan layanan telepon seluler? *`
- **Opsi**:
  - `Ya` -> ke **Bagian 12 (`Kendala VoIP`)**
  - `Tidak` -> ke **Bagian 12 (`Kendala VoIP`)**
  - `Call terputus` -> Cut Off ke **Bagian 14 (`STATUS` — `Callback`)**

---

### Bagian 12 — Kendala VoIP (`sec_12`)
- **Pertanyaan**:
  `Apakah Bapak/Ibu pernah mengalami kendala pada fitur telepon digital atau Call Center pada aplikasi MyICON+? *`
- **Opsi**:
  - `Ya` -> ke **Bagian 12a (`Detail kendala VoIP`)**
  - `Tidak` -> ke **Bagian 12b (`Saran VoIP`)**
  - `Call terputus` -> Cut Off ke **Bagian 14 (`STATUS` — `Callback`)**

---

### Bagian 12a — Detail Kendala *(MyICON+ / VoIP)* (`sec_12a`)
- **Pertanyaan**: `Mohon informasikan kendala yang pernah dialami *` *(jawaban teks wajib diisi)*
- Lanjut ke **Bagian 13 (`Saran terhadap MyICON+`)**.

---

### Bagian 12b — Saran VoIP (`sec_12b`)
- **Pertanyaan**:
  `Silakan Bapak/Ibu dapat memberikan saran agar fitur telepon digital atau Call Center dapat memenuhi harapan Bapak/Ibu *` *(jawaban teks)*
- Lanjut ke **Bagian 13b (`Closing`)**.

---

### Bagian 13 — Saran Terhadap MyICON+ (`sec_13`)
- **Pertanyaan**:
  `Silakan Bapak/Ibu dapat memberikan saran agar aplikasi MyICON+ dapat memenuhi harapan dari Bapak/Ibu *` *(jawaban teks)*
- Lanjut ke **Bagian 13b (`Closing`)**.

---

### Bagian 13b — Closing (`sec_13b`)
- **Naskah Closing**:
  `Apabila memerlukan informasi dan layanan ICONNET lainnya dapat menghubungi Contact Center kami yang tersedia 24 jam di 150678. Terima kasih atas kesediaannya waktunya, selamat beraktivitas kembali Bapak/Ibu <Nama Pelanggan>.`
- Lanjut ke **Bagian 14 (`STATUS`)**.

---

### Bagian 14 — STATUS (`sec_14`)
- **Pertanyaan**: `Apakah survei ini lengkap? *`
- **Opsi**: `Lengkap` | `Tidak lengkap`
- *(Jika `Tidak Terhubung` / `Cut Off` di tengah call, bawaan `Tidak lengkap`; untuk cabang `Tidak Terhubung`, Agent juga memilih penyebab panggilan: `Tidak Diangkat`, `Sibuk`, `Nomor Salah / Tidak Aktif`, atau `Minta Callback`.)*
- Lanjut ke **Bagian 15 (`KETERANGAN`)**.

---

### Bagian 15 — KETERANGAN (`sec_15`)
1. **Masukkan keterangan tambahan \*** *(teks ringkasan hasil panggilan / tindak lanjut)*.
2. **Apakah memerlukan tindak lanjut Advance Solver? \*** *(checkbox multi-select, wajib pilih minimal 1)*:
   - `Perlu tindak lanjut Advance Solver (Outbound call)`
   - `Perlu tindak lanjut Advance Solver (WA- Tindak lanjut MyICON+)`
   - `Tidak perlu tindak lanjut Advance Solver` *(eksklusif: memilih opsi ini membersihkan 2 opsi perlu tindak lanjut, dan sebaliknya)*.
3. Status antrean & jadwal callback (bila dipilih `Callback` atau `Tidak bersedia` -> jam lain).

---

## Integrasi Dashboard CX & Laporan Shift

Setiap pengisian **Call Ratting Myicon+ dan Voip** tersimpan terpisah dari antrean tiket *Gangguan* / *Aktivasi*, namun secara otomatis mengisi:
- **Dashboard CX — Grafik Kepuasan MyICON+**:
  - Panggilan terhubung (`berhasilTerhubung === 'Ya'` & non-gagal) menambah metric **Jumlah pelanggan yang terhubung**.
  - Jawaban `Puas` pada Bagian 7 menambah batang **Puas Menggunakan MyIcon+**.
  - Jawaban `Tidak puas` pada Bagian 7 menambah batang **Tidak Puas Menggunakan MyIcon+**.
- **Dashboard CX — Grafik Akun Terhubung Harian**:
  - Panggilan terhubung menambah **Jumlah Akun Pelanggan Terhubung / Total Call Terhubung**.
- **Monitoring & Ekspor TL**:
  - Seluruh jawaban tersedia pada menu khusus Team Leader **Jawaban Rating MyICON+ & VoIP** (tidak dicampur dengan **Hasil Pengisian**) lengkap dengan fitur detail, edit supervisi, serta ekspor Excel (`.xlsx`) / CSV.
