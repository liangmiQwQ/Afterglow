import { execFileSync } from 'node:child_process'

// Packaging changes Electron's nested helpers and invalidates its linker signature.
// Seal the local build without selecting a certificate from the user's keychain.
if (process.platform === 'darwin') {
  const bundle = `release/Afterglow-darwin-${process.arch}/Afterglow.app`
  const codesign = (...args) =>
    execFileSync('/usr/bin/codesign', [...args, bundle], { stdio: 'inherit' })
  codesign('--force', '--deep', '--sign', '-')
  codesign('--verify', '--deep', '--strict', '--verbose=1')
}
