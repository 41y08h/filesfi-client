# FilesFi - Share files with ease

![Screenshot](media/screenshot.jpeg "Demo")

FilesFi lets you share files, folders, and quick notes directly from one device to another over WebRTC. Every connected device receives a temporary 6-digit ID (and QR code / invite link) through a lightweight signaling server, then transfers data directly browser-to-browser with no server file storage.

This is an OSS (Open Source Software) project with separate repositories for the [backend (`filesfi-api`)](https://github.com/41y08h/filesfi-api) and [frontend (`filesfi-client`)](https://github.com/41y08h/filesfi-client).

## Technologies Used
- Next.js 14 & React 18 (TypeScript)
- Tailwind CSS (Light & Dark themes)
- WebRTC (`simple-peer`) & Socket.IO signaling
- Web Workers & `JSZip`

## Features
- **Direct P2P Transfers**: Encrypted WebRTC DataChannels with backpressure-aware chunk streaming for large files
- **Flexible Pairing**: 6-digit device ID, QR code & camera/image scanner, and `?peer=` invite links with incoming accept/decline prompt
- **Folders & Multi-File ZIP**: Drag-and-drop or select folders, track live progress, speed & ETA, preview images, and download batches as a `.zip`
- **P2P Notes & Clipboard**: Exchange links, text snippets, and quick notes alongside files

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
