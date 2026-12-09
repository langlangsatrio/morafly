#!/usr/bin/env bash
# Build program + IDL, lalu salin IDL ke web (src/idl). Platform-tools v1.53 dibutuhkan karena
# beberapa crate Solana terbaru memakai edition 2024 yang belum dikenal Cargo bawaan Solana 2.2.
# --arch v3: devnet mengaktifkan SIMD-0500 (deploy SBPF v0/v1/v2 dimatikan), jadi hanya v3 yang bisa di-deploy.
set -euo pipefail
cd "$(dirname "$0")"
ANCHOR="${ANCHOR:-$HOME/.avm/bin/anchor-0.32.1}"
"$ANCHOR" build --no-idl -- --tools-version v1.53 --arch v3
"$ANCHOR" idl build -o target/idl/mora.json
"$ANCHOR" idl type target/idl/mora.json -o target/types/mora.ts 2>/dev/null || true
cp target/idl/mora.json ../src/idl/mora.json
echo "OK: target/deploy/mora.so, IDL disalin ke src/idl/mora.json"
