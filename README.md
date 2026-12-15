# FilesFi - Share files with ease

![Screenshot](media/screenshot.jpeg "Demo")

FilesFi lets you share files, folders, and quick messages directly from one device to another over WebRTC. Every connected device receives a temporary 6-digit ID (plus QR code and invite link) through a lightweight signaling server, then transfers data directly browser-to-browser with no server file storage.

This is an OSS (Open Source Software) project with separate repositories for the [backend (`filesfi-api`)](https://github.com/41y08h/filesfi-api) and [frontend (`filesfi-client`)](https://github.com/41y08h/filesfi-client).

## Technologies Used
- Next.js 16 & React 19 (TypeScript)
- Tailwind CSS
- WebRTC (`simple-peer`) & Socket.IO signaling
- Web Workers, File System Access API & `JSZip`

## Features
- **Direct P2P Transfers**: Backpressure-aware chunk streaming with pause/resume, live speed & ETA, and incremental SHA-256 integrity verification
- **Large File Streaming & Auto-Save**: Stream incoming files straight to a chosen local folder on supported browsers (with Web Worker fallback) or toggle auto-save
- **Flexible Pairing & Reconnect**: 6-digit ID, QR code & camera/image scanner, `?peer=` invite links, device nicknames, incoming Accept/Decline prompt, and quick reconnect
- **Folders, Clipboard & Previews**: Drag-and-drop folders, `Ctrl+V` screenshot/file paste, batch `.zip` downloads, and in-browser previews for images, video, audio, PDF, and text
- **Alerts & Installable PWA**: Subtle chime, browser/tab notifications, and Web Share Target support

## Local Development

1. Copy `.env.example` to `.env.local` and set your `filesfi-api` signaling server URL:
   ```bash
   NEXT_PUBLIC_API_HOST=http://localhost:5000
   ```
2. Install dependencies and run the development server:
   ```bash
   yarn install
   yarn dev
   ```
3. Run checks:
   ```bash
   yarn typecheck
   yarn lint
   yarn build
   ```

[Open FilesFi](https://filesfi.netlify.app/)
