#!/bin/sh
# Compile the Blood core to web/wasm/only_blood.wasm.
# Needs `blood` 0.0.19 plus Clang 19+ and wasm-ld; set BLOOD_CC and BLOOD_WASM_LD if they are not on PATH.
set -eu
cd "$(dirname "$0")/../core"
exec blood build ob.version -o ../web/wasm/only_blood.wasm --emit cdylib --target wasm32-unknown-unknown --release
