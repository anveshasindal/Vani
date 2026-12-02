# Vani — Voice-First Civic Access PWA

**Live Demo:** [https://vani-bay.vercel.app](https://vani-bay.vercel.app)

Vani is a voice-first Progressive Web App designed to help citizens across India discover government welfare schemes through a simple, hands-free conversational interface—eliminating complex web forms, logins, and literacy barriers.

Users tap a single microphone button, speak naturally in their regional language, and receive spoken guidance on required documents and application steps.

---

## Key Features

- **4-State Voice Interface:** Deterministic finite state machine (`STATE_IDLE`, `STATE_LISTENING`, `STATE_PROCESSING`, `STATE_SPEAKING`) with distinct full-screen visual feedback and barge-in support.
- **Real-Time Binary Audio Streaming:** Captures `audio/webm;codecs=opus` chunks every 250ms via `MediaRecorder` and streams raw binary `ArrayBuffer` frames over WebSocket (`Socket.io`) for low-bandwidth reliability.
- **Client-Side Voice Activity Detection (VAD):** Monitors microphone RMS amplitude via the Web Audio API and automatically ends recording after 3 seconds of continuous silence.
- **Multilingual Speech-to-Text:** Server-side conversion to 16kHz mono PCM WAV (`ffmpeg-static`) followed by Groq `whisper-large-v3` speech translation across 10 supported Indian languages (`hi`, `bn`, `ta`, `te`, `mr`, `gu`, `kn`, `or`, `pa`, `as`).
- **AI Intent Extraction & Clarification:** Structured JSON intent classification using Groq `openai/gpt-oss-120b` with confidence thresholding and graceful clarification prompts for ambiguous queries.
- **MongoDB Scheme Lookup & Audit Logging:** Queries seeded welfare scheme records (`Scheme`) in MongoDB Atlas for deterministic document checklists and logs conversation turns (`Conversation`) with per-socket concurrency locking.
- **Localized Spoken Replies:** Translates responses into the user's selected language via Groq and speaks them in the browser using the Web Speech API (`SpeechSynthesis`).
- **Offline-Ready PWA Resilience:** Workbox `CacheFirst` app-shell caching, `NetworkOnly` WebSocket routing, icon-only offline indicator, and automatic infinite exponential-backoff WebSocket reconnection.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 18, Vite 6, `vite-plugin-pwa` (Workbox), Web Audio API, Web Speech API |
| **Backend** | Node.js, Express, Socket.io (WebSocket-only transport), `ffmpeg-static` |
| **AI Pipeline** | Groq API (`whisper-large-v3` for ASR/translation, `openai/gpt-oss-120b` for NLU & reply translation) |
| **Database** | MongoDB Atlas with Mongoose ODM |
| **Deployment** | Frontend on Vercel, Backend on Render |

---

## Architecture Overview

```
┌────────────────────────────────────────────────────────────────────┐
│                    CLIENT (React + Vite PWA)                       │
│                                                                    │
│  Tap Mic ─▶ MediaRecorder (250ms Opus chunks) + Web Audio VAD (3s) │
│     │                                                              │
│     ├─▶ WS "audio_chunk" (binary ArrayBuffer) / "audio_end" ──────▶│
│     │                                                              │
│     ◀── WS "state_update" / "tts_text" / "tts_end" ────────────────┤
│     │                                                              │
│     ▼                                                              │
│  Web Speech API (SpeechSynthesis) playback + Barge-in support      │
└────────────────────────────────────────────────────────────────────┘
                                  │ ▲
                        WebSocket │ │ (binary + JSON events)
                                  ▼ │
┌────────────────────────────────────────────────────────────────────┐
│               SERVER (Node.js + Express + Socket.io)               │
│                                                                    │
│  1. Per-socket concurrency lock & binary chunk assembly            │
│  2. ffmpeg-static -> 16kHz mono WAV                                │
│  3. Groq whisper-large-v3 -> English translation                   │
│  4. Groq openai/gpt-oss-120b -> Strict JSON scheme intent          │
│  5. MongoDB Atlas -> Scheme lookup & Conversation audit log        │
│  6. Groq openai/gpt-oss-120b -> Localized citizen reply            │
└────────────────────────────────────────────────────────────────────┘
```

### Repository Structure

```text
Vani/
├── frontend/                  # React + Vite PWA client
│   ├── public/                # PWA manifest & icons
│   └── src/
│       ├── components/        # MicButton & 4-state overlay views
│       ├── config/            # API/Socket URL & VAD constants
│       ├── hooks/             # useSocket, useAudioRecorder, useAudioPlayer
│       ├── state/             # Pure 4-state FSM reducer
│       └── utils/             # Audio encoding & VAD monitor
├── backend/                   # Express + Socket.io server
│   ├── scripts/               # Idempotent MongoDB scheme seed script
│   └── src/
│       ├── config/            # Env validation, CORS, MongoDB connection
│       ├── constants/         # Languages, session states, Groq system prompt
│       ├── models/            # Mongoose schemas (Scheme, Conversation)
│       ├── repositories/      # Data access layer
│       ├── services/          # Groq service & deterministic response composer
│       ├── sockets/           # Audio session handlers & state emitter
│       └── utils/             # WAV converter, buffer assembler, logger
└── .env.example               # Environment variable template
```

---

## Local Setup

### Prerequisites

- Node.js `>= 20`
- A MongoDB Atlas connection string
- A Groq API key

### 1. Clone & Install Dependencies

```bash
git clone https://github.com/anveshasindal/Vani.git
cd Vani
npm --prefix backend install
npm --prefix frontend install
```

### 2. Configure Environment Variables

Create `backend/.env` using `.env.example` as a reference (never commit real credentials):

```env
PORT=5000
CORS_ORIGIN=http://localhost:5173,http://localhost:4173
MONGODB_URI=mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/vani
GROQ_API_KEY=<your-groq-api-key>
GROQ_MODEL=openai/gpt-oss-120b
CONFIDENCE_THRESHOLD=0.55
UPSTREAM_TIMEOUT_MS=8000
```

Optionally create `frontend/.env` to override the backend URL:

```env
VITE_API_URL=http://localhost:5000
```

### 3. Seed Welfare Schemes in MongoDB

```bash
npm --prefix backend run seed
```

### 4. Run Backend & Frontend Locally

Start the backend server:

```bash
npm --prefix backend start
```

In a second terminal, start the frontend dev server (or build & preview the PWA):

```bash
npm --prefix frontend run dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser and allow microphone access when prompted.

---

## Running Tests

```bash
npm --prefix backend test
npm --prefix frontend test
```

Build the production PWA bundle:

```bash
npm --prefix frontend run build
```
