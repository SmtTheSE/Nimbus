# Opening Nimbus on a Mac without the "blocked" warning

macOS shows "Nimbus was blocked to protect your Mac" until the app is signed with an Apple **Developer ID** and checked (notarized) by Apple. The release workflow does both as soon as the five secrets below exist. Until then, releases are built as before.

Never put the certificate, its password or the app-specific password in this repository, a chat or an issue.

## Set it up once

1. **Join the [Apple Developer Program](https://developer.apple.com/programs/enroll/)** ($99 a year). A free Apple account is not enough. If you join as an organization, the account holder creates the certificate.

2. **Create the certificate.** In Xcode: **Settings → Accounts →** your team **→ Manage Certificates → + → Developer ID Application**. "Apple Development" and "Apple Distribution" certificates do not work for this.

3. **Export it.** In Keychain Access, under **My Certificates**, right-click **Developer ID Application: …**, choose **Export**, and save it as `NimbusDeveloperID.p12` outside this repository, with a strong password. Keep a backup somewhere safe.

4. **Make an app-specific password** at [account.apple.com](https://account.apple.com) under **Sign-In and Security → App-Specific Passwords**.

5. **Find your Team ID** (10 characters) under **Membership details** at [developer.apple.com/account](https://developer.apple.com/account).

6. **Add the secrets** in GitHub under **Settings → Secrets and variables → Actions**:

   | Secret | Value |
   | --- | --- |
   | `CSC_LINK` | The `.p12` file as base64. `base64 -i NimbusDeveloperID.p12 \| pbcopy` copies it |
   | `CSC_KEY_PASSWORD` | The password you gave the `.p12` file |
   | `APPLE_ID` | The email of your Apple Developer account |
   | `APPLE_APP_SPECIFIC_PASSWORD` | The password from step 4 |
   | `APPLE_TEAM_ID` | The Team ID from step 5 |

   Add all five together. A certificate without the rest stops the Mac build.

## Try it before anyone gets it

Push a version bump to a `release-candidate/*` branch. That builds, signs and notarizes without publishing. Then download the installer from the workflow run and, on a Mac that has never had Nimbus, check:

- The app opens from Applications with no visit to Privacy & Security.
- A bot can control Mail or Finder after you allow it.
- Voice input works, and so does reading the screen.
- Updating an older Nimbus works. macOS asks for Accessibility, Screen Recording and similar permissions once more, because the signature changed.
- Updating from one signed version to the next works, with the permissions kept.

## After the first signed release

Remove the Mac "Open Anyway" instructions from `README.md` (First launch), `.github/release-notes.md` and `src/components/WebInstallPage.tsx`. The Windows ones stay until Windows is signed too.

Keep the secrets in place. Without any of them, a release goes back to the old signature: the warning returns and everyone has to grant permissions again.
