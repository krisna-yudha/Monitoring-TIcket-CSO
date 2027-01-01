# Dokumentasi Pertanyaan & Alur Form Data Responden Gangguan (ICONNET / MyICON+)

Dokumentasi ini berisi **daftar lengkap pertanyaan, pilihan jawaban, dan mekanisme alur perpindahan halaman (*Go to section based on answer*)** seperti pada Google Form agar mudah ditiru ke dalam aplikasi Anda.

---

## Ringkasan Alur Utama (Section Map)

1. **Section 1 (`-3`)**: Data Responden Gangguan
2. **Section 2 (`-9`)**: Berhasil dihubungi atau tidak
3. **Section 3 (`-8`)**: Greeting (Konfirmasi Identitas Responden)
4. **Section 4 (`-24`)**: Nama Responder Benar (Cek Status Internet)
5. **Section 5 (`-27`)**: Nama Responder Salah
6. **Section 6 (`-36`)**: Tidak mengetahui proses penanganan gangguan ICONNET
7. **Section 7 (`-40`)**: No telepon bisa dihubungi
8. **Section 8 (`-32`)**: Kesediaan mengikuti survei
9. **Section 9 (`-55`)**: Tidak bersedia mengikuti survei
10. **Section 10 (`-64`)**: Waktu dihubungi
11. **Section 11 (`-72`)**: Bersedia mengikuti survei (Kunjungan Petugas)
12. **Section 12 (`-75`)**: Pilihan Kontak
13. **Section 13 (`-78`)**: Kanal CC yang dipilih
14. **Section 14 (`-83`)**: Pertanyaan Terkait Contact Center
15. **Section 15 (`-85`)**: Data ICRM *(Tidak ditanyakan kepada responden)*
16. **Section 16 (`-87`)**: Sudah Menghubungkan Akun MyICON+
17. **Section 17 (`-117`)**: Puas terhadap MyICON+
18. **Section 18 (`-120`)**: Kendala MyICON+
19. **Section 19 (`-132`)**: Detail kendala
20. **Section 20 (`-124`)**: Saran terhadap MyICON+
21. **Section 21 (`-90`)**: Download MyICON+
22. **Section 22 (`-96`)**: Penggunaan MyICON+
23. **Section 23 (`-100`)**: Panduan menggunakan aplikasi MyICON+
24. **Section 24 (`-112`)**: STATUS HUBUNGKAN AKUN MYICON+
25. **Section 25 (`-102`)**: CSAT dan NPS
26. **Section 26 (`-13`)**: STATUS (Kelengkapan Survei)
27. **Section 27 (`-16` / `-20`)**: KETERANGAN (Tindak Lanjut Negative Solver)

---

## Detail Pertanyaan & Logika Perpindahan (*Branching Flow*)

### 1. Data Responden Gangguan (`-3`)
* **Nama Online CSO** *(Teks Singkat / Wajib)*
* **Nama Pelanggan** *(Teks Singkat / Wajib)*
* **No telepon** *(Teks Singkat / Wajib)*
* **ID Pelanggan** *(Teks Singkat / Wajib)*
* **ID Tiket** *(Teks Singkat / Wajib)*
* **SBU** *(Dropdown / Wajib)*:
  * Jakarta dan Banten
  * Jawa Barat
  * Jawa Tengah
  * Jawa Timur
  * Bali dan Nusa Tenggara
  * Indonesia Bagian Timur
  * Sumatera Utara
  * Sumatera Tengah
  * Sumatera Selatan
  * Kalimantan
* **Alur Setelah Diisi:** Lanjut ke **Bagian 2: Berhasil dihubungi atau tidak (`-9`)**

---

### 2. Berhasil dihubungi atau tidak (`-9`)
* **Pertanyaan:** Apakah berhasil terhubung ? *(Wajib)*
* **Opsi & Alur:**
  * `Ya` → Lanjut ke **Bagian 3: Greeting (`-8`)**
  * `Tidak` → Lanjut ke **Bagian 26: STATUS (`-13`)**

---

### 3. Greeting (`-8`)
* **Pertanyaan:**
  > Selamat {pagi/siang/sore},
  > Saya \<Nama CSO\> dari Tim Customer Experience ICONNET,
  > Apakah benar saat ini terhubung dengan Bapak/Ibu \<Nama Pelanggan\>? *(Wajib)*
* **Opsi & Alur:**
  * `Benar` → Lanjut ke **Bagian 4: Nama Responder Benar (`-24`)**
  * `Salah` → Lanjut ke **Bagian 5: Nama Responder Salah (`-27`)**

---

### 4. Nama Responder Benar (`-24`)
* **Pertanyaan:** Bapak /Ibu {nama pelanggan}, Sehubungan dengan pelaporan gangguan internet yang bapak/ibu sampaikan, apakah saat ini internet di rumah sudah normal ? *(Wajib)*
* **Opsi & Alur:**
  * `Normal` → Lanjut ke **Bagian 8: Kesediaan mengikuti survei (`-32`)**
  * `Normal tapi kendala` → Lanjut ke **Bagian 26: STATUS (`-13`)**
  * `Belum normal` → Lanjut ke **Bagian 26: STATUS (`-13`)**

---

### 5. Nama Responder Salah (`-27`)
* **Pertanyaan 1:** Lalu dengan siapa saat ini saya berbicara? *(Teks Singkat / Wajib)*
* **Pertanyaan 2:** Apakah Bapak/Ibu mengetahui proses penanganan gangguan ICONNET di rumah sejak pelaporan dilakukan hingga selesai? *(Wajib)*
* **Opsi & Alur (dari Pertanyaan 2):**
  * `Ya, mengetahui` → Lanjut ke **Bagian 8: Kesediaan mengikuti survei (`-32`)**
  * `Tidak mengetahui` → Lanjut ke **Bagian 6: Tidak mengetahui proses penanganan gangguan ICONNET (`-36`)**

---

### 6. Tidak mengetahui proses penanganan gangguan ICONNET (`-36`)
* **Pertanyaan:** Apakah kami bisa meminta nomor telepon Bapak/ibu yang mengetahui penanganan gangguan di rumah Bapak/Ibu? *(Wajib)*
* **Opsi & Alur:**
  * `Ya` → Lanjut ke **Bagian 7: No telepon bisa dihubungi (`-40`)**
  * `Tidak` → *(Lanjut ke penutup / Bagian 26: STATUS `-13`)*

---

### 7. No telepon bisa dihubungi (`-40`)
* **Pertanyaan:** Nama dan No telepon yang bisa dihubungi *(Teks Singkat / Wajib)*
* **Alur Setelah Diisi:** Lanjut ke **Bagian 26: STATUS (`-13`)**

---

### 8. Kesediaan mengikuti survei (`-32`)
* **Pertanyaan:** Sebagai upaya peningkatan kualitas layanan ICONNET. Mohon kesediaannya bapak/ ibu untuk menjawab beberapa pertanyaan dalam waktu 5 menit kedepan. Apakah Bapak/ Ibu bersedia? *(Wajib)*
* **Opsi & Alur:**
  * `Bersedia` → Lanjut ke **Bagian 11: Bersedia mengikuti survei (`-72`)**
  * `Tidak bersedia` → Lanjut ke **Bagian 9: Tidak bersedia mengikuti survei (`-55`)**

---

### 9. Tidak bersedia mengikuti survei (`-55`)
* **Pertanyaan:** “Apakah kami dapat menghubungi Bpk /Ibu di jam yang lain?” *(Wajib)*
* **Opsi & Alur:**
  * `Ya` → Lanjut ke **Bagian 10: Waktu dihubungi (`-64`)**
  * `Tidak` → Lanjut ke **Bagian 26: STATUS (`-13`)**

---

### 10. Waktu dihubungi (`-64`)
* **Pertanyaan:** Waktu yang diinginkan untuk dihubungi kembali (tanggal dan jam) *(Teks Singkat / Wajib)*
* **Alur Setelah Diisi:** Lanjut ke **Bagian 26: STATUS (`-13`)**

---

### 11. Bersedia mengikuti survei (`-72`)
* **Pertanyaan:** Apakah terdapat petugas gangguan yang datang ke rumah Bapak/ Ibu? *(Wajib)*
* **Opsi & Alur:**
  * `Ada petugas yang datang` → Lanjut ke **Bagian 11a: Pertanyaan Gangguan**
  * `Tidak ada petugas yang datang` → Lanjut ke **Bagian 12: Pilihan Kontak (`-75`)**

---

### 11a. Pertanyaan Gangguan *(Jika Ada petugas yang datang)*
1. Apakah petugas menghubungi Bapak/ibu sebelum datang ke lokasi? *(Wajib: `Ya`, `Tidak`, `Tidak terjawab`)*
2. Apakah waktu kedatangan petugas sesuai dengan jadwal yang disampaikan? *(Wajib: `Ya`, `Tidak`, `Tidak terjawab`)*
3. Apakah petugas cepat datang ke lokasi setelah melapor? *(Wajib: `Ya`, `Tidak`, `Tidak terjawab`)*
4. Berapa lama petugas datang setelah pelaporan disampaikan? *(Wajib: `1 hari`, `2 hari`, `3 hari`, `>= 4 hari`, `Tidak terjawab`)*
5. Apakah petugas yang datang menggunakan seragam dan atribut perlindungan diri? *(Wajib: `Ya`, `Tidak`, `Tidak terjawab`)*
6. Apakah petugas ramah dan sopan ? *(Wajib: `Ya`, `Tidak`, `Tidak terjawab`)*
7. Apakah petugas dapat menyelesaikan kendala internet yang dialami? *(Wajib: `Ya`, `Tidak`, `Tidak terjawab`)*
8. Apakah petugas meminta/menerima tambahan biaya / tip sebelum meninggalkan lokasi? *(Wajib: `Ya`, `Tidak`, `Tidak terjawab`)*
* **Alur Setelah Diisi:** Lanjut ke **Bagian 12: Pilihan Kontak (`-75`)**

---

### 12. Pilihan Kontak (`-75`)
* **Pertanyaan:** Ketika terkendala jaringan internet, Bapak/ ibu menghubungi ke Contact Center , Sales atau Petugas gangguan? *(Wajib)*
* **Opsi & Alur:**
  * `Contact Center` → Lanjut ke **Bagian 13: Kanal CC yang dipilih (`-78`)**
  * `Sales ICONNET` → *(Lanjut sesuai alur lanjutan)*
  * `Petugas Gangguan` → *(Lanjut sesuai alur lanjutan)*

---

### 13. Kanal CC yang dipilih (`-78`)
* **Pertanyaan:** Media apa yang digunakan ketika bapak/ ibu melapor ke Contact Center? *(Wajib)*
* **Opsi:**
  * `Telepon`
  * `Whatsapp`
  * `Website Chat`
  * `Instagram`
  * `Email`
  * `PLN Mobile`
  * `MyICON+`
* **Alur Setelah Diisi:** Lanjut ke **Bagian 14: Pertanyaan Terkait Contact Center (`-83`)**

---

### 14. Pertanyaan Terkait Contact Center (`-83`)
* **Pertanyaan 1:** Apakah Bapak/Ibu mudah terhubung dengan Agent Customer Service kami? *(Wajib)*
  * Opsi: `Ya`, `Tidak`, `Tidak terjawab`
* **Pertanyaan 2:** Apakah Customer Service kami cepat dalam merespon pertanyaan Bapak/ Ibu? *(Wajib)*
  * Opsi: `Ya`, `Tidak`, `Tidak terjawab`
* **Pertanyaan 3:** Apakah Customer Service kami memberikan solusi yang Bapak/ibu dibutuhkan? *(Wajib)*
  * Opsi: `Ya`, `Tidak`, `Tidak terjawab`
* **Alur Setelah Diisi:** Lanjut ke **Bagian 15: Data ICRM (`-85`)**

---

### 15. Data ICRM *(Tidak ditanyakan kepada responden)* (`-85`)
* **Pertanyaan:** Apakah pada ICRM *Customer Information*, pelanggan sudah menghubungkan akun MyICON+? *(Wajib)*
* **Opsi & Alur:**
  * `Sudah` → Lanjut ke **Bagian 16: Sudah Menghubungkan Akun MyICON+ (`-87`)**
  * `Belum` → Lanjut ke **Bagian 21: Download MyICON+ (`-90`)**

---

### 16. Sudah Menghubungkan Akun MyICON+ (`-87`)
* **Pertanyaan:** Saat kami lakukan pengecekan, Bapak/Ibu telah menggunakan aplikasi MYICON+. Apakah Bapak/Ibu puas terhadap aplikasi MYICON+?
* **Opsi & Alur:**
  * `Ya` → Lanjut ke **Bagian 17: Puas terhadap MyICON+ (`-117`)**
  * `Tidak` → Lanjut ke **Bagian 18: Kendala MyICON+ (`-120`)**
  * `Tidak terjawab` → Lanjut ke **Bagian 18: Kendala MyICON+ (`-120`)**

---

### 17. Puas terhadap MyICON+ (`-117`)
* **Pertanyaan:** Fitur apa yang sangat bermaanfaat untuk bapak/ibu? *(Teks Singkat / Wajib)*
* **Alur Setelah Diisi:** Lanjut ke **Bagian 18: Kendala MyICON+ (`-120`)**

---

### 18. Kendala MyICON+ (`-120`)
* **Pertanyaan:** Apakah Bapak/Ibu pernah mengalami kendala pada saat menggunakan aplikasi MYICON+?
* **Opsi & Alur:**
  * `Ya` → Lanjut ke **Bagian 19: Detail kendala (`-132`)**
  * `Tidak` → Lanjut ke **Bagian 20: Saran terhadap MyICON+ (`-124`)**
  * `Tidak terjawab` → Lanjut ke **Bagian 20: Saran terhadap MyICON+ (`-124`)**

---

### 19. Detail kendala (`-132`)
* **Pertanyaan:** Mohon informasikan kendala yang pernah dialami *(Teks Singkat / Wajib)*
* **Alur Setelah Diisi:** Lanjut ke **Bagian 20: Saran terhadap MyICON+ (`-124`)**

---

### 20. Saran terhadap MyICON+ (`-124`)
* **Pertanyaan:** Silakan Bapak/Ibu dapat memberikan saran agar aplikasi MyICON+ dapat memenuhi harapan dari Bapak/Ibu *(Teks Singkat / Opsional)*
* **Alur Setelah Diisi:** Lanjut ke **Bagian 25: CSAT dan NPS (`-102`)**

---

### 21. Download MyICON+ (`-90`)
* **Pertanyaan:** Apakah Bapak/Ibu sudah mengunduh aplikasi MyICON+ ? *(Wajib)*
* **Opsi & Alur:**
  * `Sudah` → Lanjut ke **Bagian 22: Penggunaan MyICON+ (`-96`)**
  * `Belum` → Lanjut ke **Bagian 22: Penggunaan MyICON+ (`-96`)**
  * `Tidak tahu` → Lanjut ke **Bagian 22: Penggunaan MyICON+ (`-96`)**
  * `Tidak terjawab` → Lanjut ke **Bagian 22: Penggunaan MyICON+ (`-96`)**

---

### 22. Penggunaan MyICON+ (`-96`)
* **Pertanyaan:** Apakah Bapak/Ibu sudah pernah menggunakan aplikasi MyICON+? *(Wajib)*
* **Opsi & Alur:**
  * `Sudah` → Lanjut ke **Bagian 23: Panduan menggunakan aplikasi MyICON+ (`-100`)**
  * `Belum` → Lanjut ke **Bagian 23: Panduan menggunakan aplikasi MyICON+ (`-100`)**
  * `Tidak tahu` → Lanjut ke **Bagian 23: Panduan menggunakan aplikasi MyICON+ (`-100`)**
  * `Tidak terjawab` → Lanjut ke **Bagian 25: CSAT dan NPS (`-102`)**

---

### 23. Panduan menggunakan aplikasi MyICON+ (`-100`)
* **Teks Panduan (*Script Agent*):**
  > Saat ini saya akan memandu Bapak/Ibu dalam menggunakan akun pada aplikasi MyICON+, mohon- kesediaan Bapak/Ibu untuk mencoba saat telepon ini masih terhubung.
  > 1. Buka aplikasi MyICON+ pada handphone Bapak/Ibu
  > 2. Apakah bapak/ibu sudah login menggunakan akun Google/Apple ?
  >    - Jika sudah masuk ke halaman utama,
  >    - Jika belum maka login menggunakan *google/apple* kemudian masuk ke halaman utama
  > 3. Pada sisi kiri atas klik Hubungkan akun dan pilih menghubungkan akun melalui Nomor telepon Whatsapp atau Email yang terdaftar ICONNET
  > 4. Cek kode OTP yang kami kirimkan melalui Whatsapp/ Email
  > 5. Ketik kode OTP yang diterima pada aplikasi MyICON+
  > 6. Akun telah berhasil terhubung dengan ID pelanggan ICONNET Bapak/Ibu
  >
  > Selanjutnya Bapak/Ibu dapat menikmati beberapa fitur MyICON+ seperti layanan informasi produk, promo, tagihan dan pembuatan laporan.
  > Terima kasih telah bersedia menghubungkan akun pada MyICON+.
  > Agar Semua makin mudah, selalu gunakan aplikasi MyICON+.
* **Alur Setelah Selesai:** Lanjut ke **Bagian 25: CSAT dan NPS (`-102`)** → kemudian ke **Bagian 24: STATUS HUBUNGKAN AKUN MYICON+ (`-112`)**

---

### 24. STATUS HUBUNGKAN AKUN MYICON+ (`-112`)
* **Pertanyaan:** Setelah diberikan panduan, apakah pelanggan berhasil menghubungkan akun? *(Wajib)*
* **Opsi:**
  * `Berhasil`
  * `Tidak berhasil`
  * `Tidak dipandu / Hanya edukasi cara pemakaian MyICON+`
  * `Tidak terjawab`
* **Alur Setelah Diisi:** Lanjut ke **Bagian 26: STATUS (`-13`)**

---

### 25. CSAT dan NPS (`-102`)
* **Pertanyaan 1 (CSAT - Skala 1 sampai 4):**
  * Dari skala 1 sampai 4, skala 1 untuk sangat tidak puas dan skala 4 untuk sangat puas. Apakah layanan ICONNET kami secara keseluruhan memuaskan Bapak/Ibu? *(Wajib)*
  * Label: `1` (Sangat tidak puas) — `4` (Sangat Puas)
* **Pertanyaan 2 (NPS - Skala 1 sampai 10):**
  * Pada skala 1-10, seberapa besar kemungkinan Bapak/Ibu akan merekomendasikan ICONNET kepada kerabat, Keluarga, atau rekan bisnis Anda? *(Wajib)*
  * Label: `1` (Sangat tidak merekomendasikan) — `10` (Sangat merekomendasikan)
* **Pertanyaan 3:**
  * Bapak /Ibu ( Nama ) Silakan memberikan saran untuk meningkatkan layanan ICONNET *(Teks Singkat / Wajib)*
* **Alur Setelah Diisi:**
  * Lanjut ke **Bagian 24: STATUS HUBUNGKAN AKUN MYICON+ (`-112`)** (lalu lanjut ke **Bagian 26: STATUS (`-13`)**), baik yang datang dari **Bagian 20: Saran terhadap MyICON+ (`ICRM = Sudah`)**, **Bagian 22 (`Tidak terjawab`)**, maupun **Bagian 23: Panduan MyICON+**

---

### 26. STATUS (`-13`)
* **Pertanyaan:** Apakah survei ini lengkap? *(Wajib)*
* **Opsi & Alur:**
  * `Lengkap` → Lanjut ke **Bagian 27: KETERANGAN (`-16`)**
  * `Tidak lengkap` → Lanjut ke **Bagian 27: KETERANGAN (`-20`)**

---

### 27. KETERANGAN (`-16` / `-20`)
* **Pertanyaan 1:** Masukkan keterangan tambahan *(Teks Singkat / Wajib)*
* **Pertanyaan 2:** Apakah memerlukan tindak lanjut Negative Solver? *(Checkbox / Wajib)*
  * `Perlu tindak lanjut NS (Outbound call)`
  * `Perlu tindak lanjut NS (WA- Tindak lanjut MyICON+)`
  * `Tidak perlu tindak lanjut NS`
* **Alur Setelah Diisi:** **Selesai / Submit Form**