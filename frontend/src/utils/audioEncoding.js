/**
 * Converts a browser Blob (e.g. MediaRecorder chunk) into an ArrayBuffer.
 * @param {Blob} blob
 * @returns {Promise<ArrayBuffer>}
 */
export async function blobToArrayBuffer(blob) {
  return blob.arrayBuffer();
}

/**
 * Normalizes incoming binary WebSocket payloads into Uint8Array.
 * @param {ArrayBuffer|ArrayBufferView} chunk
 * @returns {Uint8Array|null}
 */
export function toUint8Array(chunk) {
  if (!chunk) {
    return null;
  }
  if (chunk instanceof Uint8Array) {
    return chunk;
  }
  if (chunk instanceof ArrayBuffer) {
    return new Uint8Array(chunk);
  }
  if (ArrayBuffer.isView(chunk)) {
    return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  }
  return null;
}

/**
 * Detects whether a sequence of binary audio chunks is WAV or MP3.
 * @param {Uint8Array[]} chunks
 * @returns {'audio/wav'|'audio/mpeg'}
 */
export function detectAudioMimeType(chunks) {
  const first = chunks.find((c) => c && c.byteLength >= 12);
  if (!first) {
    return 'audio/mpeg';
  }
  const riff = String.fromCharCode(first[0], first[1], first[2], first[3]);
  const wave = String.fromCharCode(first[8], first[9], first[10], first[11]);
  if (riff === 'RIFF' && wave === 'WAVE') {
    return 'audio/wav';
  }
  return 'audio/mpeg';
}

/**
 * Combines received binary TTS chunks into a playable Blob.
 * @param {Array<ArrayBuffer|ArrayBufferView>} rawChunks
 * @returns {Blob|null}
 */
export function chunksToAudioBlob(rawChunks) {
  if (!Array.isArray(rawChunks) || rawChunks.length === 0) {
    return null;
  }
  const normalized = rawChunks.map(toUint8Array).filter((c) => c && c.byteLength > 0);
  if (normalized.length === 0) {
    return null;
  }
  const mimeType = detectAudioMimeType(normalized);
  return new Blob(normalized, { type: mimeType });
}
