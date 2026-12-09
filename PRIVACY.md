# Privacy

Nimbus runs on your computer. Using a cloud model or a connected app still sends data to that service. Optional sharing and phone features also use hosted services.

## What stays on your computer

- Chats, bot instructions, memory, routines, reports, approval records and local settings are stored on disk. Browser storage holds mascot looks and interface preferences.
- Files and screen access happen locally. Their contents, screenshots or tool results can become part of a model request when needed for a task.
- API keys and phone tokens can be stored in local configuration files. These files are not an encrypted password vault; protect your computer account and backups.
- The desktop code has no built-in usage analytics or advertising tracker. It does not automatically upload your chat history to a Nimbus analytics server. Connected tools and providers have their own policies.

## What leaves your computer

- **Antigravity and Google:** Nimbus starts the official agent using your sign-in. Prompts, relevant chat context, memory/instructions and tool results can reach its model service. Screen or file content can be included when the task uses it. If you select another model provider, that provider receives the relevant request instead; a local model uses its configured address.
- **Connected apps:** actions involving Gmail, Drive, Calendar and other connectors send the requests and data needed to the connected service. An action can read or change that account's data. Plugins may make additional network calls.
- **GitHub:** the built-in GitHub connection talks to `api.githubcopilot.com/mcp/`, using your GitHub CLI sign-in or a configured token. Nimbus reads a CLI token into memory when connecting; a token you enter in configuration may remain in that configuration.
- **Find places:** Studio sends the search terms and the area you enter to Google Maps with your Maps API key. Nimbus keeps the key encrypted using the operating system credential store and keeps results in the open dialog. You can remove the key in Connected apps. [Google privacy policy](https://policies.google.com/privacy)
- **Updates and downloads:** Nimbus checks GitHub Releases for updates and can download an update in the background. GitHub receives ordinary network request information such as your IP address. Connector installation and logo loading can also download files from their catalog sources. No chats are attached to the update request.
- **Dictation:** if a Gemini key is configured, recorded audio is sent to Google's speech/model endpoint for transcription. Otherwise Nimbus uses Windows/macOS speech recognition. macOS requests on-device recognition when available; OS speech services may have their own network behavior. Local helper audio files are temporary and deletion is attempted after recognition. The text goes into your prompt; sending it starts the normal model flow.

## Optional sharing and phone access

- **Report links:** turning on sharing uploads the report's title and rendered page to `https://nimbus-share.nimbusapp.workers.dev` (or the configured sharing address). The service stores the page, creation time and hashes of the install key, deletion token and IP address for access/rate limits. Anyone with the link can read it. Turn the link off in the report before deleting local data; deleting the local report alone does not remove the hosted copy. A routine refresh updates your local report. Choosing **Publish latest to this link** replaces the public snapshot at the same address. Copies downloaded by others cannot be recalled.
- **Bot links:** the bot card is encoded in the link after `#bot=`; it is not uploaded when the link is created. It includes the bot's instructions and look, but excludes chats, memory, connections and private folder/mail/webhook routines. Anyone you give the link to can read its contents. Opening the link loads the public GitHub Pages site.
- **Phone remote:** Telegram receives messages, voice notes and documents sent through it. Wi-Fi remote serves the paired phone on your local network over HTTP. Phone voice uses the same sharing-service address above for pairing, requests, results, progress and requested screenshots; live audio goes directly to Google. The relay is a separate network service, not a local-only feature.

## Where data lives

- **Windows:** `%APPDATA%\NimbusOrchestrator\`.
- **macOS:** `~/Library/Application Support/NimbusOrchestrator/`.
- These folders include `nimbus-state.json`, `about-me.md`, `memory/`, `reports/`, logs and phone configuration. `NIMBUS_DATA_DIR` can change the location.
- Electron also keeps browser data, cache and interface preferences in its user-data folder: normally `%APPDATA%\Nimbus\` on Windows or `~/Library/Application Support/Nimbus/` on macOS. Source builds may use `nimbus-orchestrator` instead. Antigravity and connected tools keep their own sign-in/session files separately.

## Delete your data

- Turn off report links and phone access first. Disconnect services and revoke access with their providers if you no longer want it.
- Quit Nimbus, stop any background runner, then delete its data and browser-data folders above. Uninstalling alone may leave them behind.
- Delete exports and generated files separately wherever you saved them. Remove Nimbus-specific entries from connected tools if desired; do not delete an entire unrelated app profile.
- Local deletion does not erase data already held by model providers, connected services, Telegram, shared-link recipients or your backups.

Implementation references: [local store](backend/store.ts), [model requests](backend/llm-providers.ts), [GitHub access](backend/github-token.ts), [updates](backend/updates.ts), [dictation](electron/main.ts), [sharing](backend/report-share.ts), [bot links](shared/bot-card.ts), [phone remote](backend/remote/), [share service](share-service/src/worker.mjs).
