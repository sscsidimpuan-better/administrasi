/*
 * Sistem Administrasi SSC Cab. Padangsidimpuan
 * Halaman ini berjalan langsung dari GitHub Pages. Data diambil dari Google Apps Script lewat alamat di config.js.
 */
const VERSI = '2026.12.30-4';
const VERSI_SERVER = '2026.12.30-3'; // versi Code.gs yang cocok dengan halaman ini
const $id = id => document.getElementById(id);

/** Amankan teks dari spreadsheet sebelum dimasukkan ke HTML. */
function esc(v) {
    return String(v === null || v === undefined ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Tanggal hari ini menurut jam perangkat, untuk <input type="date">. */
function hariIni() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ==========================================
// SAMBUNGAN KE APPS SCRIPT
// ==========================================
const API_URL = String((window.ADMIN_CONFIG || {}).API_URL || '').trim();
const POLA_API = /^https:\/\/script\.google\.com\/(a\/macros\/[^/]+|macros)\/s\/[\w-]+\/exec$/;
const FUNGSI_UBAH = ['simpanPembayaran', 'simpanPengeluaran', 'updatePengeluaran', 'hapusPengeluaran', 'simpanDataLes', 'simpanPresensiHarian', 'buatKuitansiPDF'];
const KEADAAN = { proses: 0, menyimpan: 0, gagal: '', kabar: '' };

/** Keadaan sambungan di bilah atas, sama seperti di Penyusun Jadwal KBM. */
function perbaruiStatus() {
    let jenis = 'baik', teks = KEADAAN.kabar;
    if (KEADAAN.menyimpan) { jenis = 'proses'; teks = 'Menyimpan…'; }
    else if (KEADAAN.proses) { jenis = 'proses'; teks = 'Memperbarui data…'; }
    else if (KEADAAN.gagal) { jenis = 'gagal'; teks = KEADAAN.gagal; }
    $id('status').className = 'status ' + (teks ? jenis : '');
    $id('status-teks').textContent = teks;
    $id('garis-proses').classList.toggle('jalan', jenis === 'proses');
}
function jamSekarang() {
    const d = new Date();
    return String(d.getHours()).padStart(2, '0') + '.' + String(d.getMinutes()).padStart(2, '0');
}

const tunggu = ms => new Promise(r => setTimeout(r, ms));

async function kirim(opsi, batasMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), batasMs);
    try {
        // text/plain dipakai agar peramban tidak mengirim preflight CORS, yang tidak dilayani Apps Script.
        const r = await fetch(API_URL, Object.assign({ redirect: 'follow', cache: 'no-store', credentials: 'omit', signal: ctrl.signal }, opsi));
        if (opsi.mode === 'no-cors') return null;
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return await r.json();
    } finally {
        clearTimeout(timer);
    }
}

async function panggilServer(fn, args) {
    if (!POLA_API.test(API_URL)) throw new Error('Alamat server belum diisi. Tempelkan URL aplikasi web Apps Script yang berakhiran /exec di berkas config.js.');
    const mengubah = FUNGSI_UBAH.includes(fn);
    const badan = JSON.stringify({ token: SESI ? SESI.token : '', fn, args });
    KEADAAN.proses++;
    if (mengubah) KEADAAN.menyimpan++;
    perbaruiStatus();
    try {
        for (let coba = 1; ; coba++) {
            try {
                const hasil = await kirim({ method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: badan }, mengubah ? 120000 : 60000);
                KEADAAN.gagal = hasil && hasil.ok ? '' : (mengubah ? 'Belum tersimpan' : 'Gagal memuat data');
                if (hasil && hasil.ok) KEADAAN.kabar = (mengubah && fn !== 'buatKuitansiPDF' ? 'Tersimpan ' : 'Diperbarui ') + jamSekarang();
                return hasil;
            } catch (err) {
                console.warn('Permintaan ' + fn + ' gagal:', err);
                // Hanya permintaan baca yang diulang, agar tidak ada data yang tersimpan dua kali.
                if (!mengubah && fn !== 'masuk' && coba === 1 && err.name !== 'AbortError' && navigator.onLine) { await tunggu(1200); continue; }
                KEADAAN.gagal = mengubah ? 'Belum tersimpan' : 'Gagal memuat data';
                let pesan = err.name === 'AbortError' ? 'Server terlalu lama menjawab.' : await cariPenyebab();
                if (mengubah) pesan += ' Periksa dulu datanya sebelum mencoba lagi, karena mungkin sudah tersimpan.';
                throw new Error(pesan);
            }
        }
    } finally {
        KEADAAN.proses--;
        if (mengubah) KEADAAN.menyimpan--;
        perbaruiStatus();
    }
}

/** Peramban tidak memberi tahu alasan sambungan ditolak, jadi penyebabnya dicari dengan permintaan yang lebih sederhana. */
async function cariPenyebab() {
    if (!navigator.onLine) return 'Tidak ada internet. Periksa sambungan perangkat ini.';
    try {
        const info = await kirim({ method: 'GET' }, 20000);
        if (info && info.versi) return 'Sambungan sempat terputus, tetapi server sudah menjawab lagi.';
    } catch (e) { /* lanjut ke pemeriksaan berikutnya */ }
    try {
        await kirim({ method: 'GET', mode: 'no-cors' }, 20000);
        return 'Server menolak halaman ini. Pastikan deployment Apps Script memakai "Jalankan sebagai: Saya" dan "Yang memiliki akses: Siapa saja", dan URL di config.js sama dengan URL deployment tersebut.';
    } catch (e) {
        return 'Server Google tidak terjangkau. Coba jaringan lain, misalnya data seluler.';
    }
}

/** Pemanggil server dengan bentuk berantai: server().withSuccessHandler(f).withFailureHandler(g).namaFungsi(...). */
function server() {
    let berhasil = () => {};
    let gagal = gagalServer;
    const rantai = new Proxy({}, {
        get(_, nama) {
            if (nama === 'withSuccessHandler') return f => { berhasil = f; return rantai; };
            if (nama === 'withFailureHandler') return f => { gagal = f; return rantai; };
            return (...args) => {
                const tokenSaatKirim = SESI && SESI.token;
                panggilServer(nama, args).then(res => {
                    if ((SESI && SESI.token) !== tokenSaatKirim) return; // sudah keluar atau berganti akun
                    if (res && res.butuhMasuk) { keluar(res.message); return; }
                    if (!res || !res.ok) throw new Error((res && res.message) || 'Jawaban server tidak dapat dibaca.');
                    berhasil(res.data);
                }).catch(err => {
                    if ((SESI && SESI.token) === tokenSaatKirim) gagal(err);
                });
            };
        }
    });
    return rantai;
}

// ==========================================
// MASUK DAN KELUAR
// ==========================================
const KUNCI_SESI = 'ssc-admin-sesi';
const KUNCI_TAB = 'ssc-admin-tab';
const KUNCI_CATATAN = 'ssc-admin-catatan';
// Tanpa "Tetap masuk", sesi disimpan per tab dan hilang sendiri ketika tab ditutup.
const TEMPAT_SESI = [sessionStorage, localStorage];
let SESI = null;
TEMPAT_SESI.forEach(tempat => {
    if (SESI) return;
    try { SESI = JSON.parse(tempat.getItem(KUNCI_SESI)); } catch (e) { SESI = null; }
    if (!SESI || !SESI.token) SESI = null;
});

/** Satu-satunya tempat yang menentukan tampilan setelah masuk, baik baru masuk maupun setelah halaman dimuat ulang. */
function tampilkanHalaman() {
    document.body.classList.toggle('di-login', !SESI);
    document.body.classList.toggle('di-aplikasi', !!SESI);
    if (!SESI) return;
    $id('display-admin-name').textContent = 'Halo, ' + SESI.nama;
    terapkanHakAkses();
    const tersimpan = sessionStorage.getItem(KUNCI_TAB);
    const boleh = [...document.querySelectorAll('.nav-btn[data-tab]')].filter(b => !b.hidden).map(b => b.dataset.tab);
    switchTab(boleh.includes(tersimpan) ? tersimpan : boleh[0]);
}

/** Sembunyikan menu dan bagian yang tidak menjadi hak akun ini. Server tetap memeriksa hak yang sama. */
function terapkanHakAkses() {
    document.querySelectorAll('[data-peran]').forEach(el => {
        el.hidden = !el.dataset.peran.split(' ').includes(SESI.peran);
    });
    // Akun presensi hanya punya satu menu, jadi menunya ditaruh langsung di bilah bawah.
    $id(SESI.peran === 'presensi' ? 'nav-list' : 'nav-sisa').prepend(document.querySelector('.nav-btn[data-tab="presensi"]'));
}

async function handleLogin(e) {
    e.preventDefault();
    const alertBox = $id('login-alert');
    const tombol = $id('btn-login');
    if (tombol.disabled) return;
    const ingat = $id('login-ingat').checked;
    alertBox.textContent = '';
    tombol.disabled = true;
    tombol.textContent = 'Memeriksa…';
    try {
        const jawaban = await panggilServer('masuk', [$id('login-username').value.trim(), $id('login-password').value, ingat]);
        if (!jawaban || !jawaban.ok) throw new Error((jawaban && jawaban.message) || 'Jawaban server tidak dapat dibaca.');
        const res = jawaban.data;
        if (!res.sukses) throw new Error(res.pesan);
        SESI = { token: res.token, nama: res.namaAdmin, username: res.username, peran: res.peran };
        (ingat ? localStorage : sessionStorage).setItem(KUNCI_SESI, JSON.stringify(SESI));
        sessionStorage.removeItem(KUNCI_TAB);
        $id('form-login').reset();
        window.scrollTo(0, 0);
        tampilkanHalaman();
    } catch (err) {
        alertBox.textContent = err.message;
    } finally {
        tombol.disabled = false;
        tombol.textContent = 'Masuk';
    }
}

/** Halaman dimuat ulang agar data akun sebelumnya tidak tertinggal di layar. */
function keluar(catatan) {
    SESI = null;
    TEMPAT_SESI.forEach(tempat => tempat.removeItem(KUNCI_SESI));
    sessionStorage.removeItem(KUNCI_TAB);
    if (typeof catatan === 'string') sessionStorage.setItem(KUNCI_CATATAN, catatan);
    location.reload();
}

/** Di halaman masuk, beri tahu lebih awal bila alamat server salah atau versinya berbeda. */
async function periksaServer() {
    $id('login-versi').textContent = 'Versi ' + VERSI;
    const kotak = $id('login-server');
    const tampil = (judul, isi) => { $id('login-server-judul').textContent = judul; $id('login-server-isi').textContent = isi; kotak.hidden = false; };
    kotak.hidden = true;
    if (!POLA_API.test(API_URL)) { tampil('Alamat server belum diisi', 'Tempelkan URL aplikasi web Apps Script yang berakhiran /exec di berkas config.js pada repositori GitHub.'); return; }
    try {
        const info = await kirim({ method: 'GET' }, 60000);
        if (info.versi !== VERSI_SERVER) tampil('Versi server berbeda', `Server memakai versi ${info.versi || 'lama'}, sedangkan halaman ini membutuhkan versi ${VERSI_SERVER}. Perbarui bagian yang lebih lama.`);
    } catch (err) {
        tampil('Server tidak terhubung', await cariPenyebab());
    }
}

// ==========================================
// MENU
// ==========================================
function bukaMenu(buka) {
    $id('sidebar').classList.toggle('menu-terbuka', buka);
    $id('sidebar-latar').hidden = !buka;
    $id('nav-lainnya').setAttribute('aria-expanded', String(buka));
}

/** Di HP, tiap menu dibagi menjadi beberapa bagian seperti di Penyusun Jadwal KBM. Di laptop semua bagian tampil sekaligus. */
function bukaBagian(menu, bagian) {
    menu.querySelectorAll('.tab-bagian').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.buka === bagian)));
    menu.querySelectorAll('[data-isi]').forEach(el => el.classList.toggle('bukan-bagian', !el.dataset.isi.split(' ').includes(bagian)));
}

/** Ambil lagi isi menu yang sedang dibuka dari server. */
function muatTab(tabId) {
    if (tabId === 'dashboard') loadDashboard();
    if (tabId === 'pembayaran-cetak') loadCetakData();
    if (tabId === 'pengeluaran') loadPengeluaran();
    if (tabId === 'hitung-les') loadDataLes();
    if (tabId === 'presensi') initPresensi();
}

function switchTab(tabId) {
    const pindah = !$id(tabId).classList.contains('active');
    sessionStorage.setItem(KUNCI_TAB, tabId);
    document.querySelectorAll('.section').forEach(el => el.classList.toggle('active', el.id === tabId));
    document.querySelectorAll('.nav-btn[data-tab]').forEach(el => {
        el.classList.toggle('active', el.dataset.tab === tabId);
        if (el.dataset.tab === tabId) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    });
    $id('nav-lainnya').classList.toggle('active', !!document.querySelector('.nav-sisa .nav-btn.active'));
    bukaMenu(false);
    if (pindah) window.scrollTo(0, 0);
    muatTab(tabId);
}

/*
 * Tabel di HP bentuknya sama dengan di laptop. Bila lebih lebar dari layar, tabel digeser ke samping:
 * kolom nama tetap terlihat, dan tepi kanan memudar selama masih ada kolom berikutnya.
 */
function aturTabel(tabel) {
    const utama = Number(tabel.dataset.utama);
    if (tabel.tHead) [...tabel.tHead.rows].slice(0, 1).forEach(tr => tr.cells[utama] && tr.cells[utama].classList.add('kolom-utama'));
    [...tabel.tBodies[0].rows].forEach(tr => {
        if (tr.cells.length > 1) return tr.cells[utama].classList.add('kolom-utama');
        // Baris pesan, misalnya "Belum ada data": isinya ditahan di tengah layar walau tabelnya lebar.
        const td = tr.cells[0];
        if (!td || td.querySelector('.pesan-tabel')) return;
        const pesan = document.createElement('div');
        pesan.className = 'pesan-tabel';
        pesan.append(...td.childNodes);
        td.append(pesan);
    });
    aturGeser(tabel);
}

function aturGeser(tabel) {
    const bungkus = tabel.parentElement;
    bungkus.classList.toggle('masih-ada', bungkus.scrollLeft + bungkus.clientWidth < bungkus.scrollWidth - 4);
    bungkus.style.setProperty('--lebar-tabel', bungkus.clientWidth + 'px');
    // Jumlah di kaki tabel menempel di tepi kanan, jadi keterangannya hanya boleh selebar sisa ruangnya.
    if (tabel.tFoot) [...tabel.tFoot.rows].forEach(tr => {
        const nilai = [...tr.querySelectorAll('.nilai-total')];
        const label = tr.querySelector('.label-total');
        if (nilai.length > 1) bungkus.style.setProperty('--kolom-akhir', nilai[nilai.length - 1].offsetWidth + 'px');
        const sisa = bungkus.clientWidth - nilai.reduce((n, td) => n + td.offsetWidth, 0) - 14;
        tr.classList.toggle('sempit', nilai.length > 1 && sisa < 80);
        if (label) label.style.maxWidth = Math.max(sisa, nilai.length > 1 ? 80 : 44) + 'px';
    });
}

function pantauTabel() {
    document.querySelectorAll('table[data-utama]').forEach(tabel => {
        aturTabel(tabel);
        new MutationObserver(() => aturTabel(tabel)).observe(tabel, { childList: true, subtree: true });
        new ResizeObserver(() => aturGeser(tabel)).observe(tabel);
        new ResizeObserver(() => aturGeser(tabel)).observe(tabel.parentElement);
        tabel.parentElement.addEventListener('scroll', () => aturGeser(tabel), { passive: true });
    });
}

// ==========================================
// PENGHUBUNG TOMBOL DAN ISIAN
// ==========================================
const barisPengeluaran = el => (window.dataPengeluaranSemua || []).find(r => r.grup + ':' + r.rowIndex === el.dataset.baris);
const AKSI = {
    'tab': el => switchTab(el.dataset.tab),
    'lainnya': () => bukaMenu(!$id('sidebar').classList.contains('menu-terbuka')),
    'tutup-menu': () => bukaMenu(false),
    'keluar': () => keluar(),
    'cek-server': () => periksaServer(),
    'bagian': el => bukaBagian(el.closest('.section'), el.dataset.buka),
    'muat-ulang': el => muatTab(el.closest('.section').id),
    'lokasi-pengeluaran': el => { window.lokasiPengeluaran = el.dataset.lokasi; renderTablePengeluaran(); },
    'edit-pengeluaran': el => { const r = barisPengeluaran(el); if (r) siapkanEditPengeluaran(r); },
    'hapus-pengeluaran': el => { const r = barisPengeluaran(el); if (r) prosesHapusPengeluaran(r); },
    'toggle-hadir': el => toggleKehadiran(Number(el.dataset.indeks), el),
    'cetak-ulang': el => cetakUlangKuitansi(window.riwayatKuitansi[Number(el.dataset.indeks)]),
    // Tombol Tampilkan selalu mengambil pemasukan terbaru dari server.
    'tampilkan-neraca': () => { window.riwayatKuitansi = null; loadNeraca(); }
};
/** Fungsi yang boleh dipanggil lewat atribut data-klik, data-ubah, data-ketik, dan data-kirim di index.html. */
const FUNGSI_HALAMAN = () => ({
    bukaModalPembayaran, cariRiwayatSiswa, renderTableCetak, loadPembayaranLengkap, loadPermintaanDataPembayaran, eksporPermintaanKeExcel,
    bukaModalPengeluaran, renderTablePengeluaran, loadNeraca, eksporNeracaKeExcel, bukaModalLes, renderTableLes, renderRekapTutor,
    eksporTotalMengajarKeExcel, loadDataPresensi, simpanKehadiranHarian, loadRekapDataOnly, eksporTabelKeExcel, cekSiswa, toggleCicilan,
    resetAll, bersihkanCatatanNominal, ubahLokasiPengeluaran, handleLogin, handleFormSubmit, handlePengeluaranSubmit, handleLesSubmit
});

function pasangPenghubung() {
    const fungsi = FUNGSI_HALAMAN();
    const pasang = (jenis, atribut) => document.addEventListener(jenis, e => {
        const el = e.target.closest && e.target.closest(`[data-${atribut}]`);
        if (!el || el.disabled) return;
        const nama = el.dataset[atribut];
        if (Object.prototype.hasOwnProperty.call(AKSI, nama)) AKSI[nama](el);
        else if (Object.prototype.hasOwnProperty.call(fungsi, nama)) fungsi[nama](e);
    });
    pasang('click', 'klik');
    pasang('change', 'ubah');
    pasang('input', 'ketik');
    pasang('submit', 'kirim');
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') bukaMenu(false);
        if (e.key === 'Enter' && e.target.id === 'input-cari-siswa') cariRiwayatSiswa();
    });
}

window.dataPengeluaranSemua = [];
window.lokasiPengeluaran = 'semua';
window.dataLesSemua = [];

/**
 * Kirim isi formulir. Formulir baru ditutup setelah server menjawab berhasil.
 * Bila gagal, pesannya tampil di formulir dan isian tetap ada.
 */
function kirimFormulir(form, panggil, berhasil) {
    const tombol = form.querySelector('[type="submit"]');
    if (tombol.disabled) return;
    const isi = tombol.innerHTML;
    const pesan = form.querySelector('.pesan-form');
    const selesai = () => { tombol.disabled = false; tombol.innerHTML = isi; };
    pesan.hidden = true;
    tombol.disabled = true;
    tombol.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span> Menyimpan…';
    panggil(server()
        .withSuccessHandler(res => {
            selesai();
            const modalEl = form.closest('.modal');
            modalEl.addEventListener('hidden.bs.modal', () => berhasil(res), { once: true });
            bootstrap.Modal.getOrCreateInstance(modalEl).hide();
        })
        .withFailureHandler(err => {
            selesai();
            pesan.textContent = err.message;
            pesan.hidden = false;
            pesan.scrollIntoView({ block: 'nearest' });
        }));
}

// Handler error umum: matikan loader & tampilkan pesan.
function gagalServer(err) {
    const loader = document.getElementById('loader');
    if (loader) loader.style.display = 'none';
    const pesan = (err && err.message) ? err.message : String(err);
    tampilkanPopUp('Gagal', esc(pesan));
}

// Cegah nilai input angka berubah sendiri saat di-scroll (mouse/touchpad) atau tombol panah.
// Inilah penyebab 3000000 tersimpan menjadi 2999999.
document.addEventListener('wheel', function(e) {
    const el = document.activeElement;
    if (el && el.type === 'number' && e.target === el) el.blur();
}, { passive: true });
document.addEventListener('keydown', function(e) {
    if (e.target && e.target.type === 'number' && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) e.preventDefault();
});

// ==========================================
// CORE NAVIGATION & UTILS
// ==========================================
function tampilkanPopUp(judul, pesan, pdfUrl = null) {
    document.getElementById('pemberitahuanJudul').innerHTML = `<i class="bi bi-info-circle-fill me-2"></i> ${judul}`;
    document.getElementById('pemberitahuanPesan').innerHTML = pesan;
    const btnCetak = document.getElementById('btnModalCetak');
    if (pdfUrl) {
        btnCetak.href = pdfUrl;
        btnCetak.style.display = 'inline-block';
    } else {
        btnCetak.style.display = 'none';
    }
    const modalEl = document.getElementById('pemberitahuanModal');
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
}

// ==========================================
// DASHBOARD
// ==========================================
function loadDashboard() {
    document.getElementById('table-dashboard-body').innerHTML = '<tr><td colspan="3" class="text-center py-4 text-muted"><div class="spinner-border spinner-border-sm me-2"></div>Memuat data...</td></tr>';
    document.getElementById('table-dashboard-pengeluaran-body').innerHTML = '<tr><td colspan="3" class="text-center py-4 text-muted"><div class="spinner-border spinner-border-sm me-2"></div>Memuat data...</td></tr>';

    server()
    .withSuccessHandler(function(data) {
        document.getElementById('stat-tx').innerText = data.totalTx;
        document.getElementById('stat-siswa').innerText = data.totalSiswa;
        document.getElementById('stat-persen').innerText = data.persentase + '%';
        document.getElementById('stat-pengeluaran').innerText = data.totalPengeluaran || 0;

        let tbodyTx = '';
        if(!data.last5 || data.last5.length === 0) tbodyTx = '<tr><td colspan="3" class="text-center py-4 text-muted">Belum ada transaksi.</td></tr>';
        else data.last5.forEach(r => tbodyTx += `<tr><td>${esc(r[1])}</td><td><span class="badge bg-light text-dark border">${esc(r[2])}</span></td><td class="fw-medium text-start">${esc(r[3])}</td></tr>`);
        document.getElementById('table-dashboard-body').innerHTML = tbodyTx;

        let tbodyPeng = '';
        if(!data.last5Pengeluaran || data.last5Pengeluaran.length === 0) tbodyPeng = '<tr><td colspan="3" class="text-center py-4 text-muted">Belum ada pengeluaran.</td></tr>';
        else data.last5Pengeluaran.forEach(r => tbodyPeng += `<tr><td>${esc(r[0])}</td><td class="fw-medium text-start">${esc(r[1])}</td><td>Rp ${Number(r[2]).toLocaleString('id-ID')}</td></tr>`);
        document.getElementById('table-dashboard-pengeluaran-body').innerHTML = tbodyPeng;
    })
    .withFailureHandler(function(err) {
        ['table-dashboard-body', 'table-dashboard-pengeluaran-body'].forEach(id => {
            $id(id).innerHTML = `<tr><td colspan="3" class="text-center text-danger py-4">Gagal memuat data: ${esc(err.message)}</td></tr>`;
        });
    })
    .getDashboardData();
}

// ==========================================
// PEMBAYARAN: DATA LENGKAP & PERMINTAAN DATA
// ==========================================
function loadPembayaranLengkap() {
    $id('body-pembayaran-lengkap').innerHTML =
        '<tr><td colspan="6" class="text-center py-4 text-muted"><div class="spinner-border spinner-border-sm me-2"></div>Memuat data dari server...</td></tr>';
    server()
        .withSuccessHandler(function(data) {
            window.riwayatKuitansi = data || [];
            renderTableCetak();
            renderPembayaranLengkap();
        })
        .withFailureHandler(function(err) {
            $id('body-pembayaran-lengkap').innerHTML =
                `<tr><td colspan="6" class="text-center text-danger py-4">Gagal memuat data: ${esc(err.message)}</td></tr>`;
        })
        .getAllReceipts();
}

function renderPembayaranLengkap() {
    const awal = $id('filter-pembayaran-awal').value;
    const akhir = $id('filter-pembayaran-akhir').value;
    const tAwal = awal ? new Date(awal + 'T00:00:00') : null;
    const tAkhir = akhir ? new Date(akhir + 'T23:59:59') : null;
    const data = (window.riwayatKuitansi || []).filter(r => {
        const d = parseDateObj(r[1]);
        return (!tAwal || d >= tAwal) && (!tAkhir || d <= tAkhir);
    });

    let tbody = '';
    let totalMasuk = 0;
    data.forEach(r => {
        const nominal = parseFloat(r[4]) || 0;
        totalMasuk += nominal;
        tbody += `<tr>
            <td>${esc(r[1])}</td>
            <td>${esc(r[2])}</td>
            <td class="text-start">${esc(r[3])}</td>
            <td class="text-end">Rp ${nominal.toLocaleString('id-ID')}</td>
            <td class="text-center">${esc(r[7])}</td>
            <td class="text-center">${esc(r[8])}</td>
        </tr>`;
    });
    $id('total-pembayaran-lengkap').innerText = 'Rp ' + totalMasuk.toLocaleString('id-ID');
    $id('foot-pembayaran-lengkap').style.display = data.length ? '' : 'none';
    $id('body-pembayaran-lengkap').innerHTML = tbody || '<tr><td colspan="6" class="text-center py-4 text-muted">Tidak ada data pembayaran.</td></tr>';
}

function loadPermintaanDataPembayaran() {
    const ambang = parseFloat(document.getElementById('filter-ambang-pembayaran').value) || 0;
    document.getElementById('body-permintaan-pembayaran').innerHTML = '<tr><td colspan="4" class="text-center py-4 text-muted"><div class="spinner-border spinner-border-sm"></div> Memuat data...</td></tr>';

    server().withSuccessHandler(function(data) {
        let tbody = '';
        let no = 1;
        let filtered = data.filter(d => d.terbayar <= ambang);

        if(filtered.length === 0) {
            tbody = '<tr><td colspan="4" class="text-center py-4 text-muted">Tidak ada siswa dengan kriteria ini.</td></tr>';
            document.getElementById('btn-export-permintaan').style.display = 'none';
        } else {
            filtered.forEach(d => {
                tbody += `<tr>
                    <td>${no++}</td>
                    <td class="text-start">${esc(d.nama)}</td>
                    <td class="text-end">Rp ${Number(d.terbayar).toLocaleString('id-ID')}</td>
                    <td class="text-end">Rp ${Number(d.sisa).toLocaleString('id-ID')}</td>
                </tr>`;
            });
            document.getElementById('btn-export-permintaan').style.display = 'flex';
        }
        document.getElementById('body-permintaan-pembayaran').innerHTML = tbody;
    }).withFailureHandler(gagalServer).getDataSiswaPembayaran();
}

function eksporPermintaanKeExcel() {
    const tabel = document.getElementById("tabelPermintaanPembayaran");
    if (!tabel) return tampilkanPopUp('Peringatan', 'Tabel data tidak ditemukan.');
    const workbook = XLSX.utils.table_to_book(tabel, { sheet: "Permintaan Pembayaran", raw: true });
    XLSX.writeFile(workbook, "Permintaan_Data_Pembayaran_Siswa.xlsx");
}

// ==========================================
// PENGELUARAN & NERACA
// ==========================================
function bukaModalPengeluaran() {
    document.getElementById('form-pengeluaran').reset();
    const asal = $id('editRowIndexPengeluaran');
    asal.value = '';
    asal.dataset.no = '';
    asal.dataset.grup = '';
    $id('judul-form-pengeluaran').textContent = 'Tambah Pengeluaran';
    $id('form-pengeluaran').querySelector('.pesan-form').hidden = true;
    document.getElementById('inputTglPengeluaran').value = hariIni();
    if (window.lokasiPengeluaran !== 'semua') $id('inputLokasiPengeluaran').value = window.lokasiPengeluaran;
    ubahLokasiPengeluaran();
    const modalEl = document.getElementById('modalPengeluaran');
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
}

// ===== Lokasi pengeluaran =====
const LOKASI_UTAMA = ['Padangsidimpuan', 'Sipirok', 'Panyabungan'];

// Tampilkan isian manual hanya jika "Lain-lain" dipilih
function ubahLokasiPengeluaran() {
    const sel = document.getElementById('inputLokasiPengeluaran');
    const lain = document.getElementById('inputLokasiLain');
    if (!sel || !lain) return;
    const isLain = sel.value === 'Lain-lain';
    lain.classList.toggle('d-none', !isLain);
    lain.required = isLain;
    if (!isLain) lain.value = '';
}

function ambilLokasiPengeluaran() {
    const sel = document.getElementById('inputLokasiPengeluaran');
    if (!sel) return '';
    if (sel.value === 'Lain-lain') return document.getElementById('inputLokasiLain').value.trim();
    return sel.value;
}

function isiLokasiPengeluaran(lokasi) {
    const sel = document.getElementById('inputLokasiPengeluaran');
    const lain = document.getElementById('inputLokasiLain');
    if (!sel) return;
    if (!lokasi || lokasi === '-') {
        sel.value = '';
    } else if (LOKASI_UTAMA.includes(lokasi)) {
        sel.value = lokasi;
    } else {
        sel.value = 'Lain-lain';
    }
    ubahLokasiPengeluaran();
    if (sel.value === 'Lain-lain' && lain) lain.value = lokasi;
}

function loadPengeluaran() {
    $id('table-pengeluaran-body').innerHTML = '<tr><td colspan="6" class="text-center py-4 text-muted"><div class="spinner-border spinner-border-sm me-2"></div>Memuat data...</td></tr>';
    $id('foot-pengeluaran').style.display = 'none';

    server()
    .withSuccessHandler(function(data) {
        window.dataPengeluaranSemua = data;
        renderTablePengeluaran();
        if (window.neracaTampil) renderNeraca();
    })
    .withFailureHandler(function(err) {
        $id('table-pengeluaran-body').innerHTML = `<tr><td colspan="6" class="text-center text-danger py-4">Gagal memuat data: ${esc(err.message)}</td></tr>`;
    })
    .getSemuaPengeluaran();
}

function siapkanEditPengeluaran(r) {
    document.getElementById('editRowIndexPengeluaran').value = r.rowIndex;
    $id('editRowIndexPengeluaran').dataset.grup = r.grup;
    $id('judul-form-pengeluaran').textContent = 'Ubah Pengeluaran';
    $id('form-pengeluaran').querySelector('.pesan-form').hidden = true;
    document.getElementById('editRowIndexPengeluaran').dataset.no = (r.noAsli !== undefined ? r.noAsli : '');
    $id('inputTglPengeluaran').value = '';
    let dateParts = r.tanggal.split("/");
    if(dateParts.length === 3) document.getElementById('inputTglPengeluaran').value = `${dateParts[2]}-${dateParts[1]}-${dateParts[0]}`;

    document.getElementById('inputNamaPengeluaran').value = r.nama;
    document.getElementById('inputHargaPengeluaran').value = r.harga;
    isiLokasiPengeluaran(r.lokasi);

    const modalEl = document.getElementById('modalPengeluaran');
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
}

function prosesHapusPengeluaran(r) {
    let modalHtml = document.getElementById('modalKonfirmasiHapus');
    if (!modalHtml) {
        const html = `
        <div class="modal fade" id="modalKonfirmasiHapus" tabindex="-1" aria-hidden="true">
            <div class="modal-dialog modal-dialog-centered">
                <div class="modal-content border-0 shadow">
                    <div class="modal-header bg-danger text-white border-0">
                        <h5 class="modal-title"><i class="bi bi-exclamation-triangle-fill me-2"></i> Konfirmasi Hapus</h5>
                        <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal"></button>
                    </div>
                    <div class="modal-body text-center py-4">
                        <p class="mb-0">Hapus pengeluaran <strong id="nama-dihapus"></strong>? Data yang dihapus tidak dapat dikembalikan dari sini.</p>
                    </div>
                    <div class="modal-footer border-0 justify-content-center">
                        <button type="button" class="btn btn-secondary px-4" data-bs-dismiss="modal">Batal</button>
                        <button type="button" class="btn btn-danger px-4" id="btnConfirmDelete">Hapus</button>
                    </div>
                </div>
            </div>
        </div>`;
        document.body.insertAdjacentHTML('beforeend', html);
    }

    $id('nama-dihapus').textContent = `${r.nama} (${r.tanggal}, ${r.lokasi}, Rp ${Number(r.harga).toLocaleString('id-ID')})`;
    const modalEl = document.getElementById('modalKonfirmasiHapus');
    const modal = bootstrap.Modal.getOrCreateInstance(modalEl);

    document.getElementById('btnConfirmDelete').onclick = function() {
        modal.hide();
        document.getElementById('loader').style.display = 'block';
        server()
        .withSuccessHandler(function(res) {
            document.getElementById('loader').style.display = 'none';
            tampilkanPopUp('Berhasil', 'Data pengeluaran berhasil dihapus.');
            loadPengeluaran();
        })
        .withFailureHandler(function(err) { gagalServer(err); loadPengeluaran(); })
        .hapusPengeluaran(r.grup, r.rowIndex, r.noAsli);
    };

    modal.show();
}

function handlePengeluaranSubmit(e) {
    e.preventDefault();
    const asal = $id('editRowIndexPengeluaran');
    const mengubah = !!asal.value;
    const data = {
        grup: asal.dataset.grup || '',
        rowIndex: asal.value,
        no: asal.dataset.no || '',
        tanggal: $id('inputTglPengeluaran').value,
        nama: $id('inputNamaPengeluaran').value.trim(),
        harga: $id('inputHargaPengeluaran').value,
        lokasi: ambilLokasiPengeluaran()
    };
    kirimFormulir($id('form-pengeluaran'), s => mengubah ? s.updatePengeluaran(data) : s.simpanPengeluaran(data), () => {
        tampilkanPopUp('Berhasil', mengubah ? 'Data pengeluaran berhasil diubah.' : 'Data pengeluaran berhasil direkam.');
        loadPengeluaran();
    });
}

/** Pilihan lokasi di atas tabel, beserta jumlah catatannya. Tiap lokasi disimpan di sheet sendiri. */
function renderPilLokasi() {
    const semua = window.dataPengeluaranSemua || [];
    const pilihan = [['semua', 'Semua Lokasi']].concat(LOKASI_UTAMA.concat('Lain-lain').map(l => [l, l]));
    $id('pil-lokasi-pengeluaran').innerHTML = pilihan.map(([nilai, teks]) => {
        const jumlah = nilai === 'semua' ? semua.length : semua.filter(r => r.grup === nilai).length;
        return `<button type="button" class="pil-lokasi" data-klik="lokasi-pengeluaran" data-lokasi="${nilai}" aria-pressed="${nilai === window.lokasiPengeluaran}">${teks} <em>${jumlah}</em></button>`;
    }).join('');
}

function renderTablePengeluaran() {
    renderPilLokasi();
    const batas = document.getElementById('batas-pengeluaran').value;
    const lokasi = window.lokasiPengeluaran;
    let daftar = window.dataPengeluaranSemua || [];
    if (lokasi !== 'semua') daftar = daftar.filter(r => r.grup === lokasi);
    // Total dihitung dari semua catatan pada lokasi itu, bukan hanya baris yang sedang ditampilkan.
    const totalUangKeluar = daftar.reduce((n, r) => n + (parseFloat(r.harga) || 0), 0);
    
    let limit = daftar.length;
    if (batas !== 'semua') limit = Math.min(parseInt(batas), daftar.length);

    let tbody = '';

    if (limit === 0) {
        tbody = '<tr><td colspan="6" class="text-center py-4 text-muted">Belum ada pengeluaran di lokasi ini.</td></tr>';
        document.getElementById('foot-pengeluaran').style.display = 'none';
    } else {
        for (let i = 0; i < limit; i++) {
            const r = daftar[i];
            tbody += `<tr>
                <td>${i + 1}</td>
                <td>${esc(r.tanggal)}</td>
                <td class="text-start">${esc(r.nama)}</td>
                <td><span class="badge bg-light text-dark border">${esc(r.lokasi || '-')}</span></td>
                <td>Rp ${Number(r.harga).toLocaleString('id-ID')}</td>
                <td>
                    <button class="btn btn-sm btn-action me-1" data-klik="edit-pengeluaran" data-baris="${esc(r.grup)}:${r.rowIndex}" aria-label="Ubah"><i class="bi bi-pencil"></i> Ubah</button>
                    <button class="btn btn-sm btn-danger rounded-2 text-white" data-klik="hapus-pengeluaran" data-baris="${esc(r.grup)}:${r.rowIndex}" aria-label="Hapus"><i class="bi bi-trash"></i></button>
                </td>
            </tr>`;
        }
        $id('label-total-pengeluaran').textContent = (lokasi === 'semua' ? 'Jumlah Uang Keluar' : 'Jumlah Uang Keluar ' + lokasi) + (daftar.length > limit ? ` (${daftar.length} catatan)` : '') + ':';
        document.getElementById('total-pengeluaran').innerText = 'Rp ' + Number(totalUangKeluar).toLocaleString('id-ID');
        document.getElementById('foot-pengeluaran').style.display = '';
    }
    document.getElementById('table-pengeluaran-body').innerHTML = tbody;
}

function parseDateObj(tglStr) {
    if(!tglStr) return new Date(0);
    let p = String(tglStr).split('/');
    if (p.length === 3) return new Date(p[2], p[1]-1, p[0]);
    return new Date(tglStr);
}

function loadNeraca() {
    // Tampilkan teks loading
    document.getElementById('body-neraca').innerHTML = '<tr><td colspan="5" class="text-center py-4 text-muted"><div class="spinner-border spinner-border-sm me-2"></div>Memuat neraca...</td></tr>';

    let p1 = new Promise((resolve) => {
        if(window.riwayatKuitansi && window.riwayatKuitansi.length > 0) resolve();
        else server().withSuccessHandler(d => { window.riwayatKuitansi = d || []; resolve(); }).withFailureHandler(err => { gagalServer(err); window.riwayatKuitansi = []; resolve(); }).getAllReceipts();
    });

    let p2 = new Promise((resolve) => {
        if(window.dataPengeluaranSemua && window.dataPengeluaranSemua.length > 0) resolve();
        else server().withSuccessHandler(d => { window.dataPengeluaranSemua = d || []; resolve(); }).withFailureHandler(err => { gagalServer(err); window.dataPengeluaranSemua = []; resolve(); }).getSemuaPengeluaran();
    });

    Promise.all([p1, p2]).then(() => {
        renderNeraca();
    });
}

// Lokasi neraca: Padangsidimpuan = pemasukan + pengeluaran (tabel lengkap).
// Lokasi lain = hanya pengeluaran lokasi tsb (kolom Pemasukan disembunyikan).
function ambilLokasiNeraca() {
    const el = document.getElementById('filter-neraca-lokasi');
    return el ? el.value : 'Padangsidimpuan';
}

function cocokLokasiNeraca(lokasiData, filter) {
    const lok = (lokasiData || '').trim();
    // Data lama tanpa lokasi ("-") dianggap pengeluaran Padangsidimpuan (cabang utama).
    if (filter === 'Padangsidimpuan') return lok === 'Padangsidimpuan' || lok === '' || lok === '-';
    if (filter === 'Lain-lain') return lok !== '' && lok !== '-' && !LOKASI_UTAMA.includes(lok);
    return lok === filter;
}

window.neracaTampil = false;
function renderNeraca() {
    window.neracaTampil = true;
    const tglAwalVal = document.getElementById('filter-neraca-awal').value;
    const tglAkhirVal = document.getElementById('filter-neraca-akhir').value;
    const lokasi = ambilLokasiNeraca();
    const denganPemasukan = (lokasi === 'Padangsidimpuan');

    let tglAwal = tglAwalVal ? new Date(tglAwalVal + 'T00:00:00') : null;
    let tglAkhir = tglAkhirVal ? new Date(tglAkhirVal + 'T23:59:59') : null;

    // Header tabel menyesuaikan lokasi
    const thead = document.getElementById('head-neraca');
    if (thead) {
        thead.innerHTML = `<tr>
            <th width="5%">No</th>
            <th width="15%">Tanggal Transaksi</th>
            <th width="${denganPemasukan ? 40 : 55}%" class="text-start">Nama Transaksi</th>
            ${denganPemasukan ? '<th width="20%" class="text-end">Pemasukan (Rp)</th>' : ''}
            <th width="${denganPemasukan ? 20 : 25}%" class="text-end">Pengeluaran (Rp)</th>
        </tr>`;
    }
    const jmlKolom = denganPemasukan ? 5 : 4;

    let allData = [];

    if (denganPemasukan) {
        (window.riwayatKuitansi || []).forEach(r => {
            allData.push({
                tanggal: r[1],
                dateObj: parseDateObj(r[1]),
                nama: "Pembayaran Bimbingan a.n. " + r[3],
                pemasukan: parseFloat(r[4]) || 0,
                pengeluaran: 0
            });
        });
    }

    (window.dataPengeluaranSemua || []).forEach(r => {
        if (!cocokLokasiNeraca(r.lokasi, lokasi)) return;
        const tampilLokasi = (lokasi === 'Lain-lain' && r.lokasi) ? ' (' + r.lokasi + ')' : '';
        allData.push({
            tanggal: r.tanggal,
            dateObj: parseDateObj(r.tanggal),
            nama: r.nama + tampilLokasi,
            pemasukan: 0,
            pengeluaran: parseFloat(r.harga) || 0
        });
    });

    allData.sort((a, b) => a.dateObj - b.dateObj);

    let saldoSebelumnya = 0;
    let filteredData = [];
    let totalPemasukan = 0;
    let totalPengeluaran = 0;

    allData.forEach(d => {
        if (tglAwal && d.dateObj < tglAwal) {
            saldoSebelumnya += (d.pemasukan - d.pengeluaran);
        } else if (tglAkhir && d.dateObj > tglAkhir) {
            // di luar rentang akhir, abaikan
        } else {
            filteredData.push(d);
        }
    });

    let tbody = '';
    let no = 1;

    // Baris saldo awal hanya relevan jika ada pemasukan (Padangsidimpuan)
    if (tglAwal && denganPemasukan) {
        tbody += `<tr class="table-info fw-bold">
            <td>-</td>
            <td>-</td>
            <td class="text-start text-dark">Sisa Saldo Sebelum Periode Ini</td>
            <td class="text-end text-success">Rp ${Number(Math.max(0, saldoSebelumnya)).toLocaleString('id-ID')}</td>
            <td class="text-end text-danger">Rp ${Number(Math.abs(Math.min(0, saldoSebelumnya))).toLocaleString('id-ID')}</td>
        </tr>`;
        totalPemasukan += Math.max(0, saldoSebelumnya);
        totalPengeluaran += Math.abs(Math.min(0, saldoSebelumnya));
    }

    if (filteredData.length === 0) {
        tbody += `<tr><td colspan="${jmlKolom}" class="text-center py-4 text-muted">Tidak ada transaksi pada periode ini.</td></tr>`;
    } else {
        filteredData.forEach(d => {
            tbody += `<tr>
                <td>${no++}</td>
                <td>${esc(d.tanggal)}</td>
                <td class="text-start">${esc(d.nama)}</td>
                ${denganPemasukan ? `<td class="text-end text-success">Rp ${Number(d.pemasukan).toLocaleString('id-ID')}</td>` : ''}
                <td class="text-end text-danger">Rp ${Number(d.pengeluaran).toLocaleString('id-ID')}</td>
            </tr>`;
            totalPemasukan += d.pemasukan;
            totalPengeluaran += d.pengeluaran;
        });
    }

    document.getElementById('body-neraca').innerHTML = tbody;

    let tfoot;
    if (denganPemasukan) {
        tfoot = `<tr>
            <td colspan="3" class="text-end"><b class="label-total">Total Keseluruhan</b></td>
            <td class="text-end text-success nilai-total"><b>Rp ${Number(totalPemasukan).toLocaleString('id-ID')}</b></td>
            <td class="text-end text-danger nilai-total"><b>Rp ${Number(totalPengeluaran).toLocaleString('id-ID')}</b></td>
        </tr>
        <tr class="table-warning">
            <td colspan="3" class="text-end fs-5"><b class="label-total">Saldo Akhir</b></td>
            <td colspan="2" class="text-center fs-5 text-dark nilai-total"><b>Rp ${Number(totalPemasukan - totalPengeluaran).toLocaleString('id-ID')}</b></td>
        </tr>`;
    } else {
        tfoot = `<tr class="table-warning">
            <td colspan="3" class="text-end fs-5"><b class="label-total">Total Pengeluaran ${esc(lokasi)}</b></td>
            <td class="text-end fs-5 text-danger nilai-total"><b>Rp ${Number(totalPengeluaran).toLocaleString('id-ID')}</b></td>
        </tr>`;
    }

    document.getElementById('foot-neraca').innerHTML = tfoot;
    document.getElementById('btn-export-neraca').style.display = 'flex';
}

function eksporNeracaKeExcel() {
    const tabel = document.getElementById("tabelNeraca");
    if (!tabel) return tampilkanPopUp('Peringatan', 'Tabel data tidak ditemukan.');
    const workbook = XLSX.utils.table_to_book(tabel, { sheet: "Neraca", raw: true });

    const ta = document.getElementById('filter-neraca-awal').value;
    const tk = document.getElementById('filter-neraca-akhir').value;
    const namaFile = `Neraca_Keuangan_${ambilLokasiNeraca()}_${ta}_sd_${tk}.xlsx`;

    XLSX.writeFile(workbook, namaFile);
}

// ==========================================
// HITUNG LES TUTOR
// ==========================================
function bukaModalLes() {
    // 1. Reset form dan set tanggal ke hari ini
    document.getElementById('form-les').reset();
    $id('form-les').querySelector('.pesan-form').hidden = true;
    document.getElementById('lesTanggal').value = hariIni();

    // 2. Kosongkan input siswa diskusi (jika sebelumnya terisi)
    const inputSiswaLama = document.getElementById('lesSiswaDiskusi');
    if (inputSiswaLama) inputSiswaLama.value = '';

    // 3. Pasang event listener untuk perubahan jenis kegiatan (Les / Diskusi)
    const jenisSelect = document.getElementById('lesJenis');
    if (jenisSelect) {
        jenisSelect.removeEventListener('change', ubahTampilanFormLes);
        jenisSelect.addEventListener('change', ubahTampilanFormLes);
    }

    // 4. Pastikan tampilan awal sesuai dengan pilihan default dropdown
    ubahTampilanFormLes();

    // 5. Tampilkan Modal
    const modalEl = document.getElementById('modalLes');
    bootstrap.Modal.getOrCreateInstance(modalEl).show();

    // 6. Ambil data dropdown dari server
    server().withSuccessHandler(function(res) {
        const grupSelect = document.getElementById('lesGrup');
        const waktuSelect = document.getElementById('lesWaktu');
        const pengajarSelect = document.getElementById('lesPengajar');

        if (grupSelect) {
            grupSelect.innerHTML = '<option value="" disabled selected>-- Pilih Grup --</option>';
            res.grups.forEach(g => grupSelect.innerHTML += `<option value="${esc(g)}">${esc(g)}</option>`);
        }

        if (waktuSelect) {
            waktuSelect.innerHTML = '<option value="" disabled selected>-- Pilih Waktu --</option>';
            res.waktus.forEach(w => waktuSelect.innerHTML += `<option value="${esc(w)}">${esc(w)}</option>`);
        }

        if (pengajarSelect) {
            pengajarSelect.innerHTML = '<option value="" disabled selected>-- Pilih Pengajar --</option>';
            res.pengajars.forEach(p => pengajarSelect.innerHTML += `<option value="${esc(p)}">${esc(p)}</option>`);
        }
    }).withFailureHandler(gagalServer).getDropdownDataLes();
}

function ubahTampilanFormLes() {
    // Ambil elemen-elemen yang dibutuhkan
    const jenis = document.getElementById('lesJenis').value;
    const grupSelect = document.getElementById('lesGrup');
    const siswaInput = document.getElementById('lesSiswaDiskusi');
    const waktu = document.getElementById('lesWaktu');
    const labelGrup = document.getElementById('labelLesGrup');

    // Pada HTML Anda, option valuenya adalah "Diskusi"
    if (jenis === 'Diskusi') {
        if (labelGrup) labelGrup.innerText = 'Nama Siswa'; // Label diubah ke Siswa

        // Sembunyikan dropdown Grup & hapus status wajib isinya
        if (grupSelect) {
            grupSelect.classList.add('d-none');
            grupSelect.required = false;
        }

        // Munculkan input text Siswa & jadikan wajib isi
        if (siswaInput) {
            siswaInput.classList.remove('d-none');
            siswaInput.required = true;
        }

        // Nonaktifkan pilihan waktu jika diskusi
        if (waktu) waktu.disabled = true;

    } else {
        if (labelGrup) labelGrup.innerText = 'Nama Grup'; // Kembalikan ke Grup

        // Munculkan kembali dropdown Grup
        if (grupSelect) {
            grupSelect.classList.remove('d-none');
            grupSelect.required = true;
        }

        // Sembunyikan input Siswa
        if (siswaInput) {
            siswaInput.classList.add('d-none');
            siswaInput.required = false;
        }

        // Aktifkan kembali pilihan waktu
        if (waktu) waktu.disabled = false;
    }
}

function loadDataLes() {
    const bodyLes = document.getElementById('table-les-body');
    const bodyDiskusi = document.getElementById('table-diskusi-body');

    if (bodyLes) bodyLes.innerHTML = '<tr><td colspan="6" class="text-center py-4 text-muted"><div class="spinner-border spinner-border-sm me-2"></div>Memuat data les...</td></tr>';
    if (bodyDiskusi) bodyDiskusi.innerHTML = '<tr><td colspan="4" class="text-center py-4 text-muted"><div class="spinner-border spinner-border-sm me-2"></div>Memuat data diskusi...</td></tr>';

    server()
        .withSuccessHandler(function(data) {
            window.dataLesSemua = data || [];
            renderTableLes();
        })
        .withFailureHandler(function(err) {
            const pesanGagal = `<tr><td colspan="6" class="text-center text-danger py-4">Gagal memuat: ${esc(err.message)}</td></tr>`;
            if (bodyLes) bodyLes.innerHTML = pesanGagal;
            if (bodyDiskusi) bodyDiskusi.innerHTML = pesanGagal;
        })
        .getSemuaDataLes();
}

function renderTableLes() {
    if (!window.dataLesSemua) return;

    const bodyLes = document.getElementById('table-les-body');
    const bodyDiskusi = document.getElementById('table-diskusi-body');
    const selectBatas = document.getElementById('batas-les');
    const batas = selectBatas ? selectBatas.value.toLowerCase() : '10';

    const dataDiskusi = window.dataLesSemua.filter(item => {
        const j = (item.jenis || '').toString().toLowerCase().trim();
        return j === 'diskusi' || j === 'sesi diskusi';
    });

    const dataReguler = window.dataLesSemua.filter(item => {
        const j = (item.jenis || '').toString().toLowerCase().trim();
        return j !== 'diskusi' && j !== 'sesi diskusi';
    });

    let limitDiskusi = dataDiskusi.length;
    let limitReguler = dataReguler.length;

    if (batas !== 'semua') {
        const angkaBatas = parseInt(batas) || 10;
        limitDiskusi = Math.min(angkaBatas, dataDiskusi.length);
        limitReguler = Math.min(angkaBatas, dataReguler.length);
    }

    let htmlLes = '';
    for (let i = 0; i < limitReguler; i++) {
        const item = dataReguler[i];
        htmlLes += `<tr>
            <td>${i + 1}</td>
            <td>${esc(item.tanggal || '-')}</td>
            <td>${esc(item.grup || '-')}</td>
            <td>${esc(item.lokasi || '-')}</td>
            <td>${esc(item.waktu || '-')}</td>
            <td>${esc(item.pengajar || '-')}</td>
        </tr>`;
    }

    let htmlDiskusi = '';
    for (let i = 0; i < limitDiskusi; i++) {
        const item = dataDiskusi[i];
        htmlDiskusi += `<tr>
            <td>${i + 1}</td>
            <td>${esc(item.tanggal || '-')}</td>
            <td>${esc(item.grup || item.siswa || '-')}</td>
            <td>${esc(item.pengajar || '-')}</td>
        </tr>`;
    }

    if (bodyLes) bodyLes.innerHTML = htmlLes || '<tr><td colspan="6" class="text-center py-4 text-muted">Belum ada data jadwal les reguler.</td></tr>';
    if (bodyDiskusi) bodyDiskusi.innerHTML = htmlDiskusi || '<tr><td colspan="4" class="text-center py-4 text-muted">Belum ada data sesi diskusi.</td></tr>';
}

function renderRekapTutor() {
    if (!window.dataLesSemua) return;

    const thead = document.querySelector('#tabelRekapTutor thead');
    const tbody = document.getElementById('table-rekap-tutor-body');

    const tglAwalStr = document.getElementById('filter-rekap-awal').value;
    const tglAkhirStr = document.getElementById('filter-rekap-akhir').value;

    if (!tglAwalStr || !tglAkhirStr) {
        tbody.innerHTML = '<tr><td colspan="10" class="text-center py-4 text-danger fw-bold">Silakan pilih Rentang Awal dan Rentang Akhir terlebih dahulu!</td></tr>';
        return;
    }

    const tglAwal = new Date(tglAwalStr);
    const tglAkhir = new Date(tglAkhirStr);
    tglAwal.setHours(0, 0, 0, 0);
    tglAkhir.setHours(23, 59, 59, 999);

    const dataFiltered = window.dataLesSemua.filter(item => {
        if (!item.tanggal) return false;
        const parts = item.tanggal.split('/');
        let itemDate = (parts.length === 3) ? new Date(parts[2], parts[1] - 1, parts[0]) : new Date(item.tanggal);
        return itemDate >= tglAwal && itemDate <= tglAkhir;
    });

    if (dataFiltered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="10" class="text-center py-4 text-muted">Tidak ada data mengajar pada rentang tanggal tersebut.</td></tr>';
        return;
    }

    const lokasiSet = new Set();
    window.dataLesSemua.forEach(item => {
        if (item.jenis !== 'Diskusi' && item.jenis !== 'Sesi Diskusi' && item.lokasi) {
            lokasiSet.add(item.lokasi);
        }
    });
    const listLokasi = Array.from(lokasiSet).sort();

    const rekapMap = {};
    dataFiltered.forEach(item => {
        const tutor = item.pengajar;
        if (!tutor) return;

        if (!rekapMap[tutor]) {
            rekapMap[tutor] = { jumlahLes: 0, diskusi: 0 };
            listLokasi.forEach(loc => rekapMap[tutor][loc] = 0);
        }

        if (item.jenis === 'Diskusi' || item.jenis === 'Sesi Diskusi') {
            rekapMap[tutor].diskusi += 1;
        } else {
            rekapMap[tutor].jumlahLes += 1;
            if (item.lokasi && rekapMap[tutor][item.lokasi] !== undefined) {
                rekapMap[tutor][item.lokasi] += 1;
            }
        }
    });

    let theadHTML = `
        <tr class="text-center align-middle">
            <th rowspan="2" width="5%">No</th>
            <th rowspan="2" class="text-start" width="25%">Nama Pengajar</th>
            <th colspan="${listLokasi.length || 1}" class="bg-light">Rekap Les</th>
            <th rowspan="2" width="12%" style="background-color: rgba(32, 201, 151, 0.1);">Jumlah Les</th>
            <th rowspan="2" width="12%" style="background-color: rgba(32, 201, 151, 0.1);">Diskusi</th>
        </tr>
        <tr class="text-center align-middle bg-light">
    `;

    if (listLokasi.length > 0) {
        listLokasi.forEach(loc => { theadHTML += `<th>${esc(loc)}</th>`; });
    } else {
        theadHTML += `<th>-</th>`;
    }
    theadHTML += `</tr>`;
    thead.innerHTML = theadHTML;

    let tbodyHTML = '';
    let no = 1;
    const sortedTutors = Object.keys(rekapMap).sort();

    sortedTutors.forEach(tutor => {
        const dataTutor = rekapMap[tutor];
        tbodyHTML += `<tr>
            <td class="text-center">${no++}</td>
            <td class="text-start fw-bold">${esc(tutor)}</td>`;

        if (listLokasi.length > 0) {
            listLokasi.forEach(loc => { tbodyHTML += `<td class="text-center">${dataTutor[loc] || 0}</td>`; });
        } else {
            tbodyHTML += `<td class="text-center">0</td>`;
        }

        tbodyHTML += `
            <td class="text-center fw-bold text-success">${dataTutor.jumlahLes}</td>
            <td class="text-center fw-bold text-success">${dataTutor.diskusi}</td>
        </tr>`;
    });

    tbody.innerHTML = tbodyHTML;
}

// ==========================================
// SUBMIT DATA LES (MENCEGAH WEB HANG)
// ==========================================
function handleLesSubmit(e) {
    e.preventDefault();
    const data = {
        jenis: $id('lesJenis').value,
        tanggal: $id('lesTanggal').value,
        grup: $id('lesGrup').value,
        siswaDiskusi: $id('lesSiswaDiskusi').value,
        waktu: $id('lesWaktu').value,
        pengajar: $id('lesPengajar').value
    };
    kirimFormulir($id('form-les'), s => s.simpanDataLes(data), () => {
        tampilkanPopUp('Berhasil', 'Data les berhasil disimpan.');
        loadDataLes();
    });
}

// ==========================================
// REKAP PRESENSI SISWA (CLIENT-SIDE)
// ==========================================
window.currentPresensiData = [];

// 1. Inisialisasi dropdown grup (Panggil saat halaman diload/dirender)
function initPresensi() {
    server()
    .withSuccessHandler(function(res) {
        const pilihan = $id('presensi-grup');
        const terpilih = pilihan.value;
        pilihan.innerHTML = '<option value="" disabled selected>Pilih Grup / Kelas...</option>'
            + (res.grups || []).map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join('');
        // Grup yang sedang dibuka tetap terpilih saat menu ini dibuka lagi.
        if (terpilih && res.grups.includes(terpilih)) { pilihan.value = terpilih; loadDataPresensi(); }
    })
    .withFailureHandler(gagalServer)
    .getDropdownDataLes();
}

// Grup, tanggal, dan sesi yang daftarnya sedang tampil. Yang disimpan selalu mengikuti ini.
window.presensiTampil = null;
let urutanPresensi = 0;

function loadDataPresensi() {
    const grup = $id('presensi-grup').value;
    const sesi = $id('presensi-sesi').value;
    if (!$id('presensi-tanggal').value) $id('presensi-tanggal').value = hariIni();
    const tgl = $id('presensi-tanggal').value;
    if (!grup) { tampilkanPopUp('Peringatan', 'Silakan pilih grup terlebih dahulu.'); return; }

    // Bila pilihan diganti sebelum jawaban datang, hanya jawaban terakhir yang dipakai.
    const urutan = ++urutanPresensi;
    window.presensiTampil = null;
    $id('btn-simpan-presensi').disabled = true;
    $id('loader').style.display = 'block';
    server()
    .withSuccessHandler(function(res) {
        if (urutan !== urutanPresensi) return;
        $id('loader').style.display = 'none';
        window.presensiTampil = { grup, tgl, sesi };
        renderPresensiHarian(res.listSiswa, grup, res.isLocked, sesi);
        $id('presensi-tabel-container').style.display = 'block';
        loadRekapDataOnly();
    })
    .withFailureHandler(function(err) {
        if (urutan !== urutanPresensi) return;
        $id('loader').style.display = 'none';
        tampilkanPopUp('Gagal', 'Data presensi belum dapat dimuat. ' + esc(err.message));
    })
    .getSiswaPresensiDanStatus(grup, tgl, sesi);
}

// 3. Render tabel harian ke UI
function renderPresensiHarian(siswaList, namaGrup, isLocked = false, sesi = '') {
    const tbodyHarian = document.getElementById('table-presensi-harian-body');
    window.currentPresensiData = [];
    let htmlHarian = '';

    const btnSimpan = document.querySelector('#btn-simpan-presensi');

    if(!siswaList || siswaList.length === 0) {
        tbodyHarian.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4">Data siswa tidak ditemukan di grup ini.</td></tr>';
        if (btnSimpan) {
            btnSimpan.disabled = true;
            btnSimpan.innerHTML = '<i class="bi bi-save me-2"></i> Simpan Kehadiran';
            btnSimpan.className = 'btn btn-secondary px-4 py-2 shadow-sm';
        }
        return;
    }

    siswaList.forEach((siswa, index) => {
        let statusHadir = siswa.status || 'Hadir';
        window.currentPresensiData.push({ nama: siswa.nama, status: statusHadir });

        let btnHadirHtml = '';

        if (isLocked) {
            if (statusHadir.toLowerCase() === 'hadir') {
                btnHadirHtml = `<button class="btn btn-sm btn-success fw-bold w-100 rounded-2" disabled><i class="bi bi-check-circle me-1"></i> Hadir</button>`;
            } else {
                btnHadirHtml = `<button class="btn btn-sm btn-danger fw-bold w-100 rounded-2" disabled><i class="bi bi-x-circle me-1"></i> ${esc(statusHadir)}</button>`;
            }
        } else {
            if (statusHadir.toLowerCase() === 'hadir') {
                btnHadirHtml = `<button class="btn btn-sm btn-success fw-bold w-100 rounded-2 btn-toggle-hadir" data-klik="toggle-hadir" data-indeks="${index}"><i class="bi bi-check-circle me-1"></i> Hadir</button>`;
            } else {
                btnHadirHtml = `<button class="btn btn-sm btn-danger fw-bold w-100 rounded-2 btn-toggle-hadir" data-klik="toggle-hadir" data-indeks="${index}"><i class="bi bi-x-circle me-1"></i> ${esc(statusHadir)}</button>`;
            }
        }

        let statusSimpanHtml = isLocked ? '<span class="badge bg-success"><i class="bi bi-lock-fill me-1"></i> Terkunci</span>' : '<span class="badge bg-secondary">Belum Disimpan</span>';

        htmlHarian += `
            <tr>
                <td class="text-center">${index + 1}</td>
                <td class="fw-semibold text-start">${esc(siswa.nama)}</td>
                <td class="text-center berulang"><span class="badge bg-light text-dark border">${esc(namaGrup)}</span></td>
                <td class="text-center berulang"><span class="badge bg-light text-dark border">${esc(sesi || 'Belum Dipilih')}</span></td>
                <td class="text-center">
                    ${btnHadirHtml}
                </td>
                <td class="text-center status-simpan-cell" id="status-simpan-${index}">
                    ${statusSimpanHtml}
                </td>
            </tr>`;
    });

    tbodyHarian.innerHTML = htmlHarian;

    // Atur state tombol Simpan
    if (btnSimpan) {
        if (isLocked) {
            btnSimpan.disabled = true;
            btnSimpan.innerHTML = '<i class="bi bi-lock-fill me-2"></i> Data Terkunci';
            btnSimpan.className = 'btn btn-secondary px-4 py-2 shadow-sm';
        } else {
            btnSimpan.disabled = false;
            btnSimpan.innerHTML = '<i class="bi bi-save me-2"></i> Simpan Kehadiran';
            // btn-primary sekarang akan berwarna hijau sesuai CSS yang ditambahkan
            btnSimpan.className = 'btn btn-primary px-4 py-2 shadow-sm';
        }
    }
}

// 4. Mengganti status kehadiran saat tombol di-klik
function toggleKehadiran(index, btnElement) {
    let isHadir = window.currentPresensiData[index].status === 'Hadir';
    if (isHadir) {
        window.currentPresensiData[index].status = 'Tidak Hadir';
        btnElement.classList.replace('btn-success', 'btn-danger');
        btnElement.innerHTML = '<i class="bi bi-x-circle me-1"></i> Tidak Hadir';
    } else {
        window.currentPresensiData[index].status = 'Hadir';
        btnElement.classList.replace('btn-danger', 'btn-success');
        btnElement.innerHTML = '<i class="bi bi-check-circle me-1"></i> Hadir';
    }
}

// 5. Menyimpan data harian ke server
function simpanKehadiranHarian() {
    const tampil = window.presensiTampil;
    if (!tampil || !tampil.sesi) {
        tampilkanPopUp('Peringatan', 'Pilih sesi (les) terlebih dahulu.');
        return;
    }

    document.getElementById('loader').style.display = 'block';
    const btnSimpanPresensi = document.querySelector('#btn-simpan-presensi');
    if (btnSimpanPresensi) btnSimpanPresensi.disabled = true; // cegah klik ganda

    // Payload lengkap untuk server
    const payload = {
        tanggal: tampil.tgl,
        grup: tampil.grup,
        sesi: tampil.sesi,
        siswa: window.currentPresensiData
    };

    server()
    .withSuccessHandler(function(res) {
        document.getElementById('loader').style.display = 'none';

        tampilkanPopUp('Berhasil', 'Data Kehadiran harian berhasil disimpan ke sistem.');

        // Memuat ulang data agar merubah UI menjadi state 'Terkunci' (Locked)
        loadDataPresensi();
    })
    .withFailureHandler(function(err) {
        document.getElementById('loader').style.display = 'none';
        if (btnSimpanPresensi) btnSimpanPresensi.disabled = false; // tanda hadir yang sudah diisi tetap ada
        tampilkanPopUp('Gagal', 'Kehadiran belum tersimpan. ' + esc(err.message));
    })
    .simpanPresensiHarian(payload);
}

// 6. Render tabel rekap (persentase)
function renderRekapTableOnly(rekapList, namaGrup) {
    const tbodyRekap = document.getElementById('table-presensi-rekap-body');
    let htmlRekap = '';

    if(!rekapList || rekapList.length === 0) {
        tbodyRekap.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4">Belum ada data presensi untuk grup dan rentang tanggal ini.</td></tr>';
        return;
    }

    rekapList.forEach((r, index) => {
        const persentaseNum = parseInt(r.persentase);
        let badgeClass = 'bg-success';
        if(persentaseNum < 50) badgeClass = 'bg-danger';
        else if(persentaseNum < 75) badgeClass = 'bg-warning text-dark';

        htmlRekap += `
            <tr>
                <td class="text-center">${index + 1}</td>
                <td class="fw-semibold text-start">${esc(r.nama)}</td>
                <td class="text-center berulang"><span class="badge bg-light text-dark border">${esc(namaGrup)}</span></td>
                <td class="fw-bold text-center">${r.total}</td>
                <td class="fw-bold text-success text-center">${r.hadir}</td>
                <td class="text-center"><span class="badge ${badgeClass}">${esc(r.persentase)}</span></td>
            </tr>`;
    });

    tbodyRekap.innerHTML = htmlRekap;
}

// 7. Memuat ulang rekap ketika dropdown filter bulan diganti
function loadRekapDataOnly() {
    const grup = document.getElementById('presensi-grup').value;
    const rAwal = document.getElementById('rekap-tgl-awal') ? document.getElementById('rekap-tgl-awal').value : "";
    const rAkhir = document.getElementById('rekap-tgl-akhir') ? document.getElementById('rekap-tgl-akhir').value : "";

    if(!grup) { tampilkanPopUp('Peringatan', 'Silakan pilih grup terlebih dahulu.'); return; }
    if(rAwal && rAkhir && rAwal > rAkhir) { tampilkanPopUp('Peringatan', 'Tanggal Awal tidak boleh setelah tanggal Akhir.'); return; }

    document.getElementById('table-presensi-rekap-body').innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4"><div class="spinner-border spinner-border-sm me-2"></div>Memuat ulang data...</td></tr>';

    server()
    .withSuccessHandler(function(rekapList) {
        if (grup !== $id('presensi-grup').value) return;
        renderRekapTableOnly(rekapList, grup);
    })
    .withFailureHandler(function(err){
        console.error("Gagal memuat rekap: " + err.message);
        document.getElementById('table-presensi-rekap-body').innerHTML = `<tr><td colspan="6" class="text-center text-danger py-4">Gagal memuat rekap data.</td></tr>`;
    })
    .getRekapKehadiran(grup, rAwal, rAkhir);
}

// 8. Ekspor Tabel Rekap ke Excel secara Lokal
function eksporTabelKeExcel() {
    const tabel = document.getElementById("tabelRekapKehadiran"); // Pastikan ID ini ada di table <table> HTML Anda
    if (!tabel) {
        tampilkanPopUp("Peringatan", "Tabel data tidak ditemukan!");
        return;
    }

    try {
        const workbook = XLSX.utils.table_to_book(tabel, { sheet: "Rekap Kehadiran", raw: true });
        const tanggalHariIni = new Date().toLocaleDateString("id-ID").replace(/\//g, "-");
        const grup = document.getElementById('presensi-grup').value || "Semua_Grup";
        const namaFile = `Rekap_Kehadiran_${grup}_${tanggalHariIni}.xlsx`;

        XLSX.writeFile(workbook, namaFile);
    } catch (error) {
        tampilkanPopUp("Error", 'Modul Excel belum selesai dimuat. Tunggu sebentar, lalu coba lagi.');
        console.error(error);
    }
}

// ==========================================
// PEMBAYARAN KUITANSI
// ==========================================
function toggleCicilan() {
    const jenis = document.getElementById('jenisPembayaran').value;
    document.getElementById('grup-cicilan').style.display = (jenis === 'Cicilan') ? 'block' : 'none';
}

function resetAll() {
    document.getElementById('form-pembayaran').reset();
    document.getElementById('grup-biaya').style.display = 'block';
    document.getElementById('biayaBimbingan').required = true;
    window.siswaForm = null;
    bersihkanCatatanNominal();
    $id('form-pembayaran').querySelector('.pesan-form').hidden = true;
    document.getElementById('isBaru').value = 'true';
    document.getElementById('status-siswa').innerText = '';
    document.getElementById('tanggal').value = hariIni();
    document.getElementById('grup-cicilan').style.display = 'none';
    // Login menyimpan nama di sessionStorage (bukan localStorage) -> sebelumnya Penerima jadi kosong
    const adminName = (SESI && SESI.nama);
    if (adminName) {
        document.getElementById('penerima').value = adminName;
        document.getElementById('penerima').readOnly = true;
    }
}

function bukaModalPembayaran() {
    resetAll();
    const modalEl = document.getElementById('modalPembayaran');
    bootstrap.Modal.getOrCreateInstance(modalEl).show();
}

// Hasil pemeriksaan nama siswa yang sedang ada di formulir.
window.siswaForm = null;

function cekSiswa() {
    const nama = $id('namaSiswa').value.trim();
    window.siswaForm = null;
    $id('status-siswa').innerText = '';
    if (!nama) return;
    $id('status-siswa').innerText = 'Memeriksa nama siswa…';

    server()
    .withSuccessHandler(function(res) {
        if ($id('namaSiswa').value.trim() !== nama) return; // namanya sudah diganti lagi
        window.siswaForm = Object.assign({ nama }, res);
        if (!res.isBaru) {
            $id('kelas').value = res.kelas;
            $id('program').value = res.program;
            $id('cicilanKe').value = res.cicilanKe;
            $id('status-siswa').innerText = `Siswa Lama (Tunggakan: Rp ${Number(res.sisa).toLocaleString('id-ID')})`;
            $id('jenisPembayaran').value = 'Cicilan';
        } else {
            $id('status-siswa').innerText = 'Siswa Baru (Belum Terdaftar)';
            $id('cicilanKe').value = '1';
        }
        $id('isBaru').value = String(res.isBaru);
        $id('grup-biaya').style.display = res.isBaru ? 'block' : 'none';
        $id('biayaBimbingan').required = res.isBaru;
        toggleCicilan();
    })
    .withFailureHandler(function(err) { $id('status-siswa').innerText = 'Nama belum dapat diperiksa. ' + err.message; })
    .checkSiswa(nama);
}

function bersihkanCatatanNominal() {
    $id('catatan-nominal').textContent = '';
    $id('form-pembayaran').dataset.diyakini = '';
}

/** Kejanggalan pada nominal yang perlu dipastikan sebelum disimpan, karena kuitansi tidak dapat dibatalkan dari web. */
function kejanggalanNominal(data) {
    const tagihan = window.siswaForm.isBaru ? data.biayaBimbingan : Number(window.siswaForm.sisa);
    const rp = n => 'Rp ' + n.toLocaleString('id-ID');
    if (data.nominalBayar > tagihan) return `Nominal lebih besar daripada sisa tagihan (${rp(tagihan)}).`;
    if (data.jenisPembayaran === 'Lunas' && data.nominalBayar < tagihan) return `Jenis pembayaran Lunas, tetapi masih ada sisa ${rp(tagihan - data.nominalBayar)}. Pilih Cicilan jika belum lunas.`;
    return '';
}

function handleFormSubmit(e) {
    e.preventDefault();
    const form = $id('form-pembayaran');
    const pesan = form.querySelector('.pesan-form');
    pesan.hidden = true;
    if (!window.siswaForm || window.siswaForm.nama !== form.namaSiswa.value.trim()) {
        pesan.textContent = 'Nama siswa sedang diperiksa. Tunggu keterangan di bawah nama, lalu tekan Rekam & Cetak lagi.';
        pesan.hidden = false;
        if (!/^Memeriksa/.test($id('status-siswa').innerText)) cekSiswa();
        return;
    }
    const data = {
        tanggal: form.tanggal.value,
        namaSiswa: form.namaSiswa.value.trim(),
        kelas: form.kelas.value,
        program: form.program.value,
        biayaBimbingan: parseInt(form.biayaBimbingan.value, 10) || 0,
        jenisPembayaran: form.jenisPembayaran.value,
        nominalBayar: parseInt(form.nominalBayar.value, 10) || 0
    };
    const janggal = kejanggalanNominal(data);
    const tanda = JSON.stringify([data.namaSiswa, data.biayaBimbingan, data.jenisPembayaran, data.nominalBayar]);
    if (janggal && form.dataset.diyakini !== tanda) {
        form.dataset.diyakini = tanda;
        pesan.textContent = janggal + ' Jika memang benar, tekan Rekam & Cetak sekali lagi.';
        pesan.hidden = false;
        pesan.scrollIntoView({ block: 'nearest' });
        return;
    }
    kirimFormulir(form, s => s.simpanPembayaran(data), res => {
        let teks = `Pembayaran direkam.<br>No Kuitansi: <b>${esc(res.kuitansi.noKuitansi)}</b>`;
        if (!res.pdfUrl) teks += `<br><span class="text-danger small">PDF gagal dibuat${res.pdfError ? ': ' + esc(res.pdfError) : ''}. Silakan cetak ulang dari tabel riwayat.</span>`;
        tampilkanPopUp('Berhasil', teks, res.pdfUrl);
        resetAll();
        loadCetakData();
    });
}

function loadCetakData() {
    const lengkap = SESI.peran === 'admin'; // dua tabel berikut hanya untuk akses penuh
    const memuat = kolom => `<tr><td colspan="${kolom}" class="text-center py-4 text-muted"><div class="spinner-border spinner-border-sm me-2"></div>Memuat data...</td></tr>`;
    $id('table-cetak-body').innerHTML = memuat(4);
    if (lengkap) $id('body-pembayaran-lengkap').innerHTML = memuat(6);
    server()
        .withSuccessHandler(function(data) {
            window.riwayatKuitansi = data || [];
            renderTableCetak();
            if (lengkap) renderPembayaranLengkap();
        })
        .withFailureHandler(function(err) {
            const gagal = kolom => `<tr><td colspan="${kolom}" class="text-center text-danger py-4">Gagal memuat data: ${esc(err.message)}</td></tr>`;
            $id('table-cetak-body').innerHTML = gagal(4);
            if (lengkap) $id('body-pembayaran-lengkap').innerHTML = gagal(6);
        })
        .getAllReceipts();
    if (lengkap) loadPermintaanDataPembayaran();
}

function renderTableCetak() {
    const batas = document.getElementById('batas-tampilan').value;
    const cari = document.getElementById('input-cari-cetak').value.toLowerCase().trim();
    let filtered = window.riwayatKuitansi || [];
    if (cari) filtered = filtered.filter(row => (row[3] && row[3].toString().toLowerCase().includes(cari)) || (row[2] && row[2].toString().toLowerCase().includes(cari)));
    let limit = filtered.length;
    if (batas !== 'semua') limit = Math.min(parseInt(batas), filtered.length);

    let tbody = '';
    if (filtered.length === 0) tbody = '<tr><td colspan="4" class="text-center py-4 text-muted">Tidak ada data ditemukan.</td></tr>';
    else {
        for (let i = 0; i < limit; i++) {
            const row = filtered[i];
            tbody += `<tr>
                <td>${esc(row[1])}</td><td><span class="badge bg-light text-dark border">${esc(row[2])}</span></td>
                <td class="fw-medium text-start">${esc(row[3])}</td>
                <td><button class="btn btn-action" data-klik="cetak-ulang" data-indeks="${window.riwayatKuitansi.indexOf(row)}"><i class="bi bi-printer me-1"></i> <span>Cetak<span class="cetak-pdf"> PDF</span></span></button></td>
            </tr>`;
        }
    }
    document.getElementById('table-cetak-body').innerHTML = tbody;
}

function cetakUlangKuitansi(row) {
    document.getElementById('loader').style.display = 'block';
    let ket = (row[7] === "Lunas") ? `Pembayaran Lunas Biaya Bimbingan Belajar Program ${row[10]} Kelas ${row[9]} Tahun Ajaran 2026-2027` : `Pembayaran Ke-${row[8] || 1} Biaya Bimbingan Belajar Program ${row[10]} Kelas ${row[9]} Tahun Ajaran 2026-2027`;

    const dataKuitansi = { noKuitansi: row[2], namaSiswa: row[3], terbilang: row[11], keterangan: ket, sisa: row[5], nominal: row[4], tanggalFormat: row[1], penerima: row[6] };
    server()
    .withSuccessHandler(function(pdfUrl) {
        document.getElementById('loader').style.display = 'none';
        // window.open setelah proses async diblokir popup blocker, jadi cukup tampilkan tombol "Buka Dokumen".
        if(pdfUrl) tampilkanPopUp('Sukses', 'Kuitansi siap. Klik <b>Buka Dokumen</b> untuk membuka PDF.', pdfUrl);
    })
    .withFailureHandler(gagalServer)
    .buatKuitansiPDF(dataKuitansi);
}

function cariRiwayatSiswa() {
    const nama = document.getElementById('input-cari-siswa').value.trim();
    if(!nama) return tampilkanPopUp('Peringatan', 'Ketik nama siswa dulu!');

    document.getElementById('table-riwayat-body').innerHTML = '<tr><td colspan="2" class="text-center py-4"><span class="spinner-border spinner-border-sm me-2"></span>Mencari...</td></tr>';
    server()
    .withSuccessHandler(function(res) {
        let tbody = '';
        if(res.riwayat.length === 0) tbody = '<tr><td colspan="2" class="text-center text-muted py-4">Belum ada riwayat pembayaran.</td></tr>';
        else res.riwayat.forEach(r => {
            let statusInfo = (r.jenisPembayaran.toLowerCase() === 'lunas') ? 'Lunas' : `Cicilan Ke-${r.cicilanKe}`;
            tbody += `<tr><td class="fw-medium">${esc(statusInfo)}</td><td><span class="badge bg-light text-dark border">${esc(r.noKuitansi)}</span></td></tr>`;
        });
        document.getElementById('table-riwayat-body').innerHTML = tbody;
        document.getElementById('sisa-pembayaran-info').innerText = res.terdaftar ? `Sisa Pembayaran: Rp ${Number(res.sisa).toLocaleString('id-ID')}` : 'Nama ini tidak ada di data siswa. Periksa ejaannya.';
    }).withFailureHandler(function(err) {
        document.getElementById('table-riwayat-body').innerHTML = `<tr><td colspan="2" class="text-center text-danger py-4">Gagal: ${esc(err.message)}</td></tr>`;
    }).getRiwayatSiswa(nama);
}

function eksporTotalMengajarKeExcel() {
    // Pastikan ID ini sama persis dengan <table id="..."> di HTML Anda
    const tabel = document.getElementById("tabelRekapTutor");

    if (!tabel) {
        // Gunakan alert standar jika fungsi tampilkanPopUp Anda belum siap
        tampilkanPopUp('Peringatan', 'Tabel rekapitulasi tidak ditemukan.');
        return;
    }

    if (typeof XLSX === 'undefined') {
        tampilkanPopUp('Peringatan', 'Modul Excel belum selesai dimuat. Tunggu sebentar, lalu coba lagi.');
        return;
    }

    try {
        const workbook = XLSX.utils.table_to_book(tabel, { sheet: "Total Mengajar", raw: true });

        // Ambil rentang tanggal dari filter (sesuaikan ID dengan yang Anda pakai)
        const tglAwal = document.getElementById('filter-rekap-awal')?.value || '';
        const tglAkhir = document.getElementById('filter-rekap-akhir')?.value || '';

        let periode = new Date().toLocaleDateString("id-ID").replace(/\//g, "-");
        if (tglAwal && tglAkhir) {
            periode = `${tglAwal}_sd_${tglAkhir}`;
        }

        const namaFile = `Rekap_Total_Mengajar_${periode}.xlsx`;

        XLSX.writeFile(workbook, namaFile);
    } catch (error) {
        console.error("Error ekspor:", error);
        tampilkanPopUp('Gagal', 'Ekspor gagal: ' + esc(error.message));
    }
}

// ==========================================
// MULAI
// ==========================================
pasangPenghubung();
pantauTabel();
document.querySelectorAll('.section').forEach(menu => {
    const pertama = menu.querySelector('.tab-bagian');
    if (pertama) bukaBagian(menu, pertama.dataset.buka);
});
tampilkanHalaman();
if (!SESI) {
    const catatan = sessionStorage.getItem(KUNCI_CATATAN);
    if (catatan) {
        sessionStorage.removeItem(KUNCI_CATATAN);
        $id('login-alert').textContent = catatan;
    }
    periksaServer();
}
