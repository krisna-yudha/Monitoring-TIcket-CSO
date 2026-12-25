# Dokumentasi Pertanyaan & Alur Form Responden (Kategori Aktivasi)

Dokumen ini mendokumentasikan seluruh pertanyaan, opsi jawaban, dan alur percabangan (*branching*) untuk **Form Konfirmasi CX — Kategori Aktivasi (`New Activation`)** berdasarkan diagram alur resmi [`aktivasi.drawio`](./aktivasi.drawio).

---

## Ringkasan Struktur & Cabang Utama

Form Kategori Aktivasi memiliki dua pintu masuk dari Bucket CX sesuai kondisi sambungan telepon:

1. **Call Terhubung (`Apakah berhasil terhubung ? = Ya`)**:
   - **Bagian 1 (`Data Responden Aktivasi`)** -> **Bagian 2 (`Berhasil dihubungi`)** -> **Bagian 3 (`Greeting`)**.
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
   - **Alur MyICON+ (`Bagian 13` – `Bagian 14e`, `Bagian 14b-1`, `Bagian 14b-2`)**:
     - Setiap jawaban dari akhir Bagian 12 masuk ke **Bagian 13 (`Download MyICON+`)**.
     - Dari cabang MyICON+ seluruh jalur bermuara ke **Bagian 15 (`CSAT dan NPS`)** -> **Bagian 16 (`STATUS HUBUNGKAN AKUN MYICON+`)** -> **Bagian 17 (`STATUS`)** -> **Bagian 18 (`KETERANGAN`)**.
2. **Tidak Terhubung (`Apakah berhasil terhubung ? = Tidak`)**:
   - Pada kanvas `aktivasi.drawio`, opsi `Tidak` menandai panggilan gagal tersambung; pada aplikasi Bucket CX, pilihan ini langsung diarahkan ke rekap **Tidak Terhubung** dan mengisi alasan panggilan tidak terhubung (`Tidak Diangkat`, `Sibuk`, `Nomor Salah / Tidak Aktif`, `Minta Callback`), **Bagian 17 (`STATUS = Tidak lengkap`)**, serta **Bagian 18 (`KETERANGAN` & Tindak Lanjut NS)**.

---

## Rincian Pertanyaan & Percabangan per Bagian

### Bagian 1 — Data Responden Aktivasi *(Pra-isi Otomatis dari Data Installation List)*

| Field | Wajib (`*`) | Keterangan / Sumber Pra-isi |
| :--- | :---: | :--- |
| **Nama Online CSO** | Ya | Nama agen CX yang bertugas (*On-Duty*) |
| **Nama Pelanggan** | Ya | Kolom Nama Customer / Pelanggan pada baris Installation List |
| **No telepon** | Ya | Kolom No Telepon pelanggan pada baris Installation List |
| **ID Pelanggan** | Ya | Kolom `ID Pelanggan / Produk` (`idpelanggan` / `idpermohonanproduk`) |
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

> **Lanjut**: Setelah terisi -> **Bagian 2 (Berhasil dihubungi atau tidak)**.

---

### Bagian 2 — Berhasil dihubungi atau tidak

- **Pertanyaan**: `Apakah berhasil terhubung ? *`
- **Tipe**: Pilihan ganda (wajib)

| Opsi Jawaban | Tujuan Bagian Berikutnya |
| :--- | :--- |
| `Ya` | **Bagian 3 — Greeting** |
| `Tidak` | Langsung ke **Bagian 17 — STATUS** (`Tidak lengkap`) & rekap **Tidak Terhubung** |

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
- **Pertanyaan 2**: `Apakah Bapak/Ibu mengetahui proses pemasangan ICONNET di rumah? *` *(pilihan ganda, wajib)*

| Opsi Jawaban P2 | Tujuan Bagian Berikutnya |
| :--- | :--- |
| `Ya, mengetahui` | **Bagian 7 — Kesediaan mengikuti survei** |
| `Tidak mengetahui` | **Bagian 5 — Tidak mengetahui proses pemasangan** |

---

### Bagian 5 *(Cabang Tidak Mengetahui Proses)* — Tidak mengetahui proses pemasangan

- **Pertanyaan**: `Apakah kami bisa meminta nomor telepon Bapak/ibu yang mengetahui proses pemasangannya?`
- **Tipe**: Pilihan ganda (menentukan alur)

| Opsi Jawaban | Tujuan Bagian Berikutnya |
| :--- | :--- |
| `Ya` | **Bagian 6 — No telepon bisa dihubungi** |
| `Tidak` | Langsung ke **Bagian 17 — STATUS** |

---

### Bagian 6 *(Cabang Kontak Alternatif)* — No telepon bisa dihubungi

- **Pertanyaan**: `Nama dan No telepon yang bisa dihubungi *` *(isian singkat, wajib)*
- **Tujuan Setelah Diisi**: Langsung ke **Bagian 17 — STATUS**

---

### Bagian 7 — Kesediaan mengikuti survei

- **Pertanyaan**:
  > Sehubungan dengan telah dilakukan pemasangan ICONNET di lokasi Bapak/ Ibu.
  > Kami berupaya meningkatkan kualitas layanan. Mohon kesediaannya bapak/ ibu untuk menjawab beberapa pertanyaan dalam waktu 5 menit kedepan. Apakah Bapak/ Ibu bersedia? `*`
- **Tipe**: Pilihan ganda (wajib)

| Opsi Jawaban | Keterangan Label Diagram | Tujuan Bagian Berikutnya |
| :--- | :--- | :--- |
| `Bersedia` | `Ya` | **Bagian 10 — Bersedia mengikuti survei** |
| `Tidak bersedia` | `Tidak` | **Bagian 8 — Tidak bersedia mengikuti survei** |

---

### Bagian 8 *(Cabang Menolak Survei)* — Tidak bersedia mengikuti survei

- **Pertanyaan**: `“Apakah kami dapat menghubungi Bpk /Ibu di jam yang lain?” *`
- **Tipe**: Pilihan ganda (wajib)

| Opsi Jawaban | Tujuan Bagian Berikutnya |
| :--- | :--- |
| `Ya` | **Bagian 9 — Waktu lain menghubungi** |
| `Tidak` | Langsung ke **Bagian 17 — STATUS** |

---

### Bagian 9 *(Cabang Jadwal Hubungi Ulang)* — Waktu lain menghubungi

- **Pertanyaan**: `Waktu yang diinginkan untuk dihubungi kembali (tanggal dan jam) *` *(isian singkat, wajib)*
- **Tujuan Setelah Diisi**: Langsung ke **Bagian 17 — STATUS**

---

### Bagian 10 — Bersedia mengikuti survei *(Kondisi Layanan Aktivasi)*

- **Pertanyaan**: `Apakah layanan ICONNET Bapak/Ibu sudah bisa digunakan? *`
- **Tipe**: Pilihan ganda (wajib)

| Opsi Jawaban | Keterangan Label Diagram | Tujuan Bagian Berikutnya |
| :--- | :--- | :--- |
| `Bisa` | `Ya` | **Bagian 12 — Pertanyaan Pendaftaran dan Aktivasi** |
| `Bisa namun kendala` | `Bisa Namum kendala` | **Bagian 11 — Terdapat kendala** |
| `Tidak bisa` | `Tidak Bisa` | Langsung ke **Bagian 17 — STATUS** |

---

### Bagian 11 *(Cabang Bisa Namun Kendala)* — Terdapat kendala

- **Pertanyaan**: `Terkait kendalanya akan kami tindaklanjuti setelah pelaksanaan survei, apakah Bapak/Ibu ingin melanjutkan survei ini?`
- **Tipe**: Pilihan ganda (menentukan alur)

| Opsi Jawaban | Tujuan Bagian Berikutnya |
| :--- | :--- |
| `Lanjut survei` | **Bagian 12 — Pertanyaan Pendaftaran dan Aktivasi** |
| `Tidak` | Langsung ke **Bagian 17 — STATUS** |

---

### Bagian 12 — Pertanyaan Pendaftaran dan Aktivasi

Terdiri dari **11 pertanyaan wajib** yang ditampilkan berurutan pada satu bagian:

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

> **Tujuan Setelah Bagian 12**: Seluruh jawaban lanjut ke **Bagian 13 — Download MyICON+**.

---

### Bagian 13 — Download MyICON+

- **Pertanyaan**: `Apakah Bapak/Ibu sudah mengunduh aplikasi MyICON+ ? *`
- **Tipe**: Pilihan ganda (wajib)

| Opsi Jawaban | Tujuan Bagian Berikutnya |
| :--- | :--- |
| `Sudah` | **Bagian 14 — Penggunaan MyICON+** |
| `Belum` | **Bagian 14b-1 — Panduan mengunduh dan menghubungkan akun MyICON+** |
| `Tidak tahu` | **Bagian 14b-1 — Panduan mengunduh dan menghubungkan akun MyICON+** |
| `Tidak terjawab` | Langsung ke **Bagian 15 — CSAT dan NPS** |

---

### Bagian 14 — Penggunaan MyICON+

- **Pertanyaan**: `Apakah Bapak/Ibu sudah pernah menggunakan aplikasi MyICON+? *`
- **Tipe**: Pilihan ganda (wajib)

| Opsi Jawaban | Tujuan Bagian Berikutnya |
| :--- | :--- |
| `Sudah` | **Bagian 14c — Hubungkan Akun MyICON+** |
| `Belum` | **Bagian 14b-2 — Panduan menggunakan aplikasi MyICON+** *(pelanggan sudah mengunduh aplikasi di Bagian 13)* |
| `Tidak tahu` | **Bagian 14b-2 — Panduan menggunakan aplikasi MyICON+** |
| `Tidak terjawab` | Langsung ke **Bagian 15 — CSAT dan NPS** |

---

### Bagian 14c — Hubungkan Akun MyICON+

- **Pertanyaan**: `Apakah Bapak/Ibu sudah menghubungkan akun pada aplikasi MyICON+? *`
- **Tipe**: Pilihan ganda (wajib)

| Opsi Jawaban | Tujuan Bagian Berikutnya |
| :--- | :--- |
| `Sudah` | **Bagian 14d — Informasi akun belum terhubung** |
| `Belum` | **Bagian 14b-2 — Panduan menggunakan aplikasi MyICON+** |
| `Tidak tahu` | **Bagian 14b-2 — Panduan menggunakan aplikasi MyICON+** |
| `Tidak terjawab` | Langsung ke **Bagian 15 — CSAT dan NPS** |

---

### Bagian 14d — Informasi akun belum terhubung

- **Pertanyaan**: `Pada data kami, saat ini untuk akun Bapak/Ibu belum terhubung, Apakah nama pelanggan yang tertera pada akun terhubung sesuai dengan nama yang didaftarkan?`
- **Tipe**: Pilihan ganda (wajib di aplikasi untuk menentukan alur)

| Opsi Jawaban | Tujuan Bagian Berikutnya |
| :--- | :--- |
| `Ya` | **Bagian 14e — Informasi akan ditindaklanjuti NS** |
| `Tidak` | **Bagian 14b-2 — Panduan menggunakan aplikasi MyICON+** |
| `Tidak terjawab` | Langsung ke **Bagian 15 — CSAT dan NPS** |

---

### Bagian 14e — Informasi akan ditindaklanjuti NS

- **Konten / Skrip Agent**:
  > Mohon kesediaannya untuk menyimpan hasil tangkapan layar halaman utama aplikasi MyICON+ dan nantinya akan ada tim kami yang menghubungi Bapak/Ibu melalui Whatsapp.
- **Tujuan Setelah Dibaca**: **Bagian 15 — CSAT dan NPS**

---

### Bagian 14b-1 — Panduan mengunduh dan menghubungkan akun MyICON+

Ditampilkan jika pada **Download MyICON+** pelanggan menjawab `Belum` atau `Tidak tahu`.

**Naskah Panduan untuk Agent**:
> MyICON+ adalah aplikasi berbasis mobile untuk memudahkan pelanggan ICONNET dalam memperoleh informasi produk, promo, billing serta pelaporan kendala.
> Saat ini saya akan memandu Bapak/Ibu dalam mengunduh dan menghubungkan akun pada aplikasi MyICON+, mohon kesediaan Bapak/Ibu untuk mencoba saat telepon ini masih terhubung.
>
> 1. Bapak/Ibu dapat membuka aplikasi *playstore/appstore* yang tersedia di *handphone*.
> 2. Masuk ke kolom pencarian dan mencari aplikasi **MyICON+**.
> 3. Klik **Unduh/download** kemudian tunggu hingga proses unduh selesai.
> 4. Buka aplikasi **MyICON+**.
> 5. Login akun:
>    - Jika Android: Login akun Google dengan memilih akun Google yang dimiliki atau buat akun baru.
>    - Jika iOS: Pilih Login akun menggunakan Apple atau Google yang dimiliki.
> 6. Jika sudah login akun Google/Apple yang dimiliki maka Bapak/Ibu akan masuk ke halaman utama MyICON+.
> 7. Pada sisi kiri atas klik **Hubungkan akun** dan pilih menghubungkan akun melalui Nomor telepon Whatsapp atau Email yang terdaftar ICONNET.
> 8. Cek kode OTP yang kami kirimkan melalui Whatsapp/Email.
> 9. Ketik kode OTP yang diterima pada aplikasi MyICON+.
> 10. Akun telah berhasil terhubung dengan ID pelanggan ICONNET Bapak/Ibu.
>
> Terima kasih telah bersedia mengunduh aplikasi MyICON+. Agar Semua makin mudah, selalu gunakan aplikasi MyICON+.

- **Tujuan Setelah Panduan**: **Bagian 15 — CSAT dan NPS**

---

### Bagian 14b-2 — Panduan menggunakan aplikasi MyICON+

Ditampilkan jika pelanggan **sudah mengunduh** MyICON+, namun belum pernah menggunakan (`Belum` / `Tidak tahu`), belum menghubungkan akun (`Belum` / `Tidak tahu`), atau nama akun terhubung belum sesuai (`Tidak`).

**Naskah Panduan untuk Agent**:
> Saat ini saya akan memandu Bapak/Ibu dalam menggunakan akun pada aplikasi MyICON+, mohon kesediaan Bapak/Ibu untuk mencoba saat telepon ini masih terhubung.
>
> 1. Buka aplikasi MyICON+ pada handphone Bapak/Ibu.
> 2. Apakah bapak/ibu sudah login menggunakan akun Google/Apple?
>    - Jika sudah, masuk ke halaman utama.
>    - Jika belum, maka login menggunakan *google/apple* kemudian masuk ke halaman utama.
> 3. Pada sisi kiri atas klik **Hubungkan akun** dan pilih menghubungkan akun melalui Nomor telepon Whatsapp atau Email yang terdaftar ICONNET.
> 4. Cek kode OTP yang kami kirimkan melalui Whatsapp/Email.
> 5. Ketik kode OTP yang diterima pada aplikasi MyICON+.
> 6. Akun telah berhasil terhubung dengan ID pelanggan ICONNET Bapak/Ibu.
>
> Selanjutnya Bapak/Ibu dapat menikmati beberapa fitur MyICON+ seperti layanan informasi produk, promo, tagihan dan pembuatan laporan.
> Terima kasih telah bersedia menghubungkan akun pada MyICON+. Agar Semua makin mudah, selalu gunakan aplikasi MyICON+.

- **Tujuan Setelah Panduan**: **Bagian 15 — CSAT dan NPS**

---

### Bagian 15 — CSAT dan NPS

| No | Pertanyaan | Wajib (`*`) | Pilihan / Tipe |
| :---: | :--- | :---: | :--- |
| 1 | Dari skala 1 sampai 4, skala 1 untuk sangat tidak puas dan skala 4 untuk sangat puas. Apakah layanan ICONNET kami secara keseluruhan memuaskan Bapak/Ibu? | Ya | Skala linier `1` (*Sangat tidak puas*) – `4` (*Sangat Puas*) |
| 2 | Pada skala 1-10, seberapa besar kemungkinan Bapak/Ibu akan merekomendasikan ICONNET kepada kerabat, Keluarga, atau rekan bisnis Anda? | Ya | Skala linier `1` (*Sangat tidak merekomendasikan*) – `10` (*Sangat merekomendasikan*) |
| 3 | Bapak /Ibu ( Nama ) Silakan memberikan saran untuk meningkatkan layanan ICONNET | Ya | Isian teks (*paragraph / jawaban singkat*) |

- **Tujuan Setelah Diisi**: **Bagian 16 — STATUS HUBUNGKAN AKUN MYICON+**

---

### Bagian 16 — STATUS HUBUNGKAN AKUN MYICON+

- **Pertanyaan**: `Setelah diberikan panduan, apakah pelanggan berhasil menghubungkan akun? *`
- **Tipe**: Pilihan ganda (wajib)

| Opsi Jawaban | Tujuan Bagian Berikutnya |
| :--- | :--- |
| `Berhasil` | **Bagian 17 — STATUS** |
| `Tidak berhasil` | **Bagian 17 — STATUS** |
| `Tidak dipandu / Hanya edukasi cara pemakaian MyICON+` | **Bagian 17 — STATUS** |
| `Tidak terjawab` | **Bagian 17 — STATUS** |

---

### Bagian 17 — STATUS

- **Pertanyaan**: `Apakah survei ini lengkap? *`
- **Tipe**: Pilihan ganda (wajib)

| Opsi Jawaban | Tujuan Bagian Berikutnya |
| :--- | :--- |
| `Lengkap` | **Bagian 18 — KETERANGAN** *(cabang Lengkap)* |
| `Tidak lengkap` | **Bagian 18 — KETERANGAN** *(cabang Tidak Lengkap)* |

---

### Bagian 18 — KETERANGAN *(Akhir / Submit)*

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
   - Export `.xlsx` / `.csv` menyertakan seluruh jawaban **Data Responden Aktivasi**, **11 Pertanyaan Pendaftaran & Aktivasi**, **Cabang MyICON+ & Status Hubungkan Akun**, **CSAT & NPS**, **Status Kelengkapan**, dan **Keterangan & Negative Solver** dalam urutan kolom yang konsisten dengan Google Form Aktivasi beserta kolom ringkasan sistem CX.
