#!/bin/sh
# Compila el motor (doomgeneric) a WebAssembly: engine/doom.wasm
# Requisitos: clang 18 con target wasm32 y wasm-ld (Ubuntu: apt install clang lld), git, curl.
set -e
cd "$(dirname "$0")"
DG_COMMIT=e257a09527062bfb986b6e5e0780839b6cbd5b71   # https://github.com/ozkl/doomgeneric
WASI=25
[ -d doomgeneric ] || git clone https://github.com/ozkl/doomgeneric.git
git -C doomgeneric checkout -q $DG_COMMIT
[ -d wasi-sysroot-$WASI.0 ] || curl -sSL https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-$WASI/wasi-sysroot-$WASI.0.tar.gz | tar xz
[ -d libclang_rt.builtins-wasm32-wasi-$WASI.0 ] || curl -sSL https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-$WASI/libclang_rt.builtins-wasm32-wasi-$WASI.0.tar.gz | tar xz
D=doomgeneric/doomgeneric
# Archivos del motor original (los mismos del Makefile oficial, sin el backend X11) + los dos archivos de este repo.
SRCS=$(grep "^SRC_DOOM" $D/Makefile | sed 's/SRC_DOOM = //; s/doomgeneric_xlib.o//; s/\.o/.c/g' | tr ' ' '\n' | grep . | sed "s#^#$D/#")
clang --target=wasm32-wasi -mexec-model=reactor --sysroot=wasi-sysroot-$WASI.0 -Oz \
  -DDOOMGENERIC_RESX=320 -DDOOMGENERIC_RESY=200 -DNORMALUNIX -D_DEFAULT_SOURCE \
  -D_WASI_EMULATED_SIGNAL -D_WASI_EMULATED_PROCESS_CLOCKS -w -I$D \
  $SRCS doomgeneric_haxball.c hx_stubs.c -o doom.wasm \
  -lwasi-emulated-signal -lwasi-emulated-process-clocks \
  -Llibclang_rt.builtins-wasm32-wasi-$WASI.0 -lclang_rt.builtins-wasm32 -nodefaultlibs -lc \
  -Wl,-z,stack-size=1048576 -Wl,--initial-memory=33554432 -Wl,--max-memory=268435456 -Wl,--strip-all
ls -l doom.wasm
