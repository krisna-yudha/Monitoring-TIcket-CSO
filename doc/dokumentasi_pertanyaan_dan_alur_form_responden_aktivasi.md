# Dokumentasi Pertanyaan & Alur Form Responden (Kategori Aktivasi)

Dokumen ini mendokumentasikan seluruh pertanyaan, opsi jawaban, dan alur percabangan (*branching*) aktif untuk **Form Konfirmasi CX — Kategori Aktivasi (`New Activation`)** berdasarkan diagram [`aktivasi.drawio`](./aktivasi.drawio) dan penyesuaian langsung terhadap **GForm Aktivasi (AKV)**.

---

## Ringkasan Struktur & Cabang Utama

Form Kategori Aktivasi memiliki dua pintu masuk dari Bucket CX sesuai kondisi sambungan telepon:

1. **Call Terhubung (`Apakah berhasil terhubung ? = Ya`)**:
   - **Bagian 1 (`Data Responden Aktivasi`)** -> **Bagian 3 (`Greeting`)**.
   - **Cabang Identitas (`Greeting`)**:
     - `Benar` -> langsung ke **Bagian 7 (`Kesediaan mengikuti survei`)**.
     - `Salah` -> **Bagian 4 (`Nama Responder Salah`)** -> jika `Ya, mengetahui` ke **Bagian 7**, jika `Tidak mengetahui` ke **Bagian 5 (`Minta kontak mengetahui`)** -> jika `Ya` ke **Bagian 6 (`Input nama & no telepon`)** -> **STATUS**; jika `Tidak` langsung ke **STATUS**.
   - **Cabang Kesediaan (`Kesediaan mengikuti survei`)**:
     - `Bersedia` -> **Bagian 10 (`Apakah layanan ICONNET Bapak/Ibu sudah bisa digunakan?`)**.
     - `Tidak bersedia` -> **Bagian 8 (`Hubungi di jam lain?`)** -> jika `Ya` ke **Bagian 9 (`Waktu lain menghubungi`)** -> **STATUS**; jika `Tidak` langsung ke **STATUS**.
   - **Cabang Kondisi Layanan Aktivasi (`Bersedia mengikuti survei`)**:
     - `Bisa` -> **Bagian 12 (`Pertanyaan Pendaftaran dan Aktivasi`, 11 pertanyaan wajib)**.
     - `Bisa namun kendala` -> **Bagian 11 (`Terdapat kendala — Lanjut survei?`)** -> jika `Lanjut survei` ke **Bagian 12**; jika `Tidak` langsung ke **STATUS**.
     - `Tidak bisa` -> langsung ke **STATUS**.
   - **Penutup Survei (`Bagian 12` -> `Ending`)**:
     - Setelah **Bagian 12 (`Pertanyaan Pendaftaran dan Aktivasi`)**, alur langsung menuju **Bagian 13 (`CSAT dan NPS`)** -> **Bagian 14 (`STATUS`)** -> **Bagian 15 (`KETERANGAN` & Tindak Lanjut NS)**.
     - *(Seluruh pertanyaan & panduan blok MyICON+ tidak digunakan pada form Aktivasi sesuai penyesuaian GForm AKV.)*
2. **Tidak Terhubung (`Apakah berhasil terhubung ? = Tidak`)**:
   - Sesuai panah `Tidak` pada `aktivasi.drawio`, cabang **Tidak Terhubung** diarahkan menuju **Bagian 14 (`STATUS` — `Apakah survei ini lengkap?`, bawaan `Tidak lengkap`)** -> **Bagian 15 (`KETERANGAN` & Tindak Lanjut Negative Solver)**, beserta pilihan penyebab panggilan tidak terhubung (`Tidak Diangkat`, `Sibuk`, `Nomor Salah / Tidak Aktif`, `Minta Callback`) dan masuk rekap **Tidak Terhubung**.

---

## Rincian Pertanyaan & Percabangan per Bagian

### Bagian 1 — Data Responden Aktivasi *(Pra-isi Otomatis dari Data Installation List)*

| Field | Wajib (`*`) | Keterangan / Sumber Pra-isi |
| :--- | :---: | :--- |
| **Nama Online CSO** | Ya | Nama agen CX yang bertugas (*On-Duty*) |
| **Nama Pelanggan** | Ya | Kolom Nama Customer / Pelanggan pada baris Installation List |
| **No telepon** | Opsional* | Kolom No Telepon pada baris Installation List *(otomatis terisi jika valid/tidak terenkripsi)* |
| **ID Pelanggan** | Opsional* | Kolom `ID Pelanggan / Produk` (`idpelanggan` / `idpermohonanproduk`) |
| **ID Permohonan** | Ya | Kolom `No Tiket / Permohonan` (`idpermohonan`) |
| **SBU** | Ya | Pilihan 10 wilayah SBU ICONNET (*auto-match* dari kolom `Nama SBU`) |

Pilihan **SBU** (`radio`, wajib):
1. `Jakarta dan Banten`
2. `Jawa Barat`
3. `Jawa Tengah`
4. `Jawa Timur`
5. `Bali dan Nusa Tenggara`
6. `Indonesia Bagian Timur`
7. `Sumatera Utara`
8. `Sumatera Tengah`
9. `Sumatera Selatan`
10. `Kalimantan`

---

### Bagian 3 — Greeting

- **Pertanyaan**:
  > Selamat {pagi/siang/sore},
  > Saya `<Nama CSO>` dari Tim Customer Experience ICONNET,
  > Apakah benar saat ini terhubung dengan Bapak/Ibu `<Nama Pelanggan>`? `*`
- **Tipe**: Pilihan ganda (wajib)

| Opsi Jawaban | Keterangan Label Diagram | Tujuan Bagian Berikutnya |
| :--- | :--- | :--- |
| `Benar` | `Ya` | **Bagian 7 — Kesediaan mengikuti survei** |
| `Salah` | — | **Bagian 4 — Nama Responder Salah** |

---

### Bagian 4 *(Cabang Responder Salah)* — Nama Responder Salah

- **Pertanyaan 1**: `Lalu dengan siapa saat ini saya berbicara? *` *(isian singkat, wajib)*
- **Pertanyaan 2**: `Apakah Bapak/Ibu mengetahui proses pemasangan ICONNET di rumah sejak pendaftaran hingga aktivasi? *` *(pilihan ganda, wajib)*

| Opsi Jawaban P2 | Tujuan Bagian Berikutnya |
| :--- | :--- |
| `Ya, mengetahui` | **Bagian 7 — Kesediaan mengikuti survei** |
| `Tidak mengetahui` | **Bagian 5 — Tidak mengetahui proses pemasangan** |

---

### Bagian 5 *(Cabang Tidak Mengetahui Proses)* — Tidak mengetahui proses pemasangan

- **Pertanyaan**: `Apakah kami bisa meminta nomor telepon Bapak/ibu yang mengetahui proses pemasangannya? *`
- **Tipe**: Pilihan ganda (menentukan alur)

| Opsi Jawaban | Tujuan Bagian Berikutnya |
| :--- | :--- |
| `Ya` | **Bagian 6 — No telepon bisa dihubungi** |
| `Tidak` | Langsung ke **Bagian 14 — STATUS** |

---

### Bagian 6 *(Cabang Kontak Alternatif)* — No telepon bisa dihubungi

- **Pertanyaan**: `Nama dan No telepon yang bisa dihubungi *` *(isian singkat, wajib)*
- **Tujuan Setelah Diisi**: Langsung ke **Bagian 14 — STATUS**

---

### Bagian 7 — Kesediaan mengikuti survei

- **Pertanyaan**:
  > Sehubungan dengan telah dilakukan pemasangan ICONNET di lokasi Bapak/ Ibu.
  > Kami berupaya meningkatkan kualitas layanan. Mohon kesediaannya bapak/ ibu untuk menjawab beberapa pertanyaan dalam waktu 5 menit kedepan. Apakah Bapak/ Ibu bersedia? `*`
- **Tipe**: Pilihan ganda (wajib)

| Opsi Jawaban | Keterangan Label Diagram | Tujuan Bagian Berikutnya |
| :--- | :--- | :--- |
| `Bersedia` | `Ya` | **Bagian 10 — Kondisi Layanan ICONNET** |
| `Tidak bersedia` | `Tidak` | **Bagian 8 — Tidak bersedia mengikuti survei** |

---

### Bagian 8 *(Cabang Menolak Survei)* — Tidak bersedia mengikuti survei

- **Pertanyaan**: `“Apakah kami dapat menghubungi Bpk /Ibu di jam yang lain?” *`
- **Tipe**: Pilihan ganda (wajib)

| Opsi Jawaban | Tujuan Bagian Berikutnya |
| :--- | :--- |
| `Ya` | **Bagian 9 — Waktu lain menghubungi** |
| `Tidak` | Langsung ke **Bagian 14 — STATUS** |

---

### Bagian 9 *(Cabang Jadwal Hubungi Ulang)* — Waktu lain menghubungi

- **Pertanyaan**: `Waktu yang diinginkan untuk dihubungi kembali (tanggal dan jam) *` *(isian singkat, wajib)*
- **Tujuan Setelah Diisi**: Langsung ke **Bagian 14 — STATUS**

---

### Bagian 10 — Kondisi Layanan ICONNET *(Bersedia mengikuti survei)*

- **Pertanyaan**: `Apakah layanan ICONNET Bapak/Ibu sudah bisa digunakan? *`
- **Tipe**: Pilihan ganda (wajib)

| Opsi Jawaban | Keterangan Label Diagram | Tujuan Bagian Berikutnya |
| :--- | :--- | :--- |
| `Bisa` | `Ya` | **Bagian 12 — Pertanyaan Pendaftaran dan Aktivasi** |
| `Bisa namun kendala` | `Bisa Namum kendala` | **Bagian 11 — Terdapat kendala** |
| `Tidak bisa` | `Tidak Bisa` | Langsung ke **Bagian 14 — STATUS** |

---

### Bagian 11 *(Cabang Bisa Namun Kendala)* — Terdapat kendala

- **Pertanyaan**: `Terkait kendalanya akan kami tindaklanjuti setelah pelaksanaan survei, apakah Bapak/Ibu ingin melanjutkan survei ini? *`
- **Tipe**: Pilihan ganda (menentukan alur)

| Opsi Jawaban | Tujuan Bagian Berikutnya |
| :--- | :--- |
| `Lanjut survei` | **Bagian 12 — Pertanyaan Pendaftaran dan Aktivasi** |
| `Tidak` | Langsung ke **Bagian 14 — STATUS** |

---

### Bagian 12 — Pertanyaan Pendaftaran dan Aktivasi

Terdiri dari **11 pertanyaan wajib** berurutan pada satu bagian:

| No | Pertanyaan | Wajib (`*`) | Pilihan Jawaban |
| :---: | :--- | :---: | :--- |
| 1 | Apakah Bapak/Ibu mudah dalam mendaftar layanan ICONNET? | Ya | `Ya`, `Tidak`, `Tidak terjawab` |
| 2 | Media apa yang digunakan untuk pendaftaran melalui PLN Mobile ,Sales ICONNET atau melalui Contact Center? | Ya | `PLN Mobile`, `Sales ICONNET`, `Contact Center`, `MyICON+`, `Tidak Terjawab` |
| 3 | Setelah melakukan pembayaran, apakah petugas cepat melakukan survei ke lokasi dan instalasi? | Ya | `Ya`, `Tidak`, `Tidak terjawab` |
| 4 | Apakah petugas meminta/menerima tambahan biaya / tip sebelum meninggalkan lokasi? | Ya | `Ya`, `Tidak`, `Tidak terjawab` |
| 5 | Apakah Bapak/ibu mendapatkan penjelasan terkait ketentuan berlangganan  oleh petugas ? | Ya | `Ya`, `Tidak`, `Tidak terjawab` |
| 6 | Berapa lama realisasi pemasangan internet di rumah Bapak/ibu sejak pembayaran? | Ya | `1 - 3 hari`, `4 - 6 hari`, `7 - 9 hari`, `>= 10 hari` |
| 7 | Apakah petugas melakukan pemasangan perangkat dengan rapi? | Ya | `Ya`, `Tidak`, `Tidak terjawab` |
| 8 | Apakah petugas ramah dan sopan ? | Ya | `Ya`, `Tidak`, `Tidak terjawab` |
| 9 | Apakah petugas yang datang menggunakan seragam dan atribut perlindungan diri? | Ya | `Ya`, `Tidak`, `Tidak terjawab` |
| 10 | Apakah kecepatan internet yang didapatkan sesuai dengan paket yang dipilih? | Ya | `Ya`, `Tidak`, `Tidak mengetahui`, `Tidak terjawab` |
| 11 | Apakah Bapak/ibu pernah menghubungi Contact Center ICONNET | Ya | `Ya`, `Tidak`, `Tidak terjawab` |

> **Tujuan Setelah Bagian 12**: Seluruh jawaban langsung menuju **Bagian 13 — CSAT dan NPS**.

---

### Bagian 13 — CSAT dan NPS

| No | Pertanyaan | Wajib (`*`) | Pilihan / Tipe |
| :---: | :--- | :---: | :--- |
| 1 | Dari skala 1 sampai 4, skala 1 untuk sangat tidak puas dan skala 4 untuk sangat puas. Apakah layanan ICONNET kami secara keseluruhan memuaskan Bapak/Ibu? | Ya | Skala linier `1` (*Sangat tidak puas*) – `4` (*Sangat Puas*) |
| 2 | Pada skala 1-10, seberapa besar kemungkinan Bapak/Ibu akan merekomendasikan ICONNET kepada kerabat, Keluarga, atau rekan bisnis Anda? | Ya | Skala linier `1` (*Sangat tidak merekomendasikan*) – `10` (*Sangat merekomendasikan*) |
| 3 | Bapak /Ibu ( Nama ) Silakan memberikan saran untuk meningkatkan layanan ICONNET | Ya | Isian teks (*paragraph / jawaban singkat*) |

- **Tujuan Setelah Diisi**: **Bagian 14 — STATUS**

---

### Bagian 14 — STATUS

- **Pertanyaan**: `Apakah survei ini lengkap? *`
- **Tipe**: Pilihan ganda (wajib)
- *(Pada cabang `Tidak Terhubung`, bagian ini juga memuat pilihan **Penyebab Tidak Terhubung** dengan status survei bawaan `Tidak lengkap`.)*

| Opsi Jawaban | Tujuan Bagian Berikutnya |
| :--- | :--- |
| `Lengkap` | **Bagian 15 — KETERANGAN** |
| `Tidak lengkap` | **Bagian 15 — KETERANGAN** |

---

### Bagian 15 — KETERANGAN *(Akhir / Submit)*

| No | Pertanyaan | Wajib (`*`) | Tipe & Pilihan |
| :---: | :--- | :---: | :--- |
| 1 | Masukkan keterangan tambahan | Ya | Isian teks |
| 2 | Apakah memerlukan tindak lanjut Negative Solver? | Ya | Checkbox (pilih satu atau lebih):<br>- `Perlu tindak lanjut NS (Outbound call)`<br>- `Perlu tindak lanjut NS ( WA - Tindak lanjut MyICON+)`<br>- `Tidak perlu tindak lanjut NS` |

---

## Ringkasan Pemetaan ke Status Sistem & Export Hasil

1. **Kesesuaian Layanan (`conformityStatus`)**:
   - `Tidak Sesuai`: Jika layanan `Tidak bisa` digunakan, `Bisa namun kendala`, kecepatan internet `Tidak` sesuai paket, petugas meminta/menerima biaya/tip (`Ya`), atau skor CSAT `<= 2`.
   - `Belum Terkonfirmasi`: Jika panggilan tidak terhubung (`Tidak`), kontak tidak mengetahui & menolak memberi kontak alternatif, atau menolak survei (`Tidak bersedia`).
   - `Sesuai`: Selain kondisi di atas ketika pelanggan berhasil dihubungi dan layanan dapat digunakan sesuai ketentuan.
2. **Status Bucket (`callStatus`)**:
   - Cabang `Tidak Terhubung` -> default `disconnected` (otomatis masuk rekap **Tidak Terhubung**).
   - Cabang hubungi ulang / kontak alternatif bersedia (`Ya`) -> default `callback`.
   - Pengisian selesai -> default `completed`.
3. **Kesesuaian Export Spreadsheet**:
   - Export `.xlsx` / `.csv` untuk **Aktivasi (`New Activation`)** menyertakan seluruh jawaban **Data Responden Aktivasi**, **11 Pertanyaan Pendaftaran & Aktivasi**, **CSAT & NPS**, **Status Kelengkapan**, dan **Keterangan & Negative Solver** dalam sheet khusus **`Survei Aktivasi`** (terpisah penuh dari sheet **`Survei Gangguan`**).

---

## Catatan Revisi & Bagian yang Dihapus / Tidak Digunakan

1. **Penghapusan Seluruh Blok MyICON+ pada Form Aktivasi (Sesuai Temuan GForm AKV)**:
   - Seluruh pertanyaan, panduan, dan status terkait MyICON+ yang sempat tergambar pada `aktivasi.drawio` (**Download MyICON+**, **Penggunaan MyICON+**, **Hubungkan Akun MyICON+**, **Informasi akun belum terhubung**, **Informasi ditindaklanjuti NS**, **Panduan mengunduh/menggunakan MyICON+**, dan **Status Hubungkan Akun MyICON+**) **dihapus dan tidak digunakan** pada form Aktivasi maupun ekspor kolom `Survei Aktivasi`.
   - Setelah **Bagian 12 (`Pertanyaan Pendaftaran dan Aktivasi`)**, alur form Aktivasi langsung diarahkan menuju **Bagian 13 (`CSAT dan NPS`)** -> **Bagian 14 (`STATUS`)** -> **Bagian 15 (`KETERANGAN`)**.
2. **Penyesuaian Lain yang Dipertahankan**:
   - Cabang `Tidak Terhubung` melalui **Bagian 14 (`STATUS`)** (bawaan `Tidak lengkap`, bersama pilihan penyebab gagal terhubung) sebelum **Bagian 15 (`KETERANGAN`)**.
   - Langkah *Greeting* & cabang keluhan teknis/petugas gangguan dari alur Gangguan tidak ditampilkan pada Aktivasi, dan pemilihan awal `Berhasil dihubungi` dipicu langsung dari tombol Bucket CX.
