# Frameforge — Video Studio

A local-first, non-destructive video editor built with React, TypeScript, Zustand, Canvas 2D, Web Audio, MediaRecorder, IndexedDB and an optional native FFmpeg companion. No account or media upload is required.

محرر فيديو فعلي محلي يدعم العربية والإنجليزية. هذه النسخة هي أساس المونتاج والمعاينة والتصدير، وليست ادعاءً بأن جميع ميزات أدوات المونتاج الاحترافية والذكاء الاصطناعي اكتملت.

## تشغيل التطبيق / Run

Requires Node.js 20+ (22+ recommended). Install FFmpeg separately for native formats and proxy editing.

```bash
npm ci
npm run build
npm start
```

Open **http://127.0.0.1:4173**. The server binds to loopback only. If FFmpeg is installed, MOV, WAV, MP4 fallback, WebM remux and low-resolution proxy generation become available. Source files are stored in the browser's IndexedDB. Native conversions send data only to the loopback companion and temporary files are deleted. For browser-only development: `npm run dev`. Run `npm run preview` to preview a static build. Static hosting does not support the native conversion endpoints.

## Workflow

1. Import supported local video, audio or image files. Use the plus button or drop assets on the timeline.
2. Select a clip and adjust its inspector. Drag clips across tracks, drag either edge to trim, or press S to split at the playhead.
3. Add titles and SRT captions through the Text panel. Audio tools record voiceover (requires microphone permission), detect quiet sections and add energy-onset snapping markers. The high-pass filter reduces low-frequency rumble, not arbitrary background noise.
4. Save/restore projects automatically or export a self-contained .frameforge.json file (may be large).
5. Export to a supported format. Rendering uses the original source files, even when proxies are enabled.

## Architecture

- `src/model.ts`: clip and project model; timeline constraints, source-time mapping, split/trim/merge, keyframes, SRT.
- `src/store.ts`: Zustand state/history.
- `src/storage.ts`: media blobs, projects and project exchange in IndexedDB.
- `src/media.ts`: local media inspection, thumbnails, audio analysis.
- `src/renderer.ts`: timeline-driven video/text/image compositing, media playback, audio routing and shared real-time export.
- `src/Timeline.tsx`, `src/Inspector.tsx`, `src/App.tsx`: editor UI, keyboard shortcuts, English/Arabic.
- `server.mjs`: optional local FFmpeg process, format conversion and proxy generation; no external network service.
- `tests/`: timeline tests and production browser smoke test.

## Verification

```bash
npm test
npm run build
# Browser integration: install Python Playwright, Chromium and FFmpeg.
# Optionally set CHROMIUM_PATH to an installed Chromium executable.
python tests/smoke.py
# Also exercise native FFmpeg proxy creation and MOV export:
FRAMEFORGE_NATIVE=1 python tests/smoke.py
```

The smoke test generates a synthetic video with a test tone, imports it, checks decoded pixels, plays and splits, drags and trims with pointer events, moves clips across tracks and inside the monitor, checks layer stacking and brightness, tests undo/redo and Arabic SRT exchange, exports a real WebM and checks its streams, reloads the project and switches to RTL. The native integration test also creates and enables a proxy and verifies H.264/AAC MOV output. The fixture is generated locally and no copyrighted music is used.

## Scope and limitations

- Real non-destructive multi-track edit model; one clip at a time per track, with composition and mixing across tracks. Merge is limited to continuous matching adjacent source clips.
- Basic visual transforms, crop, circle/rectangle masks, linear speed ramps, freeze frame, keyframes, chroma key, blend modes, color adjustments, 3D .cube LUTs (trilinear interpolation), noise/blur/shake, clip-level entrance/exit animations. Transitions are entrance/exit effects rather than a dedicated cross-dissolve editing model.
- Browser-supported media codecs only. Web Audio decoding of some video containers may not provide waveforms. The browser recorder runs in real time; frame accuracy, max resolution/fps and actual bitrates depend on hardware, browser load and codec support. Keep the tab visible during export. Native FFmpeg conversion is a post-render step, not an offline frame-exact NLE renderer.
- Browser storage is device/origin-specific, subject to quota and clearing; archive projects regularly. Project export embeds original media, not proxy files.
- Advanced AI segmentation, tracking, speech transcription, neural TTS, enhancement, auto reframe and smart highlights are **not implemented**. They require real models, model licenses and performance/quality testing; no pretend AI buttons are present.
- Desktop packaging, GPU/WebCodecs frame pipeline, nonlinear speed curves, arbitrary masks and full sample-accurate audio post-processing remain future work.

