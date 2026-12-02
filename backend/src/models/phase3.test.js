import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Scheme from './Scheme.js';
import Conversation from './Conversation.js';
import { validateMongoUri } from '../config/db.js';
import { schemeRepository } from '../repositories/schemeRepository.js';
import { conversationRepository } from '../repositories/conversationRepository.js';
import { SCHEMES_SEED_DATA, seedSchemes } from '../../scripts/seedSchemes.js';
import { SUPPORTED_LANGUAGES } from '../constants/languages.js';

const EXPECTED_SCHEME_IDS = [
  'SCHEME_RATION_CARD_001',
  'SCHEME_OLD_AGE_PENSION_002',
  'SCHEME_WIDOW_PENSION_003',
  'SCHEME_DISABILITY_PENSION_004',
  'SCHEME_PMAY_HOUSING_005',
  'SCHEME_AYUSHMAN_HEALTH_006',
  'SCHEME_PMKISAN_AGRI_007',
  'SCHEME_MGNREGA_EMPLOYMENT_008',
  'SCHEME_SCHOLARSHIP_EDU_009',
  'SCHEME_MATERNITY_BENEFIT_010',
];

test('validateMongoUri rejects missing and placeholder URIs and accepts valid URIs', () => {
  assert.throws(() => validateMongoUri(''), /MONGODB_URI is not set/);
  assert.throws(() => validateMongoUri('   '), /MONGODB_URI is not set/);
  assert.throws(
    () => validateMongoUri('mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/vani'),
    /placeholder values/
  );
  assert.equal(
    validateMongoUri('  mongodb+srv://demo:secret@cluster0.mongodb.net/vani  '),
    'mongodb+srv://demo:secret@cluster0.mongodb.net/vani'
  );
});

test('Scheme schema enforces required fields, enums, pattern, and non-empty requiredDocuments', async () => {
  const invalidEmpty = new Scheme({});
  await assert.rejects(
    () => invalidEmpty.validate(),
    (err) => {
      assert.ok(err.errors.schemeId);
      assert.ok(err.errors.name);
      assert.ok(err.errors.category);
      assert.ok(err.errors.description);
      assert.ok(err.errors.applicationProcessSummary);
      assert.ok(err.errors.requiredDocuments);
      return true;
    }
  );

  const invalidDetails = new Scheme({
    schemeId: 'BAD_ID',
    name: 'Invalid Scheme',
    category: 'INVALID_CATEGORY',
    description: 'Test',
    requiredDocuments: [],
    eligibilityCriteria: [
      { field: 'age', operator: 'approx', value: 60, description: 'Invalid operator' },
    ],
    applicationProcessSummary: 'Apply online.',
  });
  await assert.rejects(
    () => invalidDetails.validate(),
    (err) => {
      assert.ok(err.errors.schemeId);
      assert.ok(err.errors.category);
      assert.ok(err.errors.requiredDocuments);
      assert.ok(err.errors['eligibilityCriteria.0.operator']);
      return true;
    }
  );
});

test('Conversation schema validates required fields and applies default flags', async () => {
  const invalid = new Conversation({});
  await assert.rejects(
    () => invalid.validate(),
    (err) => {
      assert.ok(err.errors.sessionId);
      assert.ok(err.errors.languageCode);
      assert.ok(err.errors.transcript);
      assert.ok(err.errors.englishTranslation);
      assert.ok(err.errors.replyText);
      return true;
    }
  );

  const valid = new Conversation({
    sessionId: 'socket-123',
    languageCode: 'hi',
    transcript: 'मुझे राशन कार्ड बनवाना है',
    englishTranslation: 'I need to make a ration card',
    intentResult: {
      schemeId: 'SCHEME_RATION_CARD_001',
      confidence: 0.94,
      extractedEntities: { state: null, urgency: 'normal' },
    },
    replyText: 'For Ration Card, you need Aadhaar card and residence proof.',
    replyTranslated: 'राशन कार्ड के लिए आपको आधार कार्ड और निवास प्रमाण चाहिए।',
  });

  await valid.validate();
  assert.equal(valid.resolved, false);
  assert.equal(valid.errorCode, null);
});

test('SCHEMES_SEED_DATA contains all 10 PRD schemes and passes Scheme schema validation', async () => {
  assert.equal(SCHEMES_SEED_DATA.length, 10);
  const actualIds = SCHEMES_SEED_DATA.map((s) => s.schemeId);
  assert.deepEqual(actualIds, EXPECTED_SCHEME_IDS);

  for (const data of SCHEMES_SEED_DATA) {
    const doc = new Scheme(data);
    await doc.validate();

    const sentences = data.applicationProcessSummary
      .split(/[.!?]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    assert.ok(
      sentences.length > 0 && sentences.length <= 3,
      `${data.schemeId} applicationProcessSummary should be 1-3 sentences`
    );

    for (const lang of Object.keys(data.nameLocalized || {})) {
      assert.ok(
        SUPPORTED_LANGUAGES.includes(lang),
        `${data.schemeId} has unsupported nameLocalized key: ${lang}`
      );
    }
  }
});

test('seedSchemes upserts all 10 schemes idempotently by schemeId', async (t) => {
  const upsertCalls = [];
  t.mock.method(Scheme, 'updateOne', async (filter, update, options) => {
    upsertCalls.push({ filter, update, options });
    return { upsertedCount: 1, matchedCount: 0, modifiedCount: 0 };
  });
  t.mock.method(Scheme, 'countDocuments', async () => 10);

  const summary = await seedSchemes({ manageConnection: false });

  assert.equal(upsertCalls.length, 10);
  assert.deepEqual(
    upsertCalls.map((c) => c.filter.schemeId),
    EXPECTED_SCHEME_IDS
  );
  for (const call of upsertCalls) {
    assert.equal(call.options.upsert, true);
    assert.equal(call.options.runValidators, true);
    assert.equal(call.update.$set.schemeId, call.filter.schemeId);
  }
  assert.deepEqual(summary, {
    upsertedCount: 10,
    matchedCount: 0,
    modifiedCount: 0,
    totalSchemes: 10,
  });
});

test('schemeRepository queries active schemes via Scheme model', async (t) => {
  const sampleScheme = SCHEMES_SEED_DATA[0];

  t.mock.method(Scheme, 'findOne', (query) => {
    assert.deepEqual(query, { schemeId: 'SCHEME_RATION_CARD_001', isActive: true });
    return { lean: async () => sampleScheme };
  });

  t.mock.method(Scheme, 'find', (query) => {
    return {
      sort(sortSpec) {
        assert.deepEqual(sortSpec, { schemeId: 1 });
        return {
          lean: async () =>
            query.category ? [SCHEMES_SEED_DATA[1]] : SCHEMES_SEED_DATA,
        };
      },
    };
  });

  const found = await schemeRepository.findBySchemeId('SCHEME_RATION_CARD_001');
  assert.equal(found.schemeId, 'SCHEME_RATION_CARD_001');
  assert.equal(await schemeRepository.findBySchemeId(''), null);

  const pensionSchemes = await schemeRepository.findByCategory('PENSION');
  assert.equal(pensionSchemes.length, 1);
  assert.deepEqual(await schemeRepository.findByCategory(''), []);

  const allActive = await schemeRepository.listActive();
  assert.equal(allActive.length, 10);
});

test('conversationRepository creates and marks conversations resolved', async (t) => {
  const fakeId = new mongoose.Types.ObjectId();
  const payload = {
    sessionId: 'sock-1',
    languageCode: 'hi',
    transcript: 'पेंशन चाहिए',
    englishTranslation: 'I need pension',
    replyText: 'For Old Age Pension, you need Aadhaar and age proof.',
  };

  t.mock.method(Conversation, 'create', async (doc) => ({
    _id: fakeId,
    ...doc,
    resolved: false,
  }));

  t.mock.method(Conversation, 'findByIdAndUpdate', async (id, update, options) => {
    assert.equal(id, fakeId);
    assert.deepEqual(update, { resolved: true });
    assert.deepEqual(options, { new: true, runValidators: true });
    return { _id: fakeId, ...payload, resolved: true };
  });

  const created = await conversationRepository.create(payload);
  assert.equal(created._id, fakeId);
  assert.equal(created.resolved, false);

  const updated = await conversationRepository.markResolved(fakeId);
  assert.equal(updated.resolved, true);

  await assert.rejects(() => conversationRepository.markResolved(''), /id is required/);
});
