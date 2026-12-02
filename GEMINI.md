# Project Rules — Vani

Always follow these rules for every task in this repository:

## 1. Strict Adherence to `VANI_PRD.md`
- Follow `VANI_PRD.md` strictly:
  - **No admin panel.**
  - **No login screen.**
  - **No text forms on the main screen.**

## 2. Phased Execution & File Isolation
- Build **ONLY one phase at a time** from **Section 7** of `VANI_PRD.md`, then stop and wait for the user's explicit approval before starting the next phase.
- **Only create or edit files needed for the current phase.**
- **Never touch working files from earlier phases.**

## 3. Mandatory Technical Updates to `VANI_PRD.md`
Apply these updates wherever the PRD specifies the older behavior:
1. **Groq Model:** Replace `llama-3.3-70b-versatile` with `openai/gpt-oss-120b` for Groq.
2. **Bhashini Audio & Pipeline:** Convert recorded browser audio to **16kHz mono WAV** before sending it to Bhashini ASR, and use **Bhashini's two-step pipeline config + compute flow**.

## 4. Verification & Browser Instructions
- After every change, **test the app yourself** and confirm there are **zero errors**.
- Tell the user in **simple steps** how they can open and check it in their browser.
