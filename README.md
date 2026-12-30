# Sistem Administrasi SSC Cab. Padangsidimpuan

Halaman web untuk admin SSC Cab. Padangsidimpuan. Repo ini hanya berisi tampilan. Data berjalan di Google Apps Script yang terhubung ke Google Sheets.

| Berkas | Isi |
| :--- | :--- |
| `index.html` | Halaman masuk, lima menu, dan formulirnya |
| `style.css` | Tampilan, termasuk untuk HP |
| `app.js` | Logika halaman |
| `config.js` | Alamat server. **Hanya berkas ini yang perlu diubah.** |
| `manifest.webmanifest`, `*.png` | Nama, logo, dan ikon saat dipasang di HP |
| `bootstrap*`, `xlsx.full.min.js` | Pustaka tampilan dan ekspor Excel |

Jangan menyimpan `Code.gs`, password, atau tautan spreadsheet di repo ini.

Pustaka: Bootstrap 5.3.0 dan Bootstrap Icons 1.10.5 (lisensi MIT), SheetJS 0.18.5 (lisensi Apache 2.0).
