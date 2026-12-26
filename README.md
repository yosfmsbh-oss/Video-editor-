# Frameforge — Video Studio

A local-first, non-destructive video editor built with React, TypeScript, Zustand, Canvas 2D, Web Audio, MediaRecorder, IndexedDB and an optional native FFmpeg companion. No account or media upload is required.

محرر فيديو فعلي محلي يدعم العربية والإنجليزية. يدعم المونتاج والمعاينة والتصدير الفعلي، إضافة إلى أدوات الذكاء الاصطناعي التي تعمل محليًا بعد تثبيت النماذج.

## تشغيل التطبيق / Run

Requires Node.js 20+ (22+ recommended). Install FFmpeg separately for native formats and proxy editing.

```bash
npm ci
npm run build
npm start
```

Open **http://127.0.0.1:4173**. The server binds to loopback only. If FFmpeg is installed, MOV, WAV, MP4 fallback, WebM remux and low-resolution proxy generation become available. Source files are stored in the browser's IndexedDB. Native conversions send data only to the loopback companion and temporary files are deleted. For browser-only development: `npm run dev`. Run `npm run preview` to preview a static build. Static hosting does not support the native conversion endpoints.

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

- **Whisper tiny multilingual (faster-whisper / CTranslate2):** recognize Arabic, English, or auto language; segment timestamps become editable timeline captions. Review transcription accuracy; the tiny model can misrecognize names and dialects.
- **Piper:** local English and Jordanian Arabic neural voices; outputs a new WAV clip at the playhead.
- **MediaPipe selfie segmentation:** removes person background from images or video (PNG or VP9 alpha WebM). It tracks the mask centroid (not persistent identity tracking of multiple people) to generate keyframes, including a 9:16 auto-reframe.
- **OpenCV CSRT:** select an object region in the actual starting source frame; visual tracker generates editable keyframes. This is classical object tracking, not a detector trained to recognize arbitrary objects.
- **FSRCNN x2 (OpenCV DNN):** actual neural super-resolution for images and video (max input 1920 pixels on longest edge). Visual analysis is bounded to 3-minute source intervals per job for CPU performance; speech analysis up to 15 minutes.
- **Adaptive spectral denoising:** FFmpeg afftdn; on video, creates an aligned independent audio track and mutes source audio. Scene cuts and motion-ranked highlight suggestions are heuristic, not semantic judgments about importance.

Model sources: [Systran faster-whisper-tiny](https://huggingface.co/Systran/faster-whisper-tiny), [Piper voices](https://huggingface.co/rhasspy/piper-voices), [MediaPipe](https://github.com/google-ai-edge/mediapipe), [FSRCNN Apache-2.0 implementation/weights](https://github.com/Saafke/FSRCNN_Tensorflow). Model cards/license files are downloaded into the ignored model directory, not committed to this repository. The Piper voice cards link to separate dataset licenses; verify those terms for your planned use (especially commercial use) and substitute appropriately licensed voices if necessary. No model weights or test photos are redistributed here.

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
```

The smoke test generates a synthetic video with a test tone, imports it, checks decoded pixels, plays and splits, drags and trims with pointer events, moves clips across tracks and inside the monitor, checks layer stacking and brightness, tests undo/redo and Arabic SRT exchange, exports a real WebM and checks its streams, reloads the project and switches to RTL. The native integration test also creates and enables a proxy and verifies H.264/AAC MOV output. The AI browser test exercises transcription, background removal, super-resolution, person tracking, 9:16 reframe, CSRT object tracking, denoising, cut suggestions and neural voiceover. It can use the [public-domain NASA astronaut Eileen Collins photo used by scikit-image](https://scikit-image.org/docs/stable/api/skimage.data.html#skimage.data.astronaut) or any provided photo containing one person. The fixture is generated locally and no copyrighted music is used.

## Scope and limitations

- Real non-destructive multi-track edit model; one clip at a time per track, with composition and mixing across tracks. Merge is limited to continuous matching adjacent source clips.
- Basic visual transforms, crop, circle/rectangle masks, linear speed ramps, freeze frame, keyframes, chroma key, blend modes, color adjustments, 3D .cube LUTs (trilinear interpolation), noise/blur/shake, clip-level entrance/exit animations. Transitions are entrance/exit effects rather than a dedicated cross-dissolve editing model.
- Browser-supported media codecs only. Web Audio decoding of some video containers may not provide waveforms. The browser recorder runs in real time; frame accuracy, max resolution/fps and actual bitrates depend on hardware, browser load and codec support. Keep the tab visible during export. Native FFmpeg conversion is a post-render step, not an offline frame-exact NLE renderer.
- Browser storage is device/origin-specific, subject to quota and clearing; archive projects regularly. Project export embeds original media, not proxy files.
- AI functions require the optional local Python/model setup. See above for limits. Transcript, tracking and segmentation quality depend on input; edit generated results before publishing.
- Desktop packaging, GPU/WebCodecs frame pipeline, nonlinear speed curves, arbitrary masks and full sample-accurate audio post-processing remain future work.

