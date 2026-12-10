/**
 * electron-builder afterSign hook (macOS): signs Nimbus.app with the same certificate on every build,
 * so macOS keeps Accessibility, Screen Recording and the other permissions across updates.
 *
 * macOS ties each permission to the app's signature. An ad-hoc signature changes with every build, so
 * each update looked like a new app and permissions had to be granted again. Signed with one fixed
 * certificate (even a self-signed one), the app's designated requirement stays the same:
 *   identifier "io.github.smtthese.nimbus" and certificate root (or leaf) = H"<the certificate hash>"
 *
 * Which certificate: NIMBUS_SIGN_IDENTITY (its SHA-1 hash or name), from NIMBUS_SIGN_KEYCHAIN when set
 * (the release workflow imports it into a temporary keychain), else a "Nimbus Code Signing" identity
 * in the login keychain. With none, or in a Developer ID build (electron-builder.signed.yml), this does
 * nothing and the build is as before.
 */
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const NAME = 'Nimbus Code Signing';

function findIdentity(keychain) {
  const wanted = (process.env.NIMBUS_SIGN_IDENTITY || '').trim();
  const args = ['find-identity', '-p', 'codesigning'];
  if (keychain) args.push(keychain);
  let out = '';
  try {
    out = execFileSync('/usr/bin/security', args, { encoding: 'utf8' });
  } catch {
    return wanted || null;
  }
  // Self-signed identities are listed without -v (they are not trusted by Apple), which is fine here
  for (const line of out.split('\n')) {
    const m = /^\s*\d+\)\s+([0-9A-F]{40})\s+"([^"]+)"/.exec(line);
    if (!m) continue;
    if (wanted ? m[1] === wanted.toUpperCase() || m[2] === wanted : m[2] === NAME) return m[1];
  }
  return wanted || null;
}

exports.default = async function stableSign(context) {
  if (context.electronPlatformName !== 'darwin') return;
  // electron-builder.signed.yml (hardened, Developer ID): re-signing here would undo Apple's signature
  if (context.packager.platformSpecificBuildOptions.hardenedRuntime) return;
  const keychain = (process.env.NIMBUS_SIGN_KEYCHAIN || '').trim() || null;
  const identity = findIdentity(keychain);
  if (!identity && keychain) throw new Error('stable-sign: the signing keychain has no Nimbus certificate; refusing to ship an ad-hoc build');
  if (!identity) {
    console.log('  • stable-sign: no Nimbus signing certificate, keeping the ad-hoc signature (permissions reset on update)');
    return;
  }
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  const entitlements = path.join(context.packager.projectDir, 'build', 'entitlements.mac.plist');
  const args = ['--force', '--deep', '--timestamp=none', '--sign', identity, '--entitlements', entitlements];
  if (keychain) args.push('--keychain', keychain);
  execFileSync('/usr/bin/codesign', [...args, app], { stdio: 'inherit' });
  const req = execFileSync('/usr/bin/codesign', ['-d', '-r-', app], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (!/certificate (leaf|root) = H"/.test(req)) throw new Error(`stable-sign: ${app} did not get a certificate-based signature:\n${req}`);
  console.log(`  • stable-sign: signed ${path.basename(app)} with a fixed certificate, so permissions stay after updates`);
};
