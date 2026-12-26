# Frameforge — Video Studio

A local-first, non-destructive video editor built with React, TypeScript, Zustand, WebGL 2 / Canvas 2D, WebCodecs, Web Audio, MediaRecorder, IndexedDB and an optional native FFmpeg companion. No account or media upload is required.

محرر فيديو فعلي محلي يدعم العربية والإنجليزية. يدعم المونتاج والمعاينة والتصدير الفعلي، إضافة إلى أدوات الذكاء الاصطناعي التي تعمل محليًا بعد تثبيت النماذج.

## تشغيل التطبيق / Run

Requires Node.js 22+ (tested with Node.js 24). Install FFmpeg separately for native formats and proxy editing.

```bash
npm ci
npm run build
npm start
```

Open **http://127.0.0.1:4173**. The server binds to loopback only. If FFmpeg is installed, MOV, WAV, MP4 fallback, WebM remux and low-resolution proxy generation become available. Source files are stored in the browser's IndexedDB. Native conversions send data only to the loopback companion and temporary files are deleted. For browser-only development: `npm run dev`. Run `npm run preview` to preview a static build. Static hosting does not support the native conversion endpoints.

## Android APK / تطبيق أندرويد

The standalone Android edition uses the same non-destructive editor and stores its media/projects locally. Android 10 (API 29) or later and an up-to-date Android System WebView are required. No web server or internet connection is necessary. A touch layout keeps the preview and timeline above the media/properties tabs. Use the system picker to import local videos, images, audio, SRT and project files; microphone recording requests Android permission. Exported media and project files are saved in **Downloads/Frameforge** using MediaStore without broad storage permission.

The Android edition does **not** bundle FFmpeg or Python AI models. AI features requiring those models, MOV/WAV native conversion and FFmpeg proxy generation are unavailable. Local web editing, effects, timeline, audio analysis, SRT and project exchange are included. MP4/WebM/audio export and 4K resolution depend on the phone and WebView codecs; lower resolutions and compatibility export are recommended for slower devices. The app is sideloaded, not published on Google Play.

Build from source on Linux/macOS (Bash, Node.js 22+, JDK 17+, Android SDK platform 35/build-tools 35.0.0, zip and keytool):

```bash
npm ci
export ANDROID_SDK_ROOT=/path/to/android/sdk
npm run android
```

The resulting `android/build/Frameforge-Studio-Android.apk` is signed by a locally generated **development** key (ignored by Git). Keep a signing key securely to install updates without uninstalling. To use your own signing key, set `FRAMEFORGE_ANDROID_KEYSTORE`, `FRAMEFORGE_ANDROID_STOREPASS`, `FRAMEFORGE_ANDROID_KEYPASS` and optionally `FRAMEFORGE_ANDROID_ALIAS`. For production distribution use a proper release key and test on target devices. The downloadable development APK was built and signature-verified; the mobile browser test simulates the native download bridge and validates a 720p VP9/Opus export. It is not a physical-device or emulator test.

```bash
python tests/android_smoke.py
```

## Local AI / الذكاء الاصطناعي المحلي

Install Python **3.11 or 3.12** and FFmpeg/ffprobe. Create an isolated virtual environment and activate it (Windows: `.venv\Scripts\activate`, macOS/Linux: `source .venv/bin/activate`).

```bash
python -m venv .venv
# Activate the environment for your operating system, then:
pip install -r requirements-ai.txt
python ai/setup_models.py
npm run build
npm start
```

Open the **AI** tab. Tools inspect the installed packages and model files; unavailable models are explicitly disabled. Models are downloaded only by the explicit setup command (about 210 MB of weights, plus Python dependencies). All media inference and rendering run on your computer. The local worker supports progress and cancellation; originals are preserved. Set `FRAMEFORGE_PYTHON`, `FRAMEFORGE_MODELS`, `FFMPEG_PATH`, or `FFPROBE_PATH` to override the defaults.

- **Whisper multilingual (faster-whisper / CTranslate2):** recognize Arabic, English, or auto language; segment timestamps become editable timeline captions. The default Tiny model is fast but can misrecognize names and dialects. For stronger recognition and speech-to-English translation, explicitly install the optional Small model (about 484 MB): `python ai/setup_models.py --only whisper-small`. Restart the service. Translation remains approximate; review the words before publication.
- **Piper:** local English and Jordanian Arabic neural voices; outputs a new WAV clip at the playhead.
- **MediaPipe selfie segmentation:** removes person background from images or video (PNG or VP9 alpha WebM). It tracks the mask centroid (not persistent identity tracking of multiple people) to generate keyframes, including a 9:16 auto-reframe.
- **OpenCV CSRT:** select an object region in the actual starting source frame; visual tracker generates editable keyframes. This is classical object tracking, not a detector trained to recognize arbitrary objects.
- **FSRCNN x2 (OpenCV DNN):** actual neural super-resolution for images and video (max input 1920 pixels on longest edge). Visual analysis is bounded to 3-minute source intervals per job for CPU performance; speech analysis up to 15 minutes.
- **Adaptive spectral denoising:** FFmpeg afftdn; on video, creates an aligned independent audio track and mutes source audio. Scene cuts and motion-ranked highlight suggestions are heuristic, not semantic judgments about importance.

Model sources: [Systran Tiny](https://huggingface.co/Systran/faster-whisper-tiny), [Systran Small](https://huggingface.co/Systran/faster-whisper-small), [Piper voices](https://huggingface.co/rhasspy/piper-voices), [MediaPipe](https://github.com/google-ai-edge/mediapipe), [FSRCNN Apache-2.0 implementation/weights](https://github.com/Saafke/FSRCNN_Tensorflow). Model cards/license files are downloaded into the ignored model directory, not committed to this repository. The Piper voice cards link to separate dataset licenses; verify those terms for your planned use (especially commercial use) and substitute appropriately licensed voices if necessary. No model weights or test photos are redistributed here.

## Desktop / تطبيق سطح المكتب

```bash
npm ci
npm run desktop
# Build the unpacked application for the current operating system:
npm run package:desktop
# Build installer/distribution for the current OS (AppImage, NSIS or DMG):
npm run dist:desktop
```

Electron launches a loopback-only native service on a stable port (4174) with Node integration disabled and an isolated renderer. The browser and desktop use separate local storage; use project archive export/import to transfer work. If npm skips Electron's binary installation hook, run `node node_modules/electron/install.js` explicitly. The Linux x64 unpacked package was built successfully and the Electron renderer was launched in a headless integration check. Windows/macOS installers and normal-window UI on those systems have not been tested or signed.

For packaged desktop AI, install the Python environment and models outside the app directory. Set `FRAMEFORGE_PYTHON` to that environment's Python and `FRAMEFORGE_MODELS` to its downloaded models folder before opening the application. FFmpeg and ffprobe must be on PATH (or configured with the documented environment variables). Model weights and Python runtimes are not bundled. The source repository includes packaging configuration, not prebuilt binaries.

## Workflow

1. Import supported local video, audio or image files. Use the plus button or drop assets on the timeline.
2. Select a clip and adjust its inspector. Drag clips across tracks, drag either edge to trim, or press S to split at the playhead.
3. Add titles and SRT captions through the Text panel. Audio tools record voiceover (requires microphone permission), detect quiet sections and add energy-onset snapping markers. The high-pass filter reduces low-frequency rumble, not arbitrary background noise.
4. Save/restore projects automatically or export a self-contained .frameforge.json file (may be large).
5. Export to a supported format. The frame-accurate engine uses WebCodecs for frame decoding/encoding, an offline audio mix, and a real muxed output. The real-time compatibility path remains available. Rendering uses the original source files, even when proxies are enabled. If FFmpeg is installed, an optional native conversion step supports MOV/WAV and MP4 fallback.
6. Use **Overlap next clip** in the Effects or Audio inspector for a genuine overlap transition; this ripples following clips on the same lane only, so review sync with separate lanes.

## Architecture

- `src/model.ts`: clip and project model; timeline constraints, source-time mapping, split/trim/merge, keyframes, SRT.
- `src/store.ts`: Zustand state/history.
- `src/storage.ts`: media blobs, projects and project exchange in IndexedDB.
- `src/media.ts`: local media inspection, thumbnails, audio analysis.
- `src/renderer.ts`, `src/gpu.ts`: timeline-driven video/text/image compositing, WebGL2 effects with Canvas fallback, media playback and compatibility capture.
- `src/offline.ts`: frame-timed WebCodecs export, decoded frame sinks, OfflineAudioContext mixing, Mediabunny muxing, cancellation.
- `src/analysis.worker.ts`: waveform/silence/onset DSP runs in a separate Web Worker.
- `desktop/main.cjs`: isolated Electron desktop shell and stable local service.
- `src/Timeline.tsx`, `src/Inspector.tsx`, `src/App.tsx`: editor UI, keyboard shortcuts, English/Arabic.
- `server.mjs`: optional local FFmpeg and cancellable local AI process; no external media service.
- `ai/processor.py`, `ai/setup_models.py`, `src/AIStudio.tsx`, `src/ai.ts`: local models, AI controls and non-destructive timeline integration.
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
# After local AI setup, provide a licensed local photo of one person:
AI_TEST_PHOTO=/path/to/person.png python tests/ai_smoke.py
# WebCodecs 4K/60 FPS and cancellation (optionally REQUIRE_WEBGL=1):
python tests/export_smoke.py
# Transparent-media compositing test after the AI background worker creates a cutout:
AI_TEST_CUTOUT=/path/to/cutout.webm python tests/alpha_smoke.py
```

The smoke test generates a synthetic video with a test tone, imports it, checks decoded pixels, plays and splits, drags and trims with pointer events, moves clips across tracks and inside the monitor, checks layer stacking and brightness, tests undo/redo and Arabic SRT exchange, exports a real WebM and checks its streams, reloads the project, tests project archive round trip and switches to RTL. It also checks a two-clip overlap transition. The native integration test also creates and enables a proxy and verifies H.264/AAC MOV output. The AI browser test exercises transcription, background removal, super-resolution, person tracking, 9:16 reframe, CSRT object tracking, denoising, cut suggestions and neural voiceover. It can use the [public-domain NASA astronaut Eileen Collins photo used by scikit-image](https://scikit-image.org/docs/stable/api/skimage.data.html#skimage.data.astronaut) or any provided photo containing one person. The fixture is generated locally and no copyrighted music is used. A 0.2-second 3840×2160 WebM at 60 FPS was verified with ffprobe (12 video frames, VP9/Opus); WebGL2 brightness and cancellation were checked in Chromium. A decoded AI-alpha layer was composited over a green background and the exported pixel verified. The Linux desktop package was produced with electron-builder.

## Scope and limitations

- Real non-destructive multi-track edit model; one clip at a time per track, with composition and mixing across tracks. Merge is limited to continuous matching adjacent source clips.
- Basic visual transforms, crop, circle/rectangle masks, linear speed ramps, freeze frame, keyframes, chroma key, blend modes, color adjustments, 3D .cube LUTs (trilinear interpolation), noise/blur/shake, clip-level entrance/exit animations. Real adjacent overlap transitions create a dedicated incoming lane with video dissolve/slide/zoom and audio fades; ripple edits affect the original lane only. Masks currently support circle and rectangle; speed ramps are linear.
- Codec availability and performance depend on the browser and hardware. Offline WebCodecs export supports projects up to 10 minutes per job and may require significant RAM; real-time compatibility mode is available. Offline audio uses timing/rate ramps and may change pitch; compressed audio can include short codec padding. 4K/60 was validated on a short synthetic fixture, not a long production project. Native FFmpeg conversion is a post-render step. WebGL2 falls back to Canvas 2D if unavailable. Proxy and native media processing uses a 1 GB per-request limit.
- Browser storage is device/origin-specific, subject to quota and clearing; archive projects regularly. Project export embeds original and processed media, not proxy files; embedded media is limited to 350 MB and archive import to 512 MB to avoid browser memory exhaustion. Larger projects remain in local storage.
- AI functions require the optional local Python/model setup. See above for limits. Transcript, tracking and segmentation quality depend on input; edit generated results before publishing.
- Remaining production refinements include arbitrary/free-form masks, spline speed curves, pitch-preserving offline audio time stretching, multi-person identity tracking, semantic highlight ranking, cloud collaboration, longer 4K stress tests, accessibility/usability testing, and signed Windows/macOS distribution. This is a working local-first editor, not a claim of feature parity with a commercial professional NLE.

