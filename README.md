# DOOM para Haxball / DOOM for Haxball

Plugin de [node-haxball](https://github.com/wxyz-abcd/node-haxball) que corre el DOOM clásico en el host y lo dibuja en la cancha con discos de colores. Todos lo ven con el cliente normal de Haxball.
/ A node-haxball plugin that runs classic DOOM on the host and draws it on the field with colored discs, visible to everyone in the regular Haxball client.

## Licencias / Licenses
- **Plugin y motor / Plugin and engine:** GNU GPL v2 (`licenses/GPL-2.0.txt`). El motor es [doomgeneric](https://github.com/ozkl/doomgeneric) (commit `e257a09527062bfb986b6e5e0780839b6cbd5b71`), basado en Chocolate Doom. / The engine is doomgeneric, based on Chocolate Doom.
- **Datos / Data:** `data/freedoom1-lite.wad.gz` es una versión reducida de [Freedoom](https://freedoom.github.io) 0.13.0 Phase 1: solo el episodio 1, sin sonido ni música y sin las texturas que no se usan. Tiene licencia tipo BSD (`licenses/FREEDOOM-COPYING.txt`, colaboradores en `licenses/FREEDOOM-CREDITS.txt`). / A trimmed version of Freedoom 0.13.0 Phase 1 (episode 1 only, no audio, unused textures removed), under Freedoom's BSD-style license.

## Estructura / Layout
| Ruta / Path | Qué es / What it is |
|---|---|
| `engine/doomgeneric_haxball.c`, `engine/hx_stubs.c` | Los únicos archivos nuevos del motor; no se modificó ningún archivo original de doomgeneric. / The only new engine files; no original doomgeneric file was modified. |
| `engine/build.sh` | Compila `engine/doom.wasm` (clang 18, wasi-sdk 25 sysroot, `-Oz`). / Builds `engine/doom.wasm`. |
| `tools/prune_freedoom.py` | Genera el WAD reducido a partir de `freedoom1.wad` (de `freedoom-0.13.0.zip`). / Builds the trimmed WAD from `freedoom1.wad`. |
| `tools/build_plugin.js` | Genera `dist/DOOM.js`: incrusta el motor y escribe la URL y el SHA-256 del WAD. / Builds `dist/DOOM.js`, embedding the engine and writing the WAD URL and SHA-256. |
| `src/` | Código del plugin. / Plugin source. |

## Compilar / Build
```sh
./engine/build.sh
python3 tools/prune_freedoom.py freedoom1.wad freedoom1-lite.wad engine/doomgeneric/doomgeneric/
python3 -c "import gzip;open('data/freedoom1-lite.wad.gz','wb').write(gzip.compress(open('freedoom1-lite.wad','rb').read(),9,mtime=0))"
node tools/build_plugin.js
```

## Datos descargados / Downloaded data
El plugin descarga `data/freedoom1-lite.wad.gz` la primera vez. Lo toma del commit `3a9674b6f473e40a4ed2f141189795b9eaed7180` (fijo, no cambia), primero desde `raw.githubusercontent.com` y, si falla, desde jsDelivr. Comprueba su SHA-256 contra el hash escrito en el plugin y lo guarda en IndexedDB. Para cambiar el WAD hace falta una versión nueva del plugin.
/ The plugin downloads `data/freedoom1-lite.wad.gz` once, pinned to commit `3a9674b6f473e40a4ed2f141189795b9eaed7180` (raw.githubusercontent.com, with jsDelivr as fallback). It checks its SHA-256 against the hash written in the plugin and caches it in IndexedDB. Changing the WAD requires a new plugin version.

SHA-256 (`data/freedoom1-lite.wad.gz`): `3b7b57736b0add0bfd2526f8a38679c06b06928add341a57ca1d48e1280f12a1`
