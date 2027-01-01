const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT_DIR = path.join(__dirname, '..');
const COVERS_DIR = path.join(ROOT_DIR, 'static/Music_Covers');
const SRC_JSON_FILE = path.join(ROOT_DIR, 'src/data/albumsData.json');

// 封面匯出工具產生的清單，會跟著封面一起貼進來
const MANIFEST_FILE = path.join(COVERS_DIR, 'albums.json');

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif']);

// 讀回既有的 albumsData.json，保留手動修正過的歌手、專輯名稱
function loadExistingAlbums() {
  const map = new Map();
  if (!fs.existsSync(SRC_JSON_FILE)) return map;

  try {
    const list = JSON.parse(fs.readFileSync(SRC_JSON_FILE, 'utf8'));
    if (Array.isArray(list)) {
      for (const item of list) {
        if (item && item.filename && !map.has(item.filename)) {
          map.set(item.filename, {
            artist: String(item.artist || '').trim(),
            album: String(item.album || '').trim(),
            filename: item.filename,
          });
        }
      }
    }
  } catch (err) {
    console.warn(`[專輯資料] 警告：讀取 ${SRC_JSON_FILE} 失敗：`, err.message);
  }

  return map;
}

// 讀取匯出工具的清單。鍵用小寫：在 Windows 覆蓋貼上時，檔名會沿用舊的大小寫
function loadManifest() {
  const map = new Map();
  if (!fs.existsSync(MANIFEST_FILE)) return map;

  try {
    for (const item of JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8'))) {
      if (item && item.filename) map.set(item.filename.toLowerCase(), item);
    }
  } catch (err) {
    console.warn(`[專輯資料] 警告：讀取 ${MANIFEST_FILE} 失敗：`, err.message);
  }

  return map;
}

// 找出改名後留下的舊封面：不在清單裡，而且內容與清單裡的某張完全相同。
// 兩張都在清單裡的不算重複（不同專輯可能共用同一張封面）。
function findDuplicates(files, manifest) {
  const duplicates = new Map();
  const extras = files.filter((file) => !manifest.has(file.toLowerCase()));
  if (manifest.size === 0 || extras.length === 0) return duplicates;

  const hash = (file) =>
    crypto.createHash('sha256').update(fs.readFileSync(path.join(COVERS_DIR, file))).digest('hex');
  const listed = new Map();
  for (const file of files) {
    if (manifest.has(file.toLowerCase())) listed.set(hash(file), file);
  }
  for (const file of extras) {
    const original = listed.get(hash(file));
    if (original) duplicates.set(file, original);
  }
  return duplicates;
}

// 從檔名「歌手 - 專輯.jpg」拆出歌手與專輯
function parseFilename(file) {
  const baseName = path.parse(file).name;
  const sepIndex = baseName.indexOf(' - ');
  if (sepIndex === -1) return { artist: 'Unknown', album: baseName };
  return {
    artist: baseName.substring(0, sepIndex).trim(),
    album: baseName.substring(sepIndex + 3).trim(),
  };
}

function generateAlbumsData() {
  if (!fs.existsSync(COVERS_DIR)) {
    console.error(`[專輯資料] 錯誤：找不到音樂封面目錄 ${COVERS_DIR}`);
    return;
  }

  const existingMap = loadExistingAlbums();
  const manifest = loadManifest();
  const dirFiles = fs
    .readdirSync(COVERS_DIR)
    .filter((file) => IMAGE_EXTENSIONS.has(path.extname(file).toLowerCase()));
  const duplicates = findDuplicates(dirFiles, manifest);
  const diskImages = new Set();

  let addedCount = 0;
  let deletedCount = 0;

  dirFiles.forEach((file) => {
    if (duplicates.has(file)) {
      console.log(`[專輯資料] 略過重複：${file}（與 ${duplicates.get(file)} 相同，可以刪除）`);
      return;
    }

    diskImages.add(file);

    if (!existingMap.has(file)) {
      // 優先用清單裡的名稱，檔名不能有的符號（如冒號）才不會變成底線
      const { artist, album } = manifest.get(file.toLowerCase()) || parseFilename(file);

      existingMap.set(file, {
        artist,
        album,
        filename: file,
      });
      console.log(`[專輯資料] 新增：${artist} - ${album}（${file}）`);
      addedCount++;
    }
  });

  // 檢查是否有多餘的項目（檔案已被刪除）
  for (const [filename, item] of existingMap.entries()) {
    if (!diskImages.has(filename)) {
      existingMap.delete(filename);
      console.log(`[專輯資料] 移除：${item.artist} - ${item.album}（${filename} 已不存在或重複）`);
      deletedCount++;
    }
  }

  // 排序：符合既有的 Unicode 字典序
  const albumsList = Array.from(existingMap.values()).sort((a, b) => {
    if (a.artist < b.artist) return -1;
    if (a.artist > b.artist) return 1;
    if (a.album < b.album) return -1;
    if (a.album > b.album) return 1;
    return 0;
  });

  const formattedJson = JSON.stringify(albumsList, null, 2) + '\n';

  // 寫入 src/data/albumsData.json
  const srcDir = path.dirname(SRC_JSON_FILE);
  if (!fs.existsSync(srcDir)) fs.mkdirSync(srcDir, { recursive: true });
  fs.writeFileSync(SRC_JSON_FILE, formattedJson, 'utf8');

  console.log(`[專輯資料] 完成：${albumsList.length} 張封面（新增 ${addedCount}、移除 ${deletedCount}）`);
}

if (require.main === module) {
  generateAlbumsData();
}

module.exports = { generateAlbumsData };
