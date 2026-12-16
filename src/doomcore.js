  // ===================== DOOM CORE (doomgeneric WASM + mini WASI) =====================
  function b64ToBytes(b64){
    if (typeof atob === "function"){
      var bin = atob(b64), n = bin.length, out = new Uint8Array(n);
      for (var i=0;i<n;i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(b64, "base64"));
  }

  // gzip -> Uint8Array (navegador: DecompressionStream / pako; node: zlib)
  function gunzip(gz){
    if (typeof require==="function"){ try { return Promise.resolve(new Uint8Array(require("zlib").gunzipSync(gz))); } catch(e){} }
    if (typeof DecompressionStream!=="undefined")
      return new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer().then(function(b){ return new Uint8Array(b); });
    if (typeof pako!=="undefined") return Promise.resolve(pako.ungzip(gz));
    return Promise.reject(new Error("este entorno no puede descomprimir gzip"));
  }

  function createDoom(wasmBytes, files, args, log){
    // files: { "doom1.wad": Uint8Array, ... } (in-memory file system)
    var fs = new Map(), dirs = new Set(["/"]);
    Object.keys(files).forEach(function(k){ fs.set(norm(k), { data: files[k], size: files[k].length }); });
    var fds = new Map(), nextFd = 4, memory = null, inst = null, logBuf = "";
    var dec = new TextDecoder(), enc = new TextEncoder(), lastErr = null;
    function norm(p){ p = String(p).replace(/\\/g, "/"); var parts = [], s = p.split("/"); for (var i=0;i<s.length;i++){ if (!s[i] || s[i]===".") continue; if (s[i]==="..") parts.pop(); else parts.push(s[i]); } return "/"+parts.join("/"); }
    function dv(){ return new DataView(memory.buffer); }
    function u8(){ return new Uint8Array(memory.buffer); }
    function str(ptr, len){ return dec.decode(u8().subarray(ptr, ptr+len)); }
    function ensure(f, cap){ if (f.data.length >= cap) return; var n = new Uint8Array(Math.max(cap, f.data.length*2, 1024)); n.set(f.data.subarray(0, f.size)); f.data = n; }
    function ExitError(code){ this.code = code; this.message = "DOOM exit("+code+")"; }
    var E = { OK:0, BADF:8, EXIST:20, INVAL:28, NOSYS:52, NOENT:44, NOTDIR:54, ISDIR:31 };
    var wasi = {
      fd_close: function(fd){ fds.delete(fd); return E.OK; },
      fd_fdstat_get: function(fd, p){
        var v = dv(), type = fd<=2 ? 2 : (fd===3 ? 3 : (fds.has(fd) ? (fds.get(fd).dir ? 3 : 4) : -1));
        if (type<0) return E.BADF;
        v.setUint8(p, type); v.setUint16(p+2, 0, true);
        v.setBigUint64(p+8, 0xffffffffffffffffn, true); v.setBigUint64(p+16, 0xffffffffffffffffn, true);
        return E.OK;
      },
      fd_fdstat_set_flags: function(){ return E.OK; },
      fd_prestat_get: function(fd, p){ if (fd!==3) return E.BADF; var v = dv(); v.setUint32(p, 0, true); v.setUint32(p+4, 1, true); return E.OK; },
      fd_prestat_dir_name: function(fd, p, len){ if (fd!==3) return E.BADF; u8()[p] = 47; return E.OK; },
      fd_read: function(fd, iovs, n, outp){
        var h = fds.get(fd), v = dv(), total = 0;
        if (fd===0){ v.setUint32(outp, 0, true); return E.OK; }
        if (!h || h.dir) return E.BADF;
        var f = h.file, m = u8();
        for (var i=0;i<n;i++){
          var ptr = v.getUint32(iovs+i*8, true), len = v.getUint32(iovs+i*8+4, true);
          var avail = Math.max(0, Math.min(len, f.size - h.pos));
          if (avail>0){ m.set(f.data.subarray(h.pos, h.pos+avail), ptr); h.pos += avail; total += avail; }
          if (avail<len) break;
        }
        v.setUint32(outp, total, true);
        return E.OK;
      },
      fd_write: function(fd, iovs, n, outp){
        var v = dv(), total = 0, m = u8();
        for (var i=0;i<n;i++){
          var ptr = v.getUint32(iovs+i*8, true), len = v.getUint32(iovs+i*8+4, true);
          if (fd===1 || fd===2){
            logBuf += dec.decode(m.subarray(ptr, ptr+len));
            var nl; while ((nl = logBuf.indexOf("\n"))>=0){ var line = logBuf.slice(0, nl); if (/error|not found|failure/i.test(line)) lastErr = line.trim(); log && log(line); logBuf = logBuf.slice(nl+1); }
          }
          else {
            var h = fds.get(fd); if (!h || h.dir) return E.BADF;
            var f = h.file; if (h.append) h.pos = f.size;
            ensure(f, h.pos+len); f.data.set(m.subarray(ptr, ptr+len), h.pos); h.pos += len; if (h.pos>f.size) f.size = h.pos;
          }
          total += len;
        }
        v.setUint32(outp, total, true);
        return E.OK;
      },
      fd_seek: function(fd, off, whence, outp){
        var h = fds.get(fd); if (!h || h.dir) return E.BADF;
        off = Number(off);
        var np = whence===0 ? off : (whence===1 ? h.pos+off : h.file.size+off);
        if (np<0) return E.INVAL;
        h.pos = np; dv().setBigUint64(outp, BigInt(np), true);
        return E.OK;
      },
      path_open: function(dirfd, dirflags, pp, pl, oflags, rb, ri, fdflags, outp){
        var path = norm(str(pp, pl));
        if (dirs.has(path)){ var fd0 = nextFd++; fds.set(fd0, { dir: true, path: path }); dv().setUint32(outp, fd0, true); return E.OK; }
        if (oflags & 2) return E.NOTDIR;
        var f = fs.get(path);
        if (!f){
          if (!(oflags & 1)) return E.NOENT;
          f = { data: new Uint8Array(1024), size: 0 }; fs.set(path, f);
        }
        else if (oflags & 4) return E.EXIST;
        if (oflags & 8) f.size = 0;
        var fd = nextFd++;
        fds.set(fd, { file: f, pos: 0, append: !!(fdflags & 1) });
        dv().setUint32(outp, fd, true);
        return E.OK;
      },
      path_create_directory: function(fd, pp, pl){ var p = norm(str(pp, pl)); if (dirs.has(p)) return E.EXIST; dirs.add(p); return E.OK; },
      path_remove_directory: function(fd, pp, pl){ dirs.delete(norm(str(pp, pl))); return E.OK; },
      path_unlink_file: function(fd, pp, pl){ var p = norm(str(pp, pl)); if (!fs.has(p)) return E.NOENT; fs.delete(p); return E.OK; },
      path_rename: function(fd, op, ol, nfd, np, nl){ var a = norm(str(op, ol)), b = norm(str(np, nl)); var f = fs.get(a); if (!f) return E.NOENT; fs.delete(a); fs.set(b, f); return E.OK; },
      proc_exit: function(code){ throw new ExitError(code); }
    };
    var module = new WebAssembly.Module(wasmBytes);
    inst = new WebAssembly.Instance(module, { wasi_snapshot_preview1: wasi });
    memory = inst.exports.memory;
    var X = inst.exports;
    X._initialize && X._initialize();

    // argv
    var argv = ["doom"].concat(args || []);
    var ptrs = argv.map(function(a){ var b = enc.encode(a+"\0"), p = X.hx_malloc(b.length); u8().set(b, p); return p; });
    var arr = X.hx_malloc(4*ptrs.length);
    ptrs.forEach(function(p, i){ dv().setUint32(arr+4*i, p, true); });
    var dead = null;
    function guard(fn){
      if (dead) return 0;
      try { return fn(); }
      catch(e){ if (logBuf){ if (/error|not found|failure/i.test(logBuf)) lastErr = logBuf.trim(); logBuf = ""; } dead = new Error(lastErr || (e && e.message) || String(e)); log && log("[DOOM] " + dead.message); return 0; }
    }
    guard(function(){ X.hx_start(ptrs.length, arr); });
    return {
      get dead(){ return dead; },
      tick: function(absMs){ return guard(function(){ return X.hx_tick(absMs|0); }); },
      clock: function(){ return dead ? 0 : X.hx_clock(); },
      key: function(pressed, code){ if (!dead) X.hx_key(pressed?1:0, code); },
      // returns Uint32Array of 320*200 pixels (0x00RRGGBB)
      screen: function(){ return new Uint32Array(memory.buffer, X.hx_screen(), 320*200); },
      status: function(i){ return dead ? 0 : X.hx_status(i); },
      files: fs
    };
  }

  // doomkeys.h
  var DK = { RIGHT:0xae, LEFT:0xac, UP:0xad, DOWN:0xaf, STRAFE_L:0xa0, STRAFE_R:0xa1, USE:0xa2, FIRE:0xa3, ESCAPE:27, ENTER:13, TAB:9, RSHIFT:0x80+0x36, Y:121, N:110 };
