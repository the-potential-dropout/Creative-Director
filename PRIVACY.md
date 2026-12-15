# Creative Director: Privacy notice

**Effective:** December 15, 2026 · **Version:** 2

**Short version:** Creative Director has **no accounts, no analytics, no tracking, no cookies and no ads**. Your drawings, animations and fonts stay on your device. The Potential Dropout never receives them.

## What stays on your device

- **Website:** projects you save go into the folder on your computer that you choose in **Storage** (your browser asks your permission, and the app remembers the folder only in your browser), or, until you choose one, into your browser's storage (IndexedDB). A few settings (which tab you last used, that you accepted these terms, your saved colour palettes) are stored in your browser's local storage. Nothing is sent to us.
- **Android app:** projects are saved in the folder you choose in **Storage** (including a microSD card; Android keeps the app's permission to that folder only), or, until you choose one, in `Documents/Creative Director` or the app's private storage.
- **Exports** go to your Downloads folder (on Android, `Download/Creative Director`), or wherever you choose in the share menu.
- **Desktop app:** projects are saved in `Documents/Creative Director` (or another folder you choose); exports go to `Downloads/Creative Director`. Settings are stored in the app's own data folder.
- Caption packages you download are cached on your device until you remove them.
- Files you open in the app (images, videos, music, fonts, 3D and CAD files, project files) are processed on your device and not uploaded. Background removal, focus detection, silence removal and captions all run on your device.
- **Media used in video projects:** the website and Android app keep a copy in the app's own storage on your device (or, on the website, in the folder you chose), so projects reopen. The desktop app uses your files where they are, or copies them next to the project if you ask it to.
- **Camera, microphone and screen:** used only while you record, after your device asks you. Recordings stay on your device.
- **An unsaved-work copy** of the video you're editing is kept on your device so it can be recovered after a crash. Choosing "Start fresh" deletes it.
- **Keys for AI services** (desktop app, only if you add them) are encrypted with your computer's own password store and sent only to the service they belong to.

You can delete projects in **Open → Delete**, clear your browser's site data, or uninstall the app. We keep no other copy, so we can't recover deleted work.

## What can leave your device, and when

| What happens | What is sent | To whom |
|---|---|---|
| Visiting the website | A normal web request (your IP address, browser type, the page requested) | **GitHub**, which hosts the site on GitHub Pages and may log requests for security. See GitHub's privacy statement |
| Downloading the Android app | A normal download request | **GitHub** (releases) |
| Tapping **Check for updates** in the app (only when you tap it) | A request for the latest release information | **GitHub** (api.github.com) |
| Tapping **Donate** | You leave Creative Director and open Patreon | **Patreon**, under its own privacy policy |
| Downloading a **caption package** (only when you choose to) | A download request for open-source Whisper model files | **Hugging Face** (model files) and **jsDelivr** (speech engine files). Your audio is never sent; captions are made on your device |
| Downloading the **video converter** (only when you agree to) | A download request for FFmpeg files. Your video is never sent; it's converted on your device | **jsDelivr** |
| Using AI help with Claude Code, Codex CLI, Gemini CLI, or the Claude, OpenAI or Gemini API (desktop app, only when you run it) | What you type. With **Do it for me** or **AI control**, also what the AI asks the app for: file names, project details, captions and preview pictures of your video | **Anthropic**, **OpenAI** or **Google**, under their privacy policies, through your own account |
| Using AI help with Ollama or LM Studio | The same as above | Your own computer only (`localhost`) |
| Turning on **AI control** (desktop app, off by default) | Nothing by itself. Programs on your computer that have the private key (kept in the `.creative-director` folder in your user folder) can use the app. What they do with what they see is up to them | Your own computer only, unless the AI app you connect sends it on |
| Turning on the **drawing pad** (desktop app, off by default) | Pictures of the canvas and your pen strokes, encrypted | Your own phone or tablet, over your local network |
| Opening other links (GitHub, our website) | A normal web request | That website |

Creative Director doesn't send your content, device identifiers or usage data anywhere, and it doesn't use third-party SDKs for analytics, crash reporting or advertising.

## Android permissions

- **Internet:** for the update check, links you tap, downloads you agree to (captions, converter), and connecting to your own computer as a drawing pad.
- **Storage (Android 9 and older only):** to save your projects and exports in your Documents and Download folders. Newer Android versions don't need this permission.
- **Camera and microphone:** only when you record a take or a voice-over. Android asks you first, and you can take the permission away in Android's settings.
- **Local network (Android 17 and newer):** only when you connect to your computer as a drawing pad.
- **Folder access:** only for the one folder you pick yourself in Storage. You can remove it in Android's settings for the app, or by choosing "Use app storage".

## Children

Creative Director isn't directed at children under 13, and it doesn't collect personal information from anyone, including children.

## Your rights

Because we don't collect or store your personal information, there's nothing for us to access, correct, export or delete on our side. Laws like the GDPR, UK GDPR and the CCPA/CPRA give you rights over personal data that services hold about you; for GitHub's or Patreon's handling of data, contact them directly. We don't sell or share personal information.

## Security

Your content is only as safe as your device and browser. Protect your device with a screen lock, and keep backups.

## Changes and contact

If this notice changes, the version and date above change, and the app asks you to review it. Questions: **thepotentialdropout@gmail.com**.
