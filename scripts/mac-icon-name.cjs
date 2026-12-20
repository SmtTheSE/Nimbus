// macOS remembers an app's icon by its file name, so an update that swaps the picture inside icon.icns can
// go on showing the old one in the Dock and Finder. The name carries a piece of the picture's hash instead.
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

exports.default = async ({ electronPlatformName, appOutDir, packager }) => {
  if (electronPlatformName !== 'darwin') return;
  const contents = path.join(appOutDir, `${packager.appInfo.productFilename}.app`, 'Contents');
  const from = path.join(contents, 'Resources', 'icon.icns');
  const name = `nimbus-${createHash('sha256').update(fs.readFileSync(from)).digest('hex').slice(0, 8)}.icns`;
  fs.renameSync(from, path.join(contents, 'Resources', name));
  execFileSync('plutil', ['-replace', 'CFBundleIconFile', '-string', name, path.join(contents, 'Info.plist')]);
};
