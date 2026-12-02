# Product Requirements Document: Vani
**Version:** 1.0.0
**Classification:** Machine-Ingestible Technical Specification
**Target Consumer:** Autonomous AI Development Agent (Antigravity / Kiro class)
**Scope:** Citizen-facing PWA + Backend Infrastructure. NO admin dashboard, NO auth/onboarding UI beyond what is specified, NO analytics dashboard.

---

## 0. Non-Negotiable Constraints

These constraints override any implicit assumption the executing agent may otherwise make:

1. Do not generate any admin panel, CMS, or scheme-management UI. Scheme data is seeded directly into MongoDB via a seed script (defined in Phase 1).
2. Do not generate traditional HTML forms (`<form>`, `<input type="text">`, `<select>`) as primary interaction elements. The only interactive control on the primary screen is the microphone button (a `<button>` element acting as a large touch target).
3. All inter-service communication contracts defined in Section 4 are binding. The agent must not invent alternate field names or restructure payloads.
4. The agent must implement the exact finite state machine in Section 3 — no additional states, no omitted states, no renamed states.
5. Audio transport between Frontend and Backend is binary-over-WebSocket (raw `ArrayBuffer`/`Blob` chunks), NOT base64-encoded JSON, to minimize latency and payload size on low-bandwidth rural networks.
6. Target runtime environment: low-end Android devices (Android Go tier), 2G/3G/unstable 4G networks. All frontend bundles must be optimized accordingly (see Phase 1 acceptance criteria).

---

## 1. System Architecture

### 1.1 Component Diagram (Text Representation)

```
┌──────────────────────────────────────────────────────────────────────┐
│                         CLIENT (React PWA)                             │
│                                                                          │
│  [Mic Button] --tap--> MediaRecorder.start()                           │
│       |                                                                 │
│       v                                                                 │
│  audio chunk (Blob, 250ms interval, audio/webm;codecs=opus)            │
│       |                                                                 │
│       v                                                                 │
│  Socket.io Client ---- WS: "audio_chunk" (binary) ------------------->  │
│                                                                          │
│  <---- WS: "state_update" (JSON) --------------------------------------│
│  <---- WS: "tts_audio_chunk" (binary) ---------------------------------│
│       |                                                                 │
│       v                                                                 │
│  AudioContext / <audio> playback (auto-play on receipt)                │
└──────────────────────────────────────────────────────────────────────┘
                              |  ^
                    WebSocket |  | WebSocket
                    (binary + JSON events)
                              v  |
┌──────────────────────────────────────────────────────────────────────┐
│                     SERVER (Node.js + Express + Socket.io)             │
│                                                                          │
│  socket.on("audio_chunk") --> AudioBufferAssembler (per-socket buffer) │
│       |                                                                 │
│       v  (on "audio_end" event OR VAD silence timeout)                │
│  BhashiniService.transcribeAndTranslate(audioBuffer, sourceLang)       │
│       |  emits state_update: PROCESSING                                │
│       v                                                                 │
│  { englishText, detectedLang }                                         │
│       |                                                                 │
│       v                                                                 │
│  GroqService.extractIntent(englishText)  ---> Groq Llama-3 API         │
│       |                                                                 │
│       v                                                                 │
│  { schemeId, confidence, extractedEntities }                           │
│       |                                                                 │
│       v                                                                 │
│  SchemeRepository.findById(schemeId)  ---> MongoDB Atlas               │
│       |                                                                 │
│       v                                                                 │
│  ResponseComposer.buildReply(scheme, entities) --> English reply text  │
│       |                                                                 │
│       v                                                                 │
│  BhashiniService.translateAndSynthesize(replyText, targetLang)         │
│       |  emits state_update: SPEAKING                                  │
│       v                                                                 │
│  TTS audio stream --> chunked --> socket.emit("tts_audio_chunk")       │
└──────────────────────────────────────────────────────────────────────┘
                              |
                              v
                   ┌─────────────────────┐
                   │   MongoDB Atlas     │
                   │   - schemes         │
                   │   - conversations   │  (session logs, see 5.2)
                   └─────────────────────┘

              External Dependencies:
              - Bhashini API (STT, Translation, TTS)
              - Groq API (Llama-3-70b / llama-3.3-70b-versatile) for NLU
```

### 1.2 Data Flow Sequence (Numbered, Deterministic)

1. `CLIENT`: User presses and holds (or taps to toggle) mic button → `STATE_IDLE → STATE_LISTENING`.
2. `CLIENT`: `MediaRecorder` starts, emits `ondataavailable` every 250ms → each chunk sent via `socket.emit("audio_chunk", arrayBuffer)`.
3. `CLIENT`: On release/tap-to-stop → `socket.emit("audio_end")`.
4. `SERVER`: Concatenates buffered chunks into a single audio buffer keyed by `socket.id`.
5. `SERVER`: On `audio_end` → transitions session state to `PROCESSING`, emits `state_update` to that socket.
6. `SERVER`: Calls `BhashiniService.asrTranslate()` with the full audio buffer.
7. `SERVER`: Receives `{ transcript, englishTranslation, sourceLanguage }`.
8. `SERVER`: Calls `GroqService.extractIntent(englishTranslation)`.
9. `SERVER`: Receives strict JSON `{ schemeId, confidence, missingInfo, extractedEntities }`.
10. `SERVER`: If `confidence < CONFIDENCE_THRESHOLD (0.55)` OR `schemeId === "UNKNOWN"` → branch to clarification flow (Section 4.5).
11. `SERVER`: Queries `SchemeRepository.findOne({ schemeId })`.
12. `SERVER`: `ResponseComposer` builds a deterministic English reply string using a template bound to the scheme document.
13. `SERVER`: Calls `BhashiniService.ttsTranslate(replyText, sourceLanguage)` → receives synthesized audio (binary, base64 or raw depending on Bhashini response mode — normalized to `Buffer` server-side).
14. `SERVER`: Transitions session state to `SPEAKING`, emits `state_update`, then streams audio back via `tts_audio_chunk` events (chunked into ≤16KB binary frames).
15. `SERVER`: On stream completion → emits `tts_end`.
16. `CLIENT`: On `tts_end` → transitions to `STATE_IDLE`.
17. `SERVER`: Persists a `Conversation` document (Section 5.2) with the full turn for audit/debugging (no PII beyond phone-derived session ID if available).

---

## 2. Directory Structure (Monorepo)

```
vani/
├── package.json                         # root workspace config (npm workspaces)
├── .env.example
├── .gitignore
├── README.md
│
├── frontend/
│   ├── package.json
│   ├── vite.config.js                   # Vite for PWA build (vite-plugin-pwa)
│   ├── index.html
│   ├── public/
│   │   ├── manifest.json                # PWA manifest
│   │   ├── icons/
│   │   │   ├── icon-192.png
│   │   │   └── icon-512.png
│   │   └── sw.js                        # generated by vite-plugin-pwa (workbox)
│   └── src/
│       ├── main.jsx
│       ├── App.jsx
│       ├── config/
│       │   └── constants.js             # SOCKET_URL, CHUNK_INTERVAL_MS, etc.
│       ├── state/
│       │   └── vaniStateMachine.js       # Section 3 FSM (useReducer-based)
│       ├── hooks/
│       │   ├── useSocket.js              # socket.io-client wrapper
│       │   ├── useAudioRecorder.js       # MediaRecorder wrapper
│       │   └── useAudioPlayer.js         # playback of incoming TTS chunks
│       ├── components/
│       │   ├── MicButton/
│       │   │   ├── MicButton.jsx
│       │   │   └── MicButton.module.css
│       │   ├── StateOverlay/
│       │   │   ├── IdleView.jsx
│       │   │   ├── ListeningView.jsx     # bright green glow
│       │   │   ├── ProcessingView.jsx    # yellow pulse
│       │   │   └── SpeakingView.jsx      # blue waveform animation
│       │   └── LanguageSelector/
│       │       ├── LanguageSelector.jsx  # icon-based, flag/script glyphs only
│       │       └── LanguageSelector.module.css
│       ├── styles/
│       │   ├── globals.css
│       │   └── theme.css                 # CSS variables: --color-idle, --color-listening, etc.
│       └── utils/
│           └── audioEncoding.js          # Blob -> ArrayBuffer helpers
│
├── backend/
│   ├── package.json
│   ├── server.js                        # entrypoint: HTTP + Socket.io bootstrap
│   ├── src/
│   │   ├── app.js                       # Express app (health checks only, no REST business logic)
│   │   ├── config/
│   │   │   ├── env.js                   # dotenv loader + validation
│   │   │   └── db.js                    # Mongoose connection
│   │   ├── sockets/
│   │   │   ├── index.js                 # socket.io namespace registration
│   │   │   ├── audioSessionHandler.js    # audio_chunk / audio_end handlers
│   │   │   └── sessionStateEmitter.js    # emits state_update events
│   │   ├── services/
│   │   │   ├── bhashiniService.js       # ASR, translation, TTS wrapper
│   │   │   ├── groqService.js           # intent extraction wrapper
│   │   │   └── responseComposer.js      # template-based reply builder
│   │   ├── repositories/
│   │   │   ├── schemeRepository.js
│   │   │   └── conversationRepository.js
│   │   ├── models/
│   │   │   ├── Scheme.js                # Mongoose schema (Section 5.1)
│   │   │   └── Conversation.js          # Mongoose schema (Section 5.2)
│   │   ├── constants/
│   │   │   ├── sessionStates.js         # IDLE, LISTENING, PROCESSING, SPEAKING
│   │   │   └── groqPrompt.js            # Section 6 system prompt (string const)
│   │   └── utils/
│   │       ├── audioBufferAssembler.js  # per-socket chunk accumulation
│   │       └── logger.js
│   └── scripts/
│       └── seedSchemes.js               # one-time DB seed (replaces "admin panel")
│
└── docs/
    └── VANI_PRD.md                      # this document
```

---

## 3. Frontend State Machine

### 3.1 States (Exhaustive — exactly 4)

```javascript
// frontend/src/state/vaniStateMachine.js

export const VANI_STATES = Object.freeze({
  STATE_IDLE: 'STATE_IDLE',
  STATE_LISTENING: 'STATE_LISTENING',
  STATE_PROCESSING: 'STATE_PROCESSING',
  STATE_SPEAKING: 'STATE_SPEAKING',
});

export const VANI_STATE_COLORS = Object.freeze({
  [VANI_STATES.STATE_IDLE]: '#F5F5F5',       // neutral background
  [VANI_STATES.STATE_LISTENING]: '#00E676',  // bright green
  [VANI_STATES.STATE_PROCESSING]: '#FFD600', // pulsing yellow
  [VANI_STATES.STATE_SPEAKING]: '#2979FF',   // blue (waveform)
});
```

### 3.2 Transition Table

| Current State       | Trigger Event                          | Next State           | Side Effect                                  |
|----------------------|-----------------------------------------|-----------------------|-----------------------------------------------|
| `STATE_IDLE`         | `user_tap_mic`                         | `STATE_LISTENING`     | `MediaRecorder.start()`; `socket` opens if closed |
| `STATE_LISTENING`    | `user_tap_mic_again` / `user_release`  | `STATE_PROCESSING`    | `MediaRecorder.stop()`; emit `audio_end`      |
| `STATE_LISTENING`    | `silence_timeout` (client VAD, 3s)     | `STATE_PROCESSING`    | Auto-stop recorder; emit `audio_end`          |
| `STATE_PROCESSING`   | `server_event: state_update{state:"SPEAKING"}` | `STATE_SPEAKING` | Begin buffering incoming TTS chunks           |
| `STATE_PROCESSING`   | `server_event: error`                  | `STATE_IDLE`           | Show non-blocking icon-based error toast (red icon, 3s auto-dismiss) |
| `STATE_SPEAKING`     | `server_event: tts_end`                | `STATE_IDLE`           | Stop/flush audio player                       |
| `STATE_SPEAKING`     | `user_tap_mic` (barge-in)               | `STATE_LISTENING`     | Stop playback immediately; start new recording |
| `*` (any state)      | `socket_disconnect`                    | `STATE_IDLE`           | Show icon-based offline indicator             |

### 3.3 React Implementation Contract

- Implemented via `useReducer(vaniReducer, VANI_STATES.STATE_IDLE)`.
- The reducer is a **pure function**: `(state, action) => nextState`, switching on `action.type` matching triggers in 3.2. No side effects inside the reducer — side effects (starting `MediaRecorder`, socket emits) are dispatched from `useEffect` hooks that react to state changes.
- No component may render conditionally on any string other than the four `VANI_STATES` values. The agent must not introduce sub-states (e.g., `STATE_LISTENING_STARTING`).

---

## 4. API & WebSocket Contracts

### 4.1 Socket.io Connection

- Namespace: `/` (default).
- Transport: `websocket` only (disable long-polling fallback: `{ transports: ['websocket'] }`) to guarantee binary frame support.
- One session = one socket connection. Session identity = `socket.id` (no persistent auth in this scope; anonymous sessions only).

### 4.2 Client → Server Events

| Event Name     | Payload Type              | Description                                                        |
|-----------------|----------------------------|----------------------------------------------------------------------|
| `session_init`  | JSON `{ languageCode: string }` | Sent once on connect. `languageCode` is a BCP-47-like code from the fixed set in 4.6. |
| `audio_chunk`   | Binary (`ArrayBuffer`)    | Raw audio chunk, `audio/webm;codecs=opus`, ~250ms duration.          |
| `audio_end`     | JSON `{}`                 | Signals end of user utterance; triggers pipeline processing.        |

### 4.3 Server → Client Events

| Event Name        | Payload Type                                                                 | Description |
|--------------------|-------------------------------------------------------------------------------|--------------|
| `state_update`     | JSON `{ state: "LISTENING" \| "PROCESSING" \| "SPEAKING" \| "IDLE", timestamp: number }` | Drives frontend FSM transitions server-side-initiated states. |
| `tts_audio_chunk`  | Binary (`Buffer`, ≤16KB frames)                                               | Sequential audio chunks of the synthesized reply, `audio/mpeg` or `audio/wav` (normalized, see 4.4.3). |
| `tts_end`          | JSON `{ totalChunks: number }`                                               | Signals playback buffer can be finalized/flushed. |
| `error`            | JSON `{ code: string, message: string }`                                    | Codes: `ASR_FAILED`, `INTENT_LOW_CONFIDENCE`, `SCHEME_NOT_FOUND`, `TTS_FAILED`, `UPSTREAM_TIMEOUT`. |

### 4.4 Backend ↔ Bhashini API Contracts

#### 4.4.1 ASR + Translation Request (Node → Bhashini)

```json
{
  "pipelineTasks": [
    { "taskType": "asr", "config": { "language": { "sourceLanguage": "hi" }, "audioFormat": "webm", "samplingRate": 16000 } },
    { "taskType": "translation", "config": { "language": { "sourceLanguage": "hi", "targetLanguage": "en" } } }
  ],
  "inputData": {
    "audio": [ { "audioContent": "<base64-encoded-audio>" } ]
  }
}
```

#### 4.4.2 ASR + Translation Response (Bhashini → Node) — Normalized Internal Shape

```json
{
  "transcript": "मुझे राशन कार्ड बनवाना है",
  "englishTranslation": "I need to make a ration card",
  "sourceLanguage": "hi"
}
```

#### 4.4.3 TTS Request (Node → Bhashini)

```json
{
  "pipelineTasks": [
    { "taskType": "translation", "config": { "language": { "sourceLanguage": "en", "targetLanguage": "hi" } } },
    { "taskType": "tts", "config": { "language": { "sourceLanguage": "hi" }, "gender": "female", "samplingRate": 22050 } }
  ],
  "inputData": {
    "input": [ { "source": "You need an Aadhaar card and a proof of residence to apply." } ]
  }
}
```

#### 4.4.4 TTS Response — Normalized Internal Shape

```json
{
  "translatedText": "आपको आधार कार्ड और निवास प्रमाण की आवश्यकता है।",
  "audioContentBase64": "<base64-encoded-wav-or-mp3>",
  "audioFormat": "wav"
}
```

`bhashiniService.js` MUST decode `audioContentBase64` into a `Buffer` and split it into ≤16KB frames before emission over `tts_audio_chunk`. The frontend never receives base64 JSON audio — only binary frames per Constraint #5.

### 4.5 Backend ↔ Groq API Contract

#### 4.5.1 Request (Node → Groq, via `groq-sdk` or raw HTTPS to `https://api.groq.com/openai/v1/chat/completions`)

```json
{
  "model": "llama-3.3-70b-versatile",
  "temperature": 0,
  "response_format": { "type": "json_object" },
  "messages": [
    { "role": "system", "content": "<GROQ_SYSTEM_PROMPT — see Section 6>" },
    { "role": "user", "content": "I need to make a ration card" }
  ]
}
```

#### 4.5.2 Response — Expected Raw LLM JSON String (parsed by `groqService.js`)

```json
{
  "schemeId": "SCHEME_RATION_CARD_001",
  "confidence": 0.92,
  "extractedEntities": {
    "state": null,
    "urgency": "normal"
  },
  "missingInfo": []
}
```

#### 4.5.3 Low-Confidence / Unknown Branch

If `schemeId === "UNKNOWN"` or `confidence < 0.55`:
- `responseComposer.js` builds a clarification prompt: *"Please tell me more — are you asking about ration card, pension, housing, or health insurance?"* (localized via Bhashini TTS same as normal flow).
- No MongoDB scheme lookup occurs.
- Session state remains conversational (does not persist a `Conversation.resolved = true` record).

### 4.6 Fixed Supported Language Codes (Enum)

```javascript
// backend/src/constants/languages.js
export const SUPPORTED_LANGUAGES = Object.freeze([
  'hi', // Hindi
  'bn', // Bengali
  'ta', // Tamil
  'te', // Telugu
  'mr', // Marathi
  'gu', // Gujarati
  'kn', // Kannada
  'or', // Odia
  'pa', // Punjabi
  'as', // Assamese
]);
```

---

## 5. MongoDB Schema (Mongoose)

### 5.1 `Scheme` Collection

```javascript
// backend/src/models/Scheme.js
import mongoose from 'mongoose';

const eligibilityCriterionSchema = new mongoose.Schema({
  field: { type: String, required: true },        // e.g. "annualIncome", "age", "landHolding"
  operator: {
    type: String,
    required: true,
    enum: ['lt', 'lte', 'gt', 'gte', 'eq', 'in', 'exists'],
  },
  value: { type: mongoose.Schema.Types.Mixed, required: true },
  description: { type: String, required: true },  // human-readable, used in TTS composition
}, { _id: false });

const requiredDocumentSchema = new mongoose.Schema({
  documentId: { type: String, required: true },   // e.g. "AADHAAR", "INCOME_CERTIFICATE"
  displayName: { type: String, required: true },
  isMandatory: { type: Boolean, default: true },
}, { _id: false });

const schemeSchema = new mongoose.Schema({
  schemeId: {
    type: String,
    required: true,
    unique: true,
    index: true,
    match: /^SCHEME_[A-Z0-9_]+$/,
  },
  name: { type: String, required: true },
  nameLocalized: {
    type: Map,
    of: String,          // key = language code from SUPPORTED_LANGUAGES, value = localized name
    default: {},
  },
  category: {
    type: String,
    required: true,
    enum: ['IDENTITY', 'PENSION', 'HOUSING', 'HEALTH', 'AGRICULTURE', 'EDUCATION', 'EMPLOYMENT', 'FINANCE', 'OTHER'],
  },
  description: { type: String, required: true },
  requiredDocuments: {
    type: [requiredDocumentSchema],
    default: [],
    validate: v => Array.isArray(v) && v.length > 0,
  },
  eligibilityCriteria: {
    type: [eligibilityCriterionSchema],
    default: [],
  },
  applicationProcessSummary: { type: String, required: true }, // spoken to user, kept short (<= 3 sentences)
  officialPortalUrl: { type: String },
  isActive: { type: Boolean, default: true, index: true },
  keywords: { type: [String], default: [], index: true },     // helps validate Groq output, optional cross-check
}, { timestamps: true, collection: 'schemes' });

export default mongoose.model('Scheme', schemeSchema);
```

### 5.2 `Conversation` Collection (Audit / Debug Log — Not User-Facing)

```javascript
// backend/src/models/Conversation.js
import mongoose from 'mongoose';

const conversationSchema = new mongoose.Schema({
  sessionId: { type: String, required: true, index: true }, // socket.id at time of interaction
  languageCode: { type: String, required: true },
  transcript: { type: String, required: true },
  englishTranslation: { type: String, required: true },
  intentResult: {
    schemeId: { type: String },
    confidence: { type: Number },
    extractedEntities: { type: mongoose.Schema.Types.Mixed },
  },
  replyText: { type: String, required: true },
  replyTranslated: { type: String },
  resolved: { type: Boolean, default: false },
  errorCode: { type: String, default: null },
}, { timestamps: true, collection: 'conversations' });

export default mongoose.model('Conversation', conversationSchema);
```

---

## 6. Groq System Prompt (Exact String Constant)

```javascript
// backend/src/constants/groqPrompt.js

export const GROQ_SYSTEM_PROMPT = `You are an intent classification engine for "Vani", a voice assistant that helps rural Indian citizens access government welfare schemes. You will receive a single English sentence that is a translation of spoken input from a user who may be uneducated, illiterate, or unfamiliar with formal scheme names. The user's phrasing may be informal, incomplete, or contain speech-to-text errors.

Your ONLY job is to map the user's stated problem or need to exactly one government scheme ID from the following fixed list, or return "UNKNOWN" if no scheme clearly matches.

VALID SCHEME IDS:
- SCHEME_RATION_CARD_001 (food subsidy / ration card)
- SCHEME_OLD_AGE_PENSION_002 (old age / senior citizen pension)
- SCHEME_WIDOW_PENSION_003 (widow pension)
- SCHEME_DISABILITY_PENSION_004 (disability pension)
- SCHEME_PMAY_HOUSING_005 (housing / PM Awas Yojana)
- SCHEME_AYUSHMAN_HEALTH_006 (health insurance / hospital coverage)
- SCHEME_PMKISAN_AGRI_007 (farmer income support)
- SCHEME_MGNREGA_EMPLOYMENT_008 (rural employment guarantee / job card)
- SCHEME_SCHOLARSHIP_EDU_009 (student scholarship)
- SCHEME_MATERNITY_BENEFIT_010 (pregnancy / maternity benefit)
- UNKNOWN (use this if the request does not clearly match any scheme above, or is too vague)

You MUST respond with ONLY a single valid JSON object and nothing else — no markdown, no code fences, no explanation, no preamble. The JSON object MUST exactly match this structure:

{
  "schemeId": "<one of the VALID SCHEME IDS above>",
  "confidence": <float between 0.0 and 1.0>,
  "extractedEntities": {
    "state": <string or null, if an Indian state/UT is mentioned>,
    "urgency": "<one of: 'normal', 'urgent'>"
  },
  "missingInfo": [<array of strings describing what additional info would help confirm eligibility, empty array if none>]
}

Rules:
1. Set "confidence" below 0.55 whenever the sentence is ambiguous, generic, or could map to more than one scheme.
2. If the user mentions multiple needs, select the single most prominent/urgent one only.
3. Never invent a schemeId that is not in the VALID SCHEME IDS list.
4. Never include any text outside the JSON object.
5. Base "urgency" on explicit distress language (e.g., "immediately", "emergency", "no money left") — default to "normal" otherwise.`;
```

---

## 7. Agent Execution Plan (5 Sequential Phases)

### Phase 1: PWA Boilerplate & State Machine
**Objective:** Establish frontend skeleton, PWA manifest/service worker, and the FSM in isolation (no network calls yet).

Tasks:
1. Scaffold `frontend/` with Vite + React + `vite-plugin-pwa`.
2. Create `manifest.json` (name: "Vani", display: "standalone", orientation: "portrait", theme colors matching Section 3.1).
3. Implement `vaniStateMachine.js` per Section 3 exactly (reducer + action types).
4. Build `MicButton`, `IdleView`, `ListeningView`, `ProcessingView`, `SpeakingView` components wired to the reducer via mocked/dummy dispatches (button click cycles through states manually for visual QA — no real audio/socket yet).
5. Implement CSS-only animations: pulsing yellow (`ProcessingView`), animated blue waveform (`SpeakingView` — pure CSS/SVG, no audio analysis required at this phase).

**Acceptance Criteria:** App installable as PWA on Android Chrome; all 4 states visually distinct and manually triggerable; Lighthouse PWA score ≥ 90; bundle size < 300KB gzipped (excluding icons).

### Phase 2: WebSocket & Audio Pipeline Setup (No External APIs)
**Objective:** Establish bidirectional binary streaming between frontend and backend with a stub/echo pipeline.

Tasks:
1. Scaffold `backend/` with Express + Socket.io server (`server.js`, `app.js`).
2. Implement `useAudioRecorder.js` (MediaRecorder, 250ms `timeslice`, `audio/webm;codecs=opus`).
3. Implement `useSocket.js` connecting with `transports: ['websocket']`.
4. Implement `audioBufferAssembler.js` on backend: accumulate binary chunks per `socket.id` into a single `Buffer` array, cleared on `audio_end`.
5. Wire real `state_update` events from backend (backend fakes `PROCESSING` → `SPEAKING` → `tts_end` with a 2-second `setTimeout` and a locally stored test audio file streamed back as `tts_audio_chunk` frames) to validate the full round-trip without any external API dependency.
6. Implement `useAudioPlayer.js`: buffer incoming binary chunks, reconstruct into a `Blob`, play via `<audio>` element on `tts_end`.

**Acceptance Criteria:** Tapping mic → recording → releasing → backend echoes a static test MP3 back → frontend auto-plays it → state machine cycles through all 4 states correctly end-to-end over a real WebSocket connection.

### Phase 3: MongoDB Integration & Scheme Data Layer
**Objective:** Stand up persistent data layer independent of AI pipeline logic.

Tasks:
1. Configure `config/db.js` (Mongoose connection to MongoDB Atlas via `MONGODB_URI` env var).
2. Implement `models/Scheme.js` and `models/Conversation.js` exactly per Section 5.
3. Implement `repositories/schemeRepository.js` (`findBySchemeId`, `findByCategory`, `listActive`).
4. Implement `repositories/conversationRepository.js` (`create`, `markResolved`).
5. Write `scripts/seedSchemes.js` seeding the 10 schemes referenced in Section 6's `VALID SCHEME IDS` list with realistic `requiredDocuments` and `eligibilityCriteria`.

**Acceptance Criteria:** `node scripts/seedSchemes.js` populates `schemes` collection idempotently (upsert by `schemeId`); repository unit tests pass against a local/test MongoDB instance.

### Phase 4: External AI Pipeline Integration (Bhashini + Groq)
**Objective:** Replace Phase 2's stub pipeline with the real ASR → Intent → TTS pipeline.

Tasks:
1. Implement `services/bhashiniService.js`:
   - `asrTranslate(audioBuffer, sourceLanguage)` → calls Bhashini per Section 4.4.1, returns normalized shape in 4.4.2.
   - `ttsTranslate(englishText, targetLanguage)` → calls Bhashini per Section 4.4.3, returns normalized shape in 4.4.4, chunks into ≤16KB `Buffer` frames.
2. Implement `services/groqService.js`:
   - `extractIntent(englishText)` → calls Groq chat completions with `GROQ_SYSTEM_PROMPT` (Section 6), `temperature: 0`, `response_format: { type: "json_object" }`; parses and validates response against the schema in 4.5.2; throws `INTENT_PARSE_ERROR` if JSON parsing fails, triggering `error` event with code `INTENT_LOW_CONFIDENCE`.
3. Implement `services/responseComposer.js`:
   - `buildReply(scheme, entities)` → deterministic string template: `"For [scheme.name], you need: [documents joined]. [applicationProcessSummary]"`.
   - `buildClarificationReply(candidateCategories)` for the `UNKNOWN`/low-confidence branch (Section 4.5.3).
4. Wire `sockets/audioSessionHandler.js` to replace the Phase 2 stub with the real call sequence: ASR → Groq → Mongo lookup → compose → TTS → stream back, emitting `state_update` at each transition boundary (LISTENING already client-side; PROCESSING on `audio_end`; SPEAKING once TTS audio begins streaming).
5. Persist every completed turn via `conversationRepository.create()`.
6. Implement timeout guards: if Bhashini or Groq calls exceed 8000ms, abort and emit `error` with code `UPSTREAM_TIMEOUT`.

**Acceptance Criteria:** End-to-end real voice input in Hindi produces a correct scheme match and an audible Hindi TTS response; low-confidence inputs trigger the clarification branch instead of a false-positive scheme match; all error codes from Section 4.3 are reachable and tested.

### Phase 5: Resilience, Offline Handling & PWA Hardening
**Objective:** Production-readiness for unreliable rural network conditions.

Tasks:
1. Implement Socket.io reconnection strategy (`reconnectionAttempts: Infinity`, exponential backoff) and corresponding FSM transition `socket_disconnect → STATE_IDLE` with an icon-only offline indicator (no text).
2. Implement service worker caching strategy: `CacheFirst` for app shell/static assets, `NetworkOnly` for WebSocket (not cacheable) — configure via `vite-plugin-pwa`'s `workbox` config.
3. Add client-side VAD (voice activity detection) using amplitude thresholding on the `MediaRecorder` stream to auto-trigger `audio_end` after 3 seconds of silence (Section 3.2 `silence_timeout` trigger), reducing dependence on user tapping to stop.
4. Add backend rate limiting per socket (max 1 concurrent pipeline execution per `socket.id`; reject overlapping `audio_end` events with a queued/ignored state) to prevent race conditions on slow networks with duplicate taps.
5. Load-test WebSocket audio throughput on simulated 2G/3G profiles (Chrome DevTools network throttling); confirm audio chunk delivery does not exceed 500ms added latency per chunk.
6. Final Lighthouse PWA + Performance audit; ensure installability and offline app-shell load.

**Acceptance Criteria:** App remains usable (shell loads, icon-based offline state displays) with no network; reconnects gracefully and resumes `STATE_IDLE` without requiring app reload; no race-condition-induced duplicate MongoDB writes under rapid repeated tapping in testing.

---

## 8. Environment Variables (`.env.example`)

```
# Backend
PORT=5000
MONGODB_URI=mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/vani
BHASHINI_API_KEY=
BHASHINI_USER_ID=
BHASHINI_ENDPOINT=https://meity-auth.ulcacontrib.org/ulca/apis/v0
GROQ_API_KEY=
GROQ_MODEL=llama-3.3-70b-versatile
CONFIDENCE_THRESHOLD=0.55
UPSTREAM_TIMEOUT_MS=8000

# Frontend
VITE_SOCKET_URL=http://localhost:5000
```

---

*End of PRD. This document is the single source of truth for the Vani AI development agent. Any ambiguity encountered during execution should be resolved by strict adherence to the JSON contracts and state machine defined above, not by introducing new architectural patterns.*
