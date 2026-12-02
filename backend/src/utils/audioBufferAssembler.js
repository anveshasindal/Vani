/**
 * Normalizes supported binary payload types into a Node.js Buffer.
 * @param {Buffer|ArrayBuffer|ArrayBufferView} chunk
 * @returns {Buffer|null}
 */
function toBuffer(chunk) {
  if (!chunk) {
    return null;
  }
  if (Buffer.isBuffer(chunk)) {
    return chunk;
  }
  if (chunk instanceof ArrayBuffer) {
    return Buffer.from(chunk);
  }
  if (ArrayBuffer.isView(chunk)) {
    return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  }
  return null;
}

/**
 * Creates a per-socket binary audio chunk accumulator.
 */
export function createAudioBufferAssembler() {
  const buffersBySocket = new Map();

  return {
    /**
     * Appends an incoming binary chunk to the socket's buffer list.
     * @param {string} socketId
     * @param {Buffer|ArrayBuffer|ArrayBufferView} chunk
     * @returns {number} Bytes appended
     */
    appendChunk(socketId, chunk) {
      const normalized = toBuffer(chunk);
      if (!socketId || !normalized || normalized.byteLength === 0) {
        return 0;
      }
      let list = buffersBySocket.get(socketId);
      if (!list) {
        list = [];
        buffersBySocket.set(socketId, list);
      }
      list.push(normalized);
      return normalized.byteLength;
    },

    /**
     * Concatenates all chunks received for the socket without clearing automatically.
     * @param {string} socketId
     * @returns {{ buffer: Buffer, chunkCount: number, byteLength: number }}
     */
    assemble(socketId) {
      const list = buffersBySocket.get(socketId) || [];
      const buffer = list.length > 0 ? Buffer.concat(list) : Buffer.alloc(0);
      return {
        buffer,
        chunkCount: list.length,
        byteLength: buffer.byteLength,
      };
    },

    /**
     * Clears any buffered audio chunks for the given socket.
     * @param {string} socketId
     */
    clear(socketId) {
      buffersBySocket.delete(socketId);
    },

    /**
     * Returns the number of active sockets currently holding audio buffers.
     * @returns {number}
     */
    size() {
      return buffersBySocket.size;
    },
  };
}
