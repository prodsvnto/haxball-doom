// Genera dist/DOOM.js a partir de src/, engine/doom.wasm y data/freedoom1-lite.wad.gz
// Uso: node tools/build_plugin.js
const fs = require("fs"), zlib = require("zlib"), crypto = require("crypto"), path = require("path");
const root = path.join(__dirname, "..");
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, "config.json"), "utf8"));
const rd = (f) => fs.readFileSync(path.join(root, f));
const wasm = zlib.gzipSync(rd("engine/doom.wasm"), { level: 9 }).toString("base64");
const wadGz = rd("data/freedoom1-lite.wad.gz");
const repoUrl = "https://github.com/" + cfg.repo, repoRaw = "https://raw.githubusercontent.com/" + cfg.repo;
let s = rd("src/plugin.js").toString();
s = s.replace("  //__DOOMCORE__", rd("src/doomcore.js").toString() +
  "\n  // Motor doomgeneric (GPL v2) compilado con engine/build.sh, comprimido con gzip. Fuente: " + repoUrl + "\n" +
  "  const DOOM_WASM_GZ_B64 = \"" + wasm + "\";\n");
s = s.split("__REPO_URL__").join(repoUrl).split("__REPO_RAW__").join(repoRaw).split("__WAD_TAG__").join(cfg.wadTag)
     .replace("__WAD_SHA256__", crypto.createHash("sha256").update(wadGz).digest("hex"))
     .replace("__WAD_SIZE__", String(wadGz.length));
fs.mkdirSync(path.join(root, "dist"), { recursive: true });
fs.writeFileSync(path.join(root, "dist/DOOM.js"), s);
console.log("dist/DOOM.js:", (Buffer.byteLength(s) / 1024).toFixed(0), "KB");
if (cfg.repo.startsWith("TU_USUARIO")) console.warn("AVISO: completá \"repo\" en tools/config.json");
