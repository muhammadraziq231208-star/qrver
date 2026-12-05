
/* QRVERSE FRONTEND */

const API_URL = "https://script.google.com/macros/s/AKfycbw9YlBZHidKl5JoLFsC08n2z3SW5i6gvpywWRl0iFK_RqR2-Q_vEKgsUppJTY15MqZe/exec";

let token = sessionStorage.getItem("qrverse_token") || "";
let username = sessionStorage.getItem("qrverse_user") || "";
let scanner = null;
let currentResult = "";
let historyData = [];
let favoriteData = [];
let currentCamera = "environment";
let busy = false;

function api(payload) {
  return new Promise((resolve, reject) => {
    const requestId = "req_" + Date.now() + "_" + Math.random();

    const iframe = document.getElementById("apiFrame");
    const form = document.createElement("form");

    form.method = "POST";
    form.action = API_URL;
    form.target = "apiFrame";
    form.style.display = "none";

    const input = document.createElement("input");
    input.name = "payload";
    input.value = JSON.stringify({
      ...payload,
      requestId
    });

    form.appendChild(input);
    document.body.appendChild(form);

    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("Backend tidak merespons. Periksa URL dan deployment."));
    }, 20000);

    function cleanup() {
      clearTimeout(timeout);
      window.removeEventListener("message", listener);
      form.remove();
    }

    function listener(event) {
      if (event.source !== iframe.contentWindow) return;
      if (!event.data || event.data.requestId !== requestId) return;

      cleanup();

      if (event.data.success) resolve(event.data.data);
      else reject(new Error(event.data.error || "Terjadi kesalahan."));
    }

    window.addEventListener("message", listener);
    form.submit();
  });
}

function showError(message) {
  alert(message);
}

async function login() {
  const user = document.getElementById("username").value.trim();
  const pass = document.getElementById("password").value;

  document.getElementById("loginError").textContent = "";

  try {
    const result = await api({
      action: "login",
      username: user,
      password: pass
    });

    token = result.token;
    username = result.username;

    sessionStorage.setItem("qrverse_token", token);
    sessionStorage.setItem("qrverse_user", username);

    openApp();

  } catch (error) {
    document.getElementById("loginError").textContent = error.message;
  }
}

function openApp() {
  document.getElementById("loginScreen").classList.add("hidden");
  document.getElementById("app").classList.remove("hidden");
  document.getElementById("userLabel").textContent = username.toUpperCase();
  document.getElementById("profileName").textContent = username.toUpperCase();
  refreshData();
}

async function logout() {
  try {
    await api({action:"logout",token});
  } catch(e) {}

  await stopScanner();

  token = "";
  username = "";

  sessionStorage.clear();
  document.getElementById("app").classList.add("hidden");
  document.getElementById("loginScreen").classList.remove("hidden");
}

function showPage(id) {
  document.querySelectorAll(".page").forEach(page => {
    page.classList.remove("active");
  });

  document.getElementById(id).classList.add("active");

  if (id !== "scannerPage") stopScanner();

  if (id === "historyPage") loadHistory();
  if (id === "favoritesPage") loadFavorites();
  if (id === "homePage") refreshData();
}

async function refreshData() {
  try {
    const result = await api({
      action:"dashboard",
      token
    });

    document.getElementById("totalScan").textContent = result.total;
    document.getElementById("todayScan").textContent = result.today;

    document.getElementById("recentList").innerHTML =
      result.recent.map(r => `
        <div class="list-item">
          <small>${escapeHTML(String(r[3] || "QR"))}</small>
          <p>${escapeHTML(String(r[2] || ""))}</p>
        </div>
      `).join("") || "<p>Belum ada aktivitas.</p>";

  } catch(error) {
    showError(error.message);
  }
}

async function startScanner(camera) {
  try {
    await stopScanner();

    currentCamera = camera;
    scanner = new Html5Qrcode("reader");

    await scanner.start(
      { facingMode: camera },
      {
        fps: 10,
        qrbox: {width:240,height:240},
        aspectRatio: 1
      },
      onScanSuccess,
      () => {}
    );

  } catch(error) {
    showError("Kamera tidak dapat dibuka. Pastikan izin kamera diberikan dan halaman menggunakan HTTPS. " + error);
  }
}

async function stopScanner() {
  if (!scanner) return;

  try {
    if (scanner.isScanning) await scanner.stop();
    await scanner.clear();
  } catch(error) {}

  scanner = null;
}

let lastScan = "";

async function onScanSuccess(decodedText) {
  if (busy || decodedText === lastScan) return;

  busy = true;
  lastScan = decodedText;

  currentResult = decodedText;
  document.getElementById("resultText").textContent = decodedText;
  document.getElementById("scanResult").classList.remove("hidden");

  await stopScanner();

  setTimeout(() => {
    lastScan = "";
    busy = false;
  }, 2000);
}

async function scanImage(event) {
  const file = event.target.files[0];
  if (!file) return;

  try {
    const tempScanner = new Html5Qrcode("reader");
    const result = await tempScanner.scanFile(file, true);
    currentResult = result;

    document.getElementById("resultText").textContent = result;
    document.getElementById("scanResult").classList.remove("hidden");

    await tempScanner.clear();

  } catch(error) {
    showError("QR tidak berhasil dibaca dari gambar.");
  }

  event.target.value = "";
}

async function saveScan() {
  if (!currentResult) return;

  try {
    await api({
      action:"saveScan",
      token,
      content:currentResult,
      qrType:detectType(currentResult),
      device:/Mobi/i.test(navigator.userAgent) ? "MOBILE" : "DESKTOP"
    });

    alert("Berhasil disimpan!");
    refreshData();

  } catch(error) {
    showError(error.message);
  }
}

async function loadHistory() {
  try {
    historyData = await api({
      action:"getHistory",
      token
    });

    renderHistory();

  } catch(error) {
    showError(error.message);
  }
}

function renderHistory() {
  const query = (document.getElementById("historySearch")?.value || "").toLowerCase();

  const rows = historyData.filter(r =>
    r.content.toLowerCase().includes(query)
  );

  document.getElementById("historyList").innerHTML =
    rows.map(r => `
      <div class="list-item">
        <small>${escapeHTML(r.type)} · ${escapeHTML(formatDate(r.date))}</small>
        <p>${escapeHTML(r.content)}</p>
        <button onclick="copyText(${JSON.stringify(r.content).replace(/</g,"\\u003c")})">Copy</button>
        <button onclick="deleteScan('${escapeHTML(r.id)}')">Delete</button>
      </div>
    `).join("") || "<p>Tidak ada riwayat.</p>";
}

async function deleteScan(id) {
  if (!confirm("Hapus riwayat ini?")) return;

  try {
    await api({action:"deleteHistory",token,id});
    await loadHistory();
    refreshData();
  } catch(error) {
    showError(error.message);
  }
}

async function loadFavorites() {
  try {
    favoriteData = await api({action:"getFavorites",token});

    document.getElementById("favoriteList").innerHTML =
      favoriteData.map(f => `
        <div class="list-item">
          <b>${escapeHTML(f.label)}</b>
          <p>${escapeHTML(f.content)}</p>
          <button onclick="copyText(${JSON.stringify(f.content).replace(/</g,"\\u003c")})">Copy</button>
          <button onclick="removeFav('${escapeHTML(f.id)}')">Remove</button>
        </div>
      `).join("") || "<p>Belum ada favorite.</p>";

  } catch(error) {
    showError(error.message);
  }
}

async function saveFavorite() {
  if (!currentResult) return;

  try {
    await api({
      action:"addFavorite",
      token,
      content:currentResult,
      label:"QR Favorite"
    });

    alert("Berhasil ditambahkan ke Favorites!");
  } catch(error) {
    showError(error.message);
  }
}

async function removeFav(id) {
  try {
    await api({action:"removeFavorite",token,id});
    loadFavorites();
  } catch(error) {
    showError(error.message);
  }
}

function generateQR() {
  const text = document.getElementById("qrInput").value.trim();
  if (!text) return showError("Masukkan teks terlebih dahulu.");

  const output = document.getElementById("qrOutput");
  output.innerHTML = "";

  new QRCode(output,{
    text,
    width:220,
    height:220,
    correctLevel:QRCode.CorrectLevel.H
  });
}

function downloadQR() {
  const image = document.querySelector("#qrOutput img");

  if (!image) return showError("Buat QR terlebih dahulu.");

  const link = document.createElement("a");
  link.href = image.src;
  link.download = "QRVERSE.png";
  link.click();
}

function copyResult() {
  copyText(currentResult);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    alert("Berhasil disalin!");
  } catch(error) {
    showError("Tidak dapat menyalin teks.");
  }
}

async function shareResult() {
  if (!currentResult) return;

  if (navigator.share) {
    try {
      await navigator.share({text:currentResult});
    } catch(e) {}
  } else {
    copyText(currentResult);
  }
}

function exportCSV() {
  const rows = [
    ["ID","CONTENT","TYPE","DEVICE","DATE"],
    ...historyData.map(r => [
      r.id,r.content,r.type,r.device,r.date
    ])
  ];

  const csv = rows.map(row =>
    row.map(value =>
      '"' + String(value ?? "").replace(/"/g,'""') + '"'
    ).join(",")
  ).join("\r\n");

  const blob = new Blob(["\uFEFF" + csv],{
    type:"text/csv;charset=utf-8"
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = "QRVERSE_HISTORY.csv";
  link.click();

  URL.revokeObjectURL(url);
}

function detectType(text) {
  if (/^https?:\/\//i.test(text)) return "URL";
  if (/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(text)) return "EMAIL";
  if (/^WIFI:/i.test(text)) return "WIFI";
  if (/^BEGIN:VCARD/i.test(text)) return "CONTACT";
  if (/^tel:/i.test(text)) return "PHONE";
  return "TEXT";
}

function formatDate(date) {
  return new Date(date).toLocaleString("id-ID");
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&":"&amp;",
    "<":"&lt;",
    ">":"&gt;",
    '"':"&quot;",
    "'":"&#39;"
  })[char]);
}

window.addEventListener("load", async () => {
  if (token) {
    try {
      await api({action:"dashboard",token});
      openApp();
    } catch(error) {
      token = "";
      sessionStorage.clear();
    }
  }
});
