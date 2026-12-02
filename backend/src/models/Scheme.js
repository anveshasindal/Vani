import mongoose from 'mongoose';

const eligibilityCriterionSchema = new mongoose.Schema({
  field: { type: String, required: true },
  operator: {
    type: String,
    required: true,
    enum: ['lt', 'lte', 'gt', 'gte', 'eq', 'in', 'exists'],
  },
  value: { type: mongoose.Schema.Types.Mixed, required: true },
  description: { type: String, required: true },
}, { _id: false });

const requiredDocumentSchema = new mongoose.Schema({
  documentId: { type: String, required: true },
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
    of: String,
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
    validate: (v) => Array.isArray(v) && v.length > 0,
  },
  eligibilityCriteria: {
    type: [eligibilityCriterionSchema],
    default: [],
  },
  applicationProcessSummary: { type: String, required: true },
  officialPortalUrl: { type: String },
  isActive: { type: Boolean, default: true, index: true },
  keywords: { type: [String], default: [], index: true },
}, { timestamps: true, collection: 'schemes' });

export default mongoose.models.Scheme || mongoose.model('Scheme', schemeSchema);
