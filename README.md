# Syosetu2EPUB Desktop

A cross-platform **macOS & Windows** desktop library manager for Japanese Syosetu (`ncode.syosetu.com` & `novel18.syosetu.com`) web novels — with reading progress tracking, custom book covers, EPUB3 & Kobo KEPUB generation, built-in chapter reading, and direct Kobo USB sync + safe eject.

## Key Features

- **Desktop App for macOS & Windows**: Native Electron + React + TypeScript desktop app (no Python installation required for end users) with light (Washi Paper) and dark (Sumi Ink) themes and native keyboard shortcuts.
- **Full Book Library & Reading Progress**:
  - Track every downloaded novel's metadata, synopsis, story arcs, cached chapters, reading status (`Reading`, `Plan to Read`, `Completed`, `On Hold`, `Dropped`), current chapter stepper, percentage progress, star rating, custom shelves, and personal notes.
  - Check a single novel or all novels at once for new chapters on Syosetu, then continue downloading all new chapters, the next *N* chapters, or a custom range.
  - Built-in lightweight Japanese chapter reader (vertical 縦書き / horizontal 横書き toggle, font sizing, and one-click "Mark Read Here").
- **Custom Book Covers (Kobo-Ready)**:
  - Upload a local image (click or drag-and-drop), fetch a cover from a URL, or generate a high-resolution Japanese literary JPEG cover from 6 curated palettes.
  - Embeds covers following both EPUB3 (`properties="cover-image"`) and EPUB2/Kobo (`<meta name="cover">`, `cover.xhtml`) conventions so covers display properly on Kobo home and sleep screens.
- **Kobo E-Reader USB Sync & Safe Eject**:
  - Automatic Kobo USB detection on macOS (`/Volumes/*`) and Windows (`D:\`–`Z:\`), reading device model, firmware, and storage space.
  - **Native KEPUB (`.kepub.epub`) Generation**: Wraps sentences in Kobo's `koboSpan` markup (preserving `<ruby>` furigana intact) for faster page turns, per-chapter reading stats, and crisp Japanese vertical rendering.
  - **One-Click Send & Smart Update**: Sends books to a customizable Kobo folder template (e.g. `Syosetu/{author}`), replaces older synced versions cleanly without duplicates, and shows an "Update Kobo" badge when new chapters are downloaded.
  - **Read-Only Kobo Progress Sync**: Safely reads `.kobo/KoboReader.sqlite` to pull your Kobo reading percentage and finished status back into your desktop library.
  - **Safely Eject Kobo**: Ejects the Kobo USB volume natively (`diskutil eject` on macOS, Shell Eject on Windows) just like Calibre so Kobo immediately triggers book import.
- **Japanese Typography & EPUB3 Quality**:
  - Vertical (縦書き, RTL) and Horizontal (横書き, LTR) modes.
  - Smart blank-line collapsing, Compact mode (`-c`), or Original spacing.
  - Automatic Tate-chu-yoko (縦中横) for 2-digit numbers & `!?`/`!!` in vertical mode.
  - Optional Author Preface (前書き) and Afterword (後書き) blocks.
  - Hierarchical Arc/Chapter Table of Contents (`nav.xhtml` & `toc.ncx`), local illustration caching, short story (短編) support, and spec-compliant uncompressed `mimetype`.
- **Legacy CLI Migration**: Import your existing `novels.json` and `books/cache/` from the original Python script via **Settings → Import Legacy CLI Library**.

---

## Development & Running Locally

### Prerequisites
- Node.js 20+ (22 LTS recommended)

### Install & Run
```bash
npm install
npm run dev
```

### Run Typecheck & Tests
```bash
npm run typecheck
npm test
```

### Build Native Installers (macOS & Windows)
```bash
# macOS (.dmg & .zip for Apple Silicon arm64 + Intel x64)
npm run dist:mac

# Windows (NSIS installer .exe & portable .exe)
npm run dist:win
```
Installers are written to `release/`. Automated builds for macOS and Windows are also configured in `.github/workflows/build.yml`.

---

## Legacy Python CLI

The original Python CLI lives in [`cli/`](cli/) (script, EPUB templates, `setup.py`, `Pipfile`):

```bash
cd cli
pipenv install   # or: pip install requests pytz beautifulsoup4
python syosetu2epub.py https://ncode.syosetu.com/n1234ab/
python syosetu2epub.py --list
python syosetu2epub.py https://ncode.syosetu.com/n1234ab/ --more 10 -c
```