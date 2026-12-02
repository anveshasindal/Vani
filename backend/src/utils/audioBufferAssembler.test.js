import test from 'node:test';
import assert from 'node:assert/strict';
import { createAudioBufferAssembler } from './audioBufferAssembler.js';

test('accumulates binary chunks per socket and clears on demand', () => {
  const assembler = createAudioBufferAssembler();

  const ab = new Uint8Array([1, 2, 3]).buffer;
  const u8 = new Uint8Array([4, 5]);
  const buf = Buffer.from([6, 7, 8]);

  assert.equal(assembler.appendChunk('sock-1', ab), 3);
  assert.equal(assembler.appendChunk('sock-1', u8), 2);
  assert.equal(assembler.appendChunk('sock-2', buf), 3);

  const s1 = assembler.assemble('sock-1');
  assert.equal(s1.chunkCount, 2);
  assert.equal(s1.byteLength, 5);
  assert.deepEqual([...s1.buffer], [1, 2, 3, 4, 5]);

  const s2 = assembler.assemble('sock-2');
  assert.equal(s2.chunkCount, 1);
  assert.equal(s2.byteLength, 3);
  assert.deepEqual([...s2.buffer], [6, 7, 8]);

  assembler.clear('sock-1');
  assert.equal(assembler.assemble('sock-1').byteLength, 0);
  assert.equal(assembler.size(), 1);
});

test('ignores empty or invalid chunks cleanly', () => {
  const assembler = createAudioBufferAssembler();
  assert.equal(assembler.appendChunk('sock-1', Buffer.alloc(0)), 0);
  assert.equal(assembler.appendChunk('sock-1', null), 0);
  assert.equal(assembler.appendChunk('', Buffer.from([1])), 0);
  assert.equal(assembler.size(), 0);
});
