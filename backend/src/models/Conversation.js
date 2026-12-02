import mongoose from 'mongoose';

const conversationSchema = new mongoose.Schema({
  sessionId: { type: String, required: true, index: true },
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

export default mongoose.models.Conversation || mongoose.model('Conversation', conversationSchema);
