/*
 * DOOM para Haxball — plugin de node-haxball (host)                              v1.1
 * =====================================================================================
 * LICENCIA: este plugin se distribuye bajo la GNU GPL versión 2 (por incluir el motor
 * doomgeneric, que es GPL v2). Texto de la licencia: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
 *
 * CÓDIGO FUENTE de todo lo que incluye este archivo: __REPO_URL__
 *   - engine/doomgeneric_haxball.c y engine/hx_stubs.c: los únicos archivos nuevos del motor
 *     (no se modificó ningún archivo original de doomgeneric).
 *   - engine/build.sh: cómo se compila el .wasm (doomgeneric commit
 *     e257a09527062bfb986b6e5e0780839b6cbd5b71, wasi-sdk 25 sysroot, clang 18, -Oz).
 *   - tools/: cómo se genera este archivo y el WAD reducido.
 * Motor original: doomgeneric (https://github.com/ozkl/doomgeneric), basado en Chocolate Doom
 * (https://github.com/chocolate-doom/chocolate-doom), ambos GPL v2.
 *
 * DATOS DESCARGADOS (usa internet): la primera vez descarga el WAD de Freedoom reducido
 * (episodio 1, sin audio, 4 MB) desde FREEDOOM_DATA (más abajo): un archivo fijo de un commit concreto del repo. Se verifica
 * su SHA-256 contra el hash escrito en este archivo; si no coincide, no se usa. Queda guardado en
 * IndexedDB, así que no se descarga de nuevo. Freedoom (https://freedoom.github.io) tiene su propia
 * licencia, tipo BSD: copyright © 2001-2024 Contributors to the Freedoom project, todos los derechos
 * reservados; se permite redistribuirlo con o sin modificaciones conservando este aviso; se
 * entrega "tal cual", sin garantías. Texto completo: licenses/FREEDOOM-COPYING.txt del repositorio.
 * Si tenés tu propio IWAD (doom1.wad, doom.wad, doom2.wad...), podés usarlo en vez de Freedoom.
 *
 * Qué hace: corre el DOOM clásico en el host y lo dibuja en la cancha con discos de colores,
 * visible para todos con el cliente normal de Haxball. Un jugador lo controla con sus teclas.
 *
 * Controles (jugador con el control, en un equipo):
 *   ↑ / ↓  avanzar / retroceder   ← / →  girar (o strafe con "!doom strafe")
 *   Patear  disparar + usar (abrir puertas, revivir). En menús: Enter
 *
 * Comandos (prefijo configurable, por defecto "!doom"):
 *   !doom                 inicia (host/admins)            !doom salir     termina y restaura la cancha
 *   !doom control [id]    da el control (sin id: a vos)   !doom ayuda     lista de comandos
 *   !doom enter | esc     teclas de menú                  !doom si | no   confirmar en menús
 *   !doom arma 1-7        cambiar de arma                 !doom mapa      automapa
 *   !doom strafe          ←/→ alternan girar/strafe       !doom correr    correr siempre on/off
 *   !doom tipear <txt>    escribe letras (trucos: iddqd)  !doom hd        ventana HD local on/off
 *   !doom elegirwad       usar un IWAD propio (archivo)   !doom wad <url> usar un IWAD propio (URL)
 *   !doom freedoom        volver a Freedoom
 *
 * Uso de archivos e internet, en detalle:
 *   - Internet: descarga de Freedoom (arriba) y, solo si el host lo pide, un IWAD propio desde una
 *     URL ("!doom wad <url>" o la variable wadUrl).
 *   - Archivos: "!doom elegirwad" abre un selector de archivos; el WAD elegido se guarda en IndexedDB.
 *     En node.js, la variable opcional wadPath lee un WAD del disco. No ejecuta programas.
 */
module.exports = function(API){
  const { OperationType, VariableType, AllowFlags, Utils, Plugin } = API;

  Object.setPrototypeOf(this, Plugin.prototype);
  Plugin.call(this, "DOOM", true, {
    version: "1.1",
    author: "@prodsvnto",
    description: `Corre el DOOM clásico (doomgeneric/WebAssembly) en la cancha usando discos como píxeles. Escribí "!doom ayuda" en el chat.`,
    allowFlags: AllowFlags.CreateRoom
  });

  this.defineVariable({ name: "comando", description: "Prefijo de los comandos de chat.", type: VariableType.String, value: "!doom" });
  this.defineVariable({ name: "fps", description: "Cuadros por segundo enviados a la sala (más = más fluido pero más ancho de banda).", type: VariableType.Integer, value: 6, range: { min: 2, max: 20, step: 1 } });
  this.defineVariable({ name: "columnas", description: "Columnas de la pantalla (columnas × filas ≤ 242).", type: VariableType.Integer, value: 22, range: { min: 8, max: 30, step: 1 } });
  this.defineVariable({ name: "filas", description: "Filas de la pantalla (columnas × filas ≤ 242).", type: VariableType.Integer, value: 11, range: { min: 5, max: 20, step: 1 } });
  this.defineVariable({ name: "tamPixel", description: "Tamaño de cada píxel en la cancha.", type: VariableType.Integer, value: 16, range: { min: 6, max: 60, step: 1 } });
  this.defineVariable({ name: "contraste", description: "Ajuste automático de brillo/contraste (recomendado: DOOM es oscuro).", type: VariableType.Boolean, value: true });
  this.defineVariable({ name: "umbralColor", description: "Cambio mínimo de color para reenviar un píxel (ahorra ancho de banda).", type: VariableType.Integer, value: 24, range: { min: 0, max: 120, step: 1 } });
  this.defineVariable({ name: "dificultad", description: "1 = fácil … 5 = pesadilla.", type: VariableType.Integer, value: 3, range: { min: 1, max: 5, step: 1 } });
  this.defineVariable({ name: "empezarEnMenu", description: "Arrancar en el menú principal en vez de ir directo al primer nivel.", type: VariableType.Boolean, value: false });
  this.defineVariable({ name: "correr", description: "Correr siempre.", type: VariableType.Boolean, value: false });
  this.defineVariable({ name: "vistaHD", description: "Ventana flotante local (solo para el host) con la imagen completa 320×200.", type: VariableType.Boolean, value: true });
  this.defineVariable({ name: "wadUrl", description: "URL de un IWAD para descargar (opcional).", type: VariableType.String, value: "" });
  this.defineVariable({ name: "wadPath", description: "Ruta local a un IWAD (solo node.js).", type: VariableType.String, value: "" });

  const that = this;
  const MAX_PIXELS = 242, HUD_DISCS = 12, TIC_MS = 1000/35;
  const COLOR_INFO = 0xff4040, COLOR_OK = 0x80ff80, COLOR_DIM = 0xc0c0c0;

  // Freedoom reducido: dirección fija + hash. Cambiarlos requiere una versión nueva del plugin.
  const FREEDOOM_DATA = {
    sha256: "__WAD_SHA256__",
    size: __WAD_SIZE__,
    urls: [
      "https://raw.githubusercontent.com/__REPO__/__WAD_COMMIT__/data/freedoom1-lite.wad.gz",
      "https://cdn.jsdelivr.net/gh/__REPO__@__WAD_COMMIT__/data/freedoom1-lite.wad.gz"
    ]
  };

  //__DOOMCORE__

  // ---------- estado ----------
  var wasmBytes = null, wad = null; // wad = { name, bytes }
  var doom = null, running = false, stopping = false, ignoreStopUntil = 0, controllerId = null;
  var prev = null; // { stadium, timeLimit, scoreLimit }
  var grid = null; // { cols, rows, size, last: Int32Array }
  var t0 = 0, lastSend = -1e9, lastHud = -1e9, lastMap = -1, lastGameState = -1;
  var curInput = 0, bitKey = {}, pendingRelease = [], runHeld = false, strafeMode = false;
  var lo = 0, hi = 255, hudLast = [];
  var hd = null; // ventana local

  function now(){ return (typeof performance!=="undefined" && performance.now) ? performance.now() : Date.now(); }
  function say(msg, target, color){ try { that.room.sendAnnouncement("[DOOM] "+msg, target==null?null:target, color==null?COLOR_DIM:color, "normal", 1); } catch(e){} }
  function isPriv(id){ if (id===0) return true; var p = that.room.getPlayer(id); return !!(p && p.isAdmin); }
  function canPlay(id){ return id===controllerId || isPriv(id); }

  // ---------- WAD ----------
  function lumpNames(bytes){
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var id = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    if (id!=="IWAD" && id!=="PWAD") return null;
    var n = dv.getInt32(4, true), ofs = dv.getInt32(8, true), set = new Set();
    for (var i=0;i<n;i++){
      var o = ofs+i*16+8, s = "";
      for (var j=0;j<8;j++){ var c = bytes[o+j]; if (!c) break; s += String.fromCharCode(c); }
      set.add(s.toUpperCase());
    }
    return { type: id, lumps: set };
  }
  // doomgeneric identifica el juego por el nombre del archivo → elegimos el nombre según el contenido
  function identifyWad(bytes){
    var info = lumpNames(bytes);
    if (!info) throw new Error("el archivo no es un WAD válido");
    if (info.type!=="IWAD") throw new Error("es un PWAD (mod); hace falta un IWAD (doom1.wad, doom.wad, doom2.wad, freedoom…)");
    var L = info.lumps, free = L.has("FREEDOOM");
    if (L.has("MAP01")){
      if (free) return { name: "freedoom2.wad", warp: ["1"] };
      if (L.has("REDTNT2")) return { name: "tnt.wad", warp: ["1"] };
      if (L.has("CAMO1")) return { name: "plutonia.wad", warp: ["1"] };
      return { name: "doom2.wad", warp: ["1"] };
    }
    if (L.has("E1M1")){
      if (free) return { name: "freedoom1.wad", warp: ["1", "1"] };
      if (L.has("E2M1")) return { name: "doom.wad", warp: ["1", "1"] };
      return { name: "doom1.wad", warp: ["1", "1"] };
    }
    throw new Error("no encontré niveles en el WAD");
  }
  function hex(buf){ return Array.from(new Uint8Array(buf)).map(function(b){ return (b<16?"0":"")+b.toString(16); }).join(""); }
  function sha256(bytes){
    var c = (typeof crypto!=="undefined" && crypto.subtle) ? crypto : null;
    if (c) return c.subtle.digest("SHA-256", bytes).then(hex);
    if (typeof require==="function") return Promise.resolve(require("crypto").createHash("sha256").update(bytes).digest("hex"));
    return Promise.reject(new Error("no puedo calcular SHA-256 en este entorno"));
  }
  function verified(gz){
    if (!gz || gz.length!==FREEDOOM_DATA.size) return Promise.resolve(false);
    return sha256(gz).then(function(h){ return h===FREEDOOM_DATA.sha256; });
  }
  function downloadFreedoom(){
    say("Descargando Freedoom ("+(FREEDOOM_DATA.size/1048576).toFixed(1)+" MB, solo la primera vez)…", 0);
    var urls = FREEDOOM_DATA.urls.slice(), lastErr = null;
    function next(){
      var url = urls.shift();
      if (!url) return Promise.reject(lastErr || new Error("sin direcciones de descarga"));
      return fetch(url).then(function(r){ if (!r.ok) throw new Error("HTTP "+r.status); return r.arrayBuffer(); })
        .then(function(b){ var gz = new Uint8Array(b); return verified(gz).then(function(ok){ if (!ok) throw new Error("el archivo descargado no coincide con el SHA-256 esperado"); return gz; }); })
        .catch(function(e){ lastErr = e; return next(); });
    }
    return next().then(function(gz){ idbPut("freedoom", gz); return gz; });
  }
  function builtinWad(){
    return idbGet("freedoom")
      .then(function(gz){ gz = gz ? new Uint8Array(gz) : null; return verified(gz).then(function(ok){ return ok ? gz : downloadFreedoom(); }); })
      .then(gunzip)
      .then(function(b){ return setWad(b, "Freedoom", true); });
  }
  function setWad(bytes, source, quiet){
    var id = identifyWad(bytes);
    wad = { name: id.name, warp: id.warp, bytes: bytes };
    if (!quiet) say("WAD cargado: "+id.name+" ("+(bytes.length/1048576).toFixed(1)+" MB) desde "+source+".", 0, COLOR_OK);
    return wad;
  }
  // caché en IndexedDB (navegador) para no tener que elegir el WAD cada vez
  function idb(){
    return new Promise(function(res, rej){
      if (typeof indexedDB==="undefined") return rej(new Error("sin IndexedDB"));
      var r = indexedDB.open("haxball-doom", 1);
      r.onupgradeneeded = function(){ r.result.createObjectStore("wad"); };
      r.onsuccess = function(){ res(r.result); }; r.onerror = function(){ rej(r.error); };
    });
  }
  function idbPut(key, val){ return idb().then(function(db){ return new Promise(function(res){ var tx = db.transaction("wad", "readwrite"); tx.objectStore("wad").put(val, key); tx.oncomplete = res; tx.onerror = res; }); }).catch(function(){}); }
  function idbDel(key){ return idb().then(function(db){ return new Promise(function(res){ var tx = db.transaction("wad", "readwrite"); tx.objectStore("wad").delete(key); tx.oncomplete = res; tx.onerror = res; }); }).catch(function(){}); }
  function idbGet(key){ return idb().then(function(db){ return new Promise(function(res){ var g = db.transaction("wad").objectStore("wad").get(key); g.onsuccess = function(){ res(g.result || null); }; g.onerror = function(){ res(null); }; }); }).catch(function(){ return null; }); }
  function cacheWad(bytes){ return idbPut("iwad", bytes); }
  function clearCachedWad(){ return idbDel("iwad"); }
  function cachedWad(){ return idbGet("iwad").then(function(b){ return b ? new Uint8Array(b) : null; }); }
  function fetchWad(url){
    say("Descargando WAD…", 0);
    return fetch(url).then(function(r){ if (!r.ok) throw new Error("HTTP "+r.status); return r.arrayBuffer(); }).then(function(b){ var u = new Uint8Array(b); setWad(u, "URL"); cacheWad(u); return wad; });
  }
  function getWad(){
    if (wad) return Promise.resolve(wad);
    if (that.wadPath && typeof require==="function"){
      try { return Promise.resolve(setWad(new Uint8Array(require("fs").readFileSync(that.wadPath)), "wadPath")); }
      catch(e){ say("No pude leer wadPath: "+e.message, 0, COLOR_INFO); }
    }
    return cachedWad().then(function(b){
      if (b){ try { return setWad(b, "la caché"); } catch(e){} }
      if (that.wadUrl) return fetchWad(that.wadUrl).catch(function(e){ say("No pude descargar el WAD ("+e.message+"), uso el incluido.", 0, COLOR_INFO); return builtinWad(); });
      return builtinWad();
    });
  }
  function pickWadFile(){
    if (typeof document==="undefined"){ say("Sin navegador: usá la variable wadPath o \"!doom wad <url>\".", 0, COLOR_INFO); return; }
    var inp = document.createElement("input");
    inp.type = "file"; inp.accept = ".wad,.WAD";
    inp.onchange = function(){
      var f = inp.files && inp.files[0]; if (!f) return;
      f.arrayBuffer().then(function(b){
        try { var u = new Uint8Array(b); setWad(u, f.name); cacheWad(u); say("Listo. Escribí \""+that.comando+"\" para jugar.", 0, COLOR_OK); }
        catch(e){ say("WAD inválido: "+e.message, 0, COLOR_INFO); }
      });
    };
    inp.click();
  }

  // ---------- ventana HD local (solo host) ----------
  function hdOpen(){
    if (hd || typeof document==="undefined" || !document.body) return;
    try {
      var box = document.createElement("div");
      box.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:99999;background:#111;border:1px solid #444;border-radius:6px;box-shadow:0 4px 18px #000a;font:12px sans-serif;color:#ddd;user-select:none";
      var bar = document.createElement("div");
      bar.style.cssText = "display:flex;gap:6px;align-items:center;padding:4px 6px;cursor:move;background:#222;border-radius:6px 6px 0 0";
      bar.innerHTML = "<b style='color:#e33;flex:1'>DOOM</b>";
      var btnWad = document.createElement("button"); btnWad.textContent = "Elegir WAD"; btnWad.onclick = pickWadFile;
      var btnX = document.createElement("button"); btnX.textContent = "×"; btnX.onclick = function(){ that.vistaHD = false; hdClose(); };
      [btnWad, btnX].forEach(function(b){ b.style.cssText = "background:#333;color:#ddd;border:1px solid #555;border-radius:3px;cursor:pointer;font-size:11px"; bar.appendChild(b); });
      var cv = document.createElement("canvas"); cv.width = 320; cv.height = 200;
      cv.style.cssText = "display:block;width:480px;height:300px;image-rendering:pixelated";
      box.appendChild(bar); box.appendChild(cv); document.body.appendChild(box);
      var drag = null;
      bar.onmousedown = function(e){ if (e.target!==bar && e.target.tagName!=="B") return; var r = box.getBoundingClientRect(); drag = { x: e.clientX-r.left, y: e.clientY-r.top }; };
      document.addEventListener("mousemove", hdMove = function(e){ if (!drag) return; box.style.left = (e.clientX-drag.x)+"px"; box.style.top = (e.clientY-drag.y)+"px"; box.style.right = box.style.bottom = "auto"; });
      document.addEventListener("mouseup", hdUp = function(){ drag = null; });
      var ctx = cv.getContext("2d");
      hd = { box: box, ctx: ctx, img: ctx.createImageData(320, 200) };
    } catch(e){ hd = null; }
  }
  var hdMove = null, hdUp = null;
  function hdClose(){
    if (!hd) return;
    try { hd.box.remove(); document.removeEventListener("mousemove", hdMove); document.removeEventListener("mouseup", hdUp); } catch(e){}
    hd = null;
  }
  function hdDraw(){
    if (!hd || !doom) return;
    var src = doom.screen(), d = hd.img.data;
    for (var i=0, j=0; i<64000; i++, j+=4){ var c = src[i]; d[j] = (c>>16)&255; d[j+1] = (c>>8)&255; d[j+2] = c&255; d[j+3] = 255; }
    hd.ctx.putImageData(hd.img, 0, 0);
  }

  // ---------- cancha ----------
  function gridConfig(){
    var cols = Math.max(4, that.columnas|0), rows = Math.max(3, that.filas|0);
    while (cols*rows > MAX_PIXELS){ if (cols/rows > 2) cols--; else rows--; }
    return { cols: cols, rows: rows, size: Math.max(4, that.tamPixel|0) };
  }
  function buildStadium(g){
    var W = g.cols*g.size, H = g.rows*g.size, r = +(g.size*0.72).toFixed(2), discs = [];
    for (var y=0;y<g.rows;y++)
      for (var x=0;x<g.cols;x++)
        discs.push({ pos: [ (x+0.5)*g.size - W/2, (y+0.5)*g.size - H/2 ], radius: r, color: "000000", invMass: 0, damping: 1, cMask: [], cGroup: [] });
    // HUD: 6 discos de salud (izquierda) y 6 de munición (derecha) debajo de la pantalla
    var hr = Math.max(3, g.size*0.32), hy = H/2 + g.size*0.9, step = hr*2.6;
    for (var i=0;i<6;i++) discs.push({ pos: [ -W/2 + hr + i*step, hy ], radius: hr, color: "202020", invMass: 0, damping: 1, cMask: [], cGroup: [] });
    for (var i=0;i<6;i++) discs.push({ pos: [ W/2 - hr - i*step, hy ], radius: hr, color: "202020", invMass: 0, damping: 1, cMask: [], cGroup: [] });
    var far = H/2 + 2000;
    var json = {
      name: "DOOM", width: W/2 + g.size*2, height: H/2 + g.size*2,
      cameraWidth: 0, cameraHeight: 0, maxViewWidth: Math.round(W + g.size*1.5), cameraFollow: "ball",
      spawnDistance: 0, redSpawnPoints: [[0, far]], blueSpawnPoints: [[0, far]],
      canBeStored: false, kickOffReset: "full",
      bg: { type: "none", color: "000000" },
      vertexes: [], segments: [], goals: [], planes: [], joints: [], discs: discs,
      playerPhysics: { radius: 1, acceleration: 0, kickingAcceleration: 0, kickStrength: 0, kickback: 0, damping: 0, cMask: [], cGroup: [] },
      ballPhysics: { radius: 1, color: "000000", invMass: 0, damping: 1, cMask: [], cGroup: [] }
    };
    return Utils.parseStadium(JSON.stringify(json));
  }

  // ---------- render a discos ----------
  function sendFrame(){
    var g = grid, src = doom.screen(), cols = g.cols, rows = g.rows;
    var gs = doom.status(3), inLevel = gs===0 && !doom.status(10);
    var H = (inLevel && !doom.status(6)) ? 168 : 200; // en juego: sin la barra de estado
    var n = cols*rows, R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n);
    for (var cy=0; cy<rows; cy++){
      var y0 = Math.floor(cy*H/rows), y1 = Math.floor((cy+1)*H/rows);
      for (var cx=0; cx<cols; cx++){
        var x0 = Math.floor(cx*320/cols), x1 = Math.floor((cx+1)*320/cols), r = 0, gg = 0, b = 0, k = 0;
        for (var y=y0; y<y1; y+=2){ var row = y*320; for (var x=x0; x<x1; x+=2){ var c = src[row+x]; r += (c>>16)&255; gg += (c>>8)&255; b += c&255; k++; } }
        var i = cy*cols+cx; R[i] = r/k; G[i] = gg/k; B[i] = b/k;
      }
    }
    var gain = 1, off = 0;
    if (that.contraste){
      var L = new Float32Array(n); for (var i=0;i<n;i++) L[i] = (R[i]+G[i]+B[i])/3;
      var s = Array.from(L).sort(function(a,b){ return a-b; });
      var tlo = s[Math.floor(n*0.03)], thi = s[Math.min(n-1, Math.floor(n*0.97))];
      lo += (tlo-lo)*0.35; hi += (thi-hi)*0.35; // suavizado para evitar parpadeo
      var span = Math.max(hi-lo, 40); gain = 255/span; off = lo;
    }
    var thr = that.umbralColor|0, last = g.last;
    for (var i=0;i<n;i++){
      var r = (R[i]-off)*gain, gg = (G[i]-off)*gain, b = (B[i]-off)*gain;
      if (that.contraste){ var m = (r+gg+b)/3; r = m+(r-m)*1.3; gg = m+(gg-m)*1.3; b = m+(b-m)*1.3; }
      r = r<0?0:r>255?255:r|0; gg = gg<0?0:gg>255?255:gg|0; b = b<0?0:b>255?255:b|0;
      var col = (r<<16)|(gg<<8)|b, o = last[i];
      if (o>=0){
        var d = Math.abs(r-((o>>16)&255)) + Math.abs(gg-((o>>8)&255)) + Math.abs(b-(o&255));
        if (d<=thr) continue;
      }
      last[i] = col;
      that.room.setDiscProperties(1+i, { color: col });
    }
  }
  function sendHud(){
    var base = 1 + grid.cols*grid.rows, inLevel = doom.status(3)===0;
    var hp = inLevel ? doom.status(0) : 0, ammo = inLevel ? doom.status(2) : -1, maxA = doom.status(9);
    var cols = [];
    for (var i=0;i<6;i++){
      var on = hp > i*100/6;
      cols.push(!on ? 0x202020 : (hp>66 ? 0x30d030 : hp>33 ? 0xe0c020 : 0xe02020));
    }
    for (var i=0;i<6;i++){
      var frac = ammo<0 ? 0 : ammo/Math.max(1, Math.min(maxA, 100));
      cols.push(ammo<0 ? 0x303060 : (frac > i/6 ? 0xffb000 : 0x202020));
    }
    for (var i=0;i<12;i++) if (hudLast[i]!==cols[i]){ hudLast[i] = cols[i]; that.room.setDiscProperties(base+i, { color: cols[i] }); }
  }

  // ---------- entrada ----------
  function key(down, code){ if (doom) doom.key(down, code); }
  function tap(code){ key(true, code); pendingRelease.push(code); } // se suelta después de un tic
  function releaseAll(){
    Object.keys(bitKey).forEach(function(b){ key(false, bitKey[b]); }); bitKey = {};
    pendingRelease.forEach(function(c){ key(false, c); }); pendingRelease = []; curInput = 0;
  }
  function inMenu(){ return !doom || doom.status(6) || doom.status(3)!==0; }
  function applyInput(v){
    if (!doom) return;
    var changed = v ^ curInput; curInput = v;
    if (!changed) return;
    var menu = inMenu();
    [[1, menu?DK.UP:DK.UP], [2, DK.DOWN], [4, (strafeMode&&!menu)?DK.STRAFE_L:DK.LEFT], [8, (strafeMode&&!menu)?DK.STRAFE_R:DK.RIGHT]].forEach(function(p){
      var bit = p[0]; if (!(changed & bit)) return;
      if (v & bit){ bitKey[bit] = p[1]; key(true, p[1]); }
      else if (bitKey[bit]!=null){ key(false, bitKey[bit]); delete bitKey[bit]; }
    });
    if (changed & 16){
      if (v & 16){
        if (menu){ tap(DK.ENTER); }
        else { bitKey[16] = DK.FIRE; key(true, DK.FIRE); tap(DK.USE); }
      }
      else if (bitKey[16]!=null){ key(false, bitKey[16]); delete bitKey[16]; }
    }
  }
  function setRun(on){ if (on===runHeld || !doom) return; runHeld = on; key(on, DK.RSHIFT); }

  // ---------- ciclo de vida ----------
  function startDoom(byId){
    if (running){ say("Ya está corriendo. \""+that.comando+" salir\" para terminar.", byId); return; }
    (wasmBytes ? Promise.resolve(wasmBytes) : gunzip(b64ToBytes(DOOM_WASM_GZ_B64))).then(function(b){ wasmBytes = b; return getWad(); }).then(function(w){
      if (!w){
        say("No pude cargar ningún WAD.", byId, COLOR_INFO);
        return;
      }
      var files = {}; files[w.name] = w.bytes;
      var args = ["-iwad", w.name, "-mb", "16", "-skill", String(that.dificultad|0 || 3)];
      if (!that.empezarEnMenu) args = args.concat(["-warp"], w.warp);
      doom = createDoom(wasmBytes, files, args, function(s){ if (/error|R_|W_GetNum/i.test(s)) console.log("[DOOM] "+s); });
      if (doom.dead){ say("El motor no pudo arrancar: "+(doom.dead.message||doom.dead), 0, COLOR_INFO); doom = null; return; }
      grid = gridConfig(); grid.last = new Int32Array(grid.cols*grid.rows).fill(-1); hudLast = [];
      var st;
      try { st = buildStadium(grid); } catch(e){ say("Error creando la cancha: "+e, 0, COLOR_INFO); doom = null; return; }
      var r = that.room;
      prev = { stadium: r.stadium, timeLimit: r.timeLimit, scoreLimit: r.scoreLimit };
      ignoreStopUntil = now()+1500; stopping = true; try { r.stopGame(); } catch(e){} stopping = false;
      r.setTimeLimit(0); r.setScoreLimit(0);
      r.setCurrentStadium(st);
      if (controllerId==null || !r.getPlayer(controllerId)) controllerId = byId;
      var cp = r.getPlayer(controllerId);
      if (cp && cp.team.id===0) r.setPlayerTeam(controllerId, 1);
      running = true; t0 = now(); lastSend = -1e9; lastHud = -1e9; lastMap = -1; lastGameState = -1; lo = 0; hi = 255;
      curInput = 0; bitKey = {}; pendingRelease = []; runHeld = false; strafeMode = false;
      if (that.correr) setRun(true);
      r.startGame();
      if (that.vistaHD) hdOpen();
      var cn = cp ? cp.name : "?";
      say("¡DOOM iniciado! Controla: "+cn+". ↑↓ avanzar/retroceder · ←→ girar · patear = disparar/abrir puertas. \""+that.comando+" ayuda\" para más.", null, COLOR_OK);
    }).catch(function(e){ say("No pude cargar el juego: "+(e && e.message || e), 0, COLOR_INFO); });
  }
  function stopDoom(restore){
    if (!running) return;
    running = false; releaseAll(); doom = null; grid = null;
    if (restore!==false){
      var r = that.room;
      stopping = true; try { r.stopGame(); } catch(e){} stopping = false;
      try { if (prev && prev.stadium) r.setCurrentStadium(prev.stadium); if (prev){ r.setTimeLimit(prev.timeLimit); r.setScoreLimit(prev.scoreLimit); } } catch(e){}
    }
    prev = null;
    say("DOOM terminado.", null, COLOR_DIM);
  }

  this.onGameTick = function(){
    if (!running || !doom) return;
    var t = now()-t0, c = doom.clock();
    if (t - c > 250){ t0 += (t-c-250); t = c+250; } // si el host se trabó, no acelerar de golpe
    if (t - c >= TIC_MS){
      var drawn = doom.tick(t);
      if (pendingRelease.length){ pendingRelease.forEach(function(k){ key(false, k); }); pendingRelease = []; }
      if (doom.dead){ say("El motor se detuvo: "+(doom.dead.message||doom.dead), null, COLOR_INFO); Utils.runAfterGameTick(function(){ stopDoom(); }); return; }
      if (drawn && hd) hdDraw();
    }
    if (t - lastSend >= 1000/Math.max(1, that.fps|0)){ lastSend = t; sendFrame(); }
    if (t - lastHud >= 250){
      lastHud = t; sendHud();
      var gs = doom.status(3), map = doom.status(5);
      if (gs===0 && (map!==lastMap || lastGameState!==0)){
        if (map!==lastMap){ var ep = Math.floor(map/100), mp = map%100; say(wad && wad.warp.length===2 ? "Nivel E"+ep+"M"+mp : "Nivel MAP"+(mp<10?"0":"")+mp, null, COLOR_DIM); }
        lastMap = map;
      }
      lastGameState = gs;
    }
  };

  this.onPlayerInputChange = function(id, value){ if (running && id===controllerId) applyInput(value); };

  this.onOperationReceived = function(type, msg){
    if (type===OperationType.SendInput){
      if (running && msg.byId===controllerId) applyInput(msg.input);
      return true;
    }
    if (type!==OperationType.SendChat || typeof msg.text!=="string") return true;
    var pre = String(that.comando || "!doom").toLowerCase(), txt = msg.text.trim();
    if (txt.toLowerCase().indexOf(pre)!==0) return true;
    var rest = txt.slice(pre.length);
    if (rest && rest[0]!==" ") return true;
    var parts = rest.trim().split(/\s+/).filter(Boolean), cmd = (parts[0]||"").toLowerCase(), by = msg.byId;
    setTimeout(function(){ command(cmd, parts.slice(1), by, rest.trim().slice(parts[0] ? parts[0].length : 0).trim()); }, 0);
    return false; // los comandos no aparecen en el chat
  };

  function command(cmd, args, by, rawArgs){
    var P = that.comando;
    switch(cmd){
      case "": case "iniciar": case "start": case "jugar":
        if (!isPriv(by)) return say("Solo el host o un admin puede iniciar DOOM.", by);
        if (running && cmd==="") return say("Ya está corriendo. \""+P+" ayuda\" para ver los comandos.", by);
        return startDoom(by);
      case "salir": case "stop": case "parar":
        if (!isPriv(by)) return say("Solo el host o un admin puede terminar DOOM.", by);
        if (!running) return say("No está corriendo.", by);
        return stopDoom();
      case "control": {
        if (!isPriv(by)) return say("Solo el host o un admin puede dar el control.", by);
        var id = args[0]!=null ? parseInt(String(args[0]).replace(/^[#@]/, "")) : by;
        var p = that.room.getPlayer(id);
        if (!p) return say("No existe el jugador con id "+args[0]+".", by);
        releaseAll(); controllerId = id;
        if (running && p.team.id===0) that.room.setPlayerTeam(id, 1);
        return say("Ahora controla: "+p.name+".", null, COLOR_OK);
      }
      case "ayuda": case "help":
        say("Controles: ↑↓ avanzar/retroceder · ←→ girar · patear = disparar + usar (en menús: Enter).", by);
        say(P+" (iniciar) · "+P+" salir · "+P+" control [id] · "+P+" enter/esc/si/no · "+P+" arma 1-7 · "+P+" mapa · "+P+" strafe · "+P+" correr", by);
        return say(P+" tipear <texto> (trucos) · "+P+" hd · "+P+" elegirwad · "+P+" wad <url> · "+P+" freedoom (volver al WAD incluido)", by);
      case "wad":
        if (by!==0) return say("Solo el host puede cargar el WAD.", by);
        if (!rawArgs) return say("Uso: "+P+" wad <url>", by);
        return fetchWad(rawArgs).catch(function(e){ say("No pude descargar el WAD: "+e.message, 0, COLOR_INFO); });
      case "freedoom":
        if (by!==0) return say("Solo el host puede cambiar el WAD.", by);
        wad = null; clearCachedWad();
        return say("Listo: se va a usar el Freedoom incluido"+(running ? " (desde la próxima partida)." : "."), 0, COLOR_OK);
      case "elegirwad":
        if (by!==0) return say("Solo el host puede cargar el WAD.", by);
        hdOpen(); return pickWadFile();
      case "hd":
        if (by!==0) return say("La ventana HD es solo para el host.", by);
        that.vistaHD = !hd; return hd ? hdClose() : (hdOpen(), hdDraw());
    }
    if (!running) return say("DOOM no está corriendo. \""+P+"\" para iniciar.", by);
    if (!canPlay(by)) return say("Solo quien tiene el control (o un admin) puede hacer eso.", by);
    switch(cmd){
      case "enter": return tap(DK.ENTER);
      case "esc": case "menu": return tap(DK.ESCAPE);
      case "si": case "sí": case "y": return tap(DK.Y);
      case "no": case "n": return tap(DK.N);
      case "mapa": case "map": return tap(DK.TAB);
      case "arma": case "weapon": {
        var n = parseInt(args[0]); if (!(n>=1 && n<=7)) return say("Uso: "+P+" arma 1-7", by);
        return tap(48+n);
      }
      case "strafe":
        strafeMode = !strafeMode; releaseAll();
        return say("←/→ ahora "+(strafeMode ? "hacen strafe (moverse de costado)." : "giran."), by);
      case "correr":
        that.correr = !runHeld; setRun(!runHeld);
        return say("Correr siempre: "+(runHeld ? "sí" : "no")+".", by);
      case "tipear": case "type": {
        var s = (rawArgs||"").toLowerCase().replace(/[^a-z0-9 ]/g, "").slice(0, 24);
        for (var i=0;i<s.length;i++){ var c = s.charCodeAt(i); key(true, c); key(false, c); }
        return;
      }
    }
    say("Comando desconocido. \""+P+" ayuda\".", by);
  }

  this.onGameStop = function(){ if (running && !stopping && now()>ignoreStopUntil) stopDoom(true); };
  this.onStadiumChange = function(st, byId){ if (running && !stopping && byId!==0 && now()>ignoreStopUntil) stopDoom(false); }; // si otro cambia la cancha, se corta
  this.onPlayerLeave = function(p){
    if (p.id===controllerId){ releaseAll(); controllerId = null; if (running) say("El jugador que controlaba se fue. Un admin puede usar \""+that.comando+" control <id>\".", null, COLOR_INFO); }
  };
  this.onPlayerTeamChange = function(id, teamId){ if (id===controllerId && teamId===0) releaseAll(); };

  this._engine = function(){ return doom; }; // para pruebas
  this.initialize = function(){};
  this.finalize = function(){ if (running) stopDoom(true); hdClose(); doom = null; };
};
