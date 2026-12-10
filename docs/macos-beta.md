# macOS Apple Silicon beta

This is an experimental, unsigned Apple Silicon build. It includes a native CPU/Metal local AI runtime. Automatic updates are disabled. Intel Macs, code signing, notarization, and full feature parity have not been verified.

## Build

Use Node.js 22.12 or later and install the repository's npm dependencies. Provision the [python-build-standalone release](https://github.com/astral-sh/python-build-standalone/releases/tag/20261201) and wheelhouse once, outside the package build. From `apps/desktop` on Apple Silicon:

```sh
mkdir -p runtime/wheelhouse-macos-arm64 runtime/provision-macos
curl -fL 'https://github.com/astral-sh/python-build-standalone/releases/download/20261201/cpython-3.12.16%2B20261201-aarch64-apple-darwin-install_only.tar.gz' -o runtime/python-macos-arm64.tar.gz &&
printf '%s  %s\n' '0e261d16dc690890b864c7e4895dd353b2b90d53177822ad3c16c5949e1417c2' 'runtime/python-macos-arm64.tar.gz' | shasum -a 256 -c - &&
tar -xzf runtime/python-macos-arm64.tar.gz -C runtime/provision-macos &&
PIP_CONFIG_FILE=/dev/null runtime/provision-macos/python/bin/python3 -m pip download --only-binary=:all: --require-hashes --dest runtime/wheelhouse-macos-arm64 -r scripts/requirements-runtime-macos-arm64.txt
```

The archive and wheelhouse are ignored by Git. The macOS lock uses the Windows runtime versions where applicable and adds the packages needed for macOS, Gateway and Telegram. Then run `npm run package:mac:beta`. The command verifies the archive and wheel hashes, prepares Python and installs the in-tree Sidekick source without network access, and creates `apps/desktop/release/mac-arm64/Lastbrowser.app`. It stages the new runtime before replacing the old one and refuses replacement when a process is using it. Close Lastbrowser and any terminal using that runtime before rebuilding.

This produces an experimental unsigned bundle. Exact dependencies and the Python archive are pinned, but bit-for-bit reproducibility, the macOS-specific dependency license inventory, signing, notarization, installation and updates have not been verified. It is not a public release.

## Current verification

A development build and an initial packaged build launched on Apple Silicon. In both, the bundled Sidekick server started and served authenticated requests. The catalog's LFM model passed its tool-calling self-test using CPU and Metal in development, and Metal using the executable and libraries copied into the app bundle. The latest packaged-app smoke test passed all 71 checks, including bookmark import and removal, navigation, a simulated stale navigation event, download, HTTP redirect, tabs, history and split views. A preceding run timed out during bookmark automation and should be investigated if it recurs. The doctor check passed with one nonblocking missing-API-key warning. The packaged PTY ran zsh, and the bundled Sidekick command worked after its runtime was copied to another path. Chat, permissions, wider macOS integration, the local AI user flow and operation on a second Mac still require hands-on testing.
