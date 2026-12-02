import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectDB, disconnectDB } from '../src/config/db.js';
import Scheme from '../src/models/Scheme.js';
import { logger } from '../src/utils/logger.js';

export const SCHEMES_SEED_DATA = [
  {
    schemeId: 'SCHEME_RATION_CARD_001',
    name: 'Ration Card (National Food Security Act)',
    nameLocalized: {
      hi: 'राशन कार्ड (राष्ट्रीय खाद्य सुरक्षा)',
      bn: 'রেশন কার্ড (খাদ্য সুরক্ষা)',
      ta: 'ரேஷன் கார்டு (உணவு பாதுகாப்பு)',
      te: 'రేషన్ కార్డు (ఆహార భద్రత)',
      mr: 'रेशन कार्ड (अन्न सुरक्षा)',
    },
    category: 'IDENTITY',
    description: 'Provides subsidized food grains (rice, wheat, and coarse grains) to eligible poor and priority households through Fair Price Shops.',
    requiredDocuments: [
      { documentId: 'AADHAAR', displayName: 'Aadhaar card of all family members', isMandatory: true },
      { documentId: 'RESIDENCE_PROOF', displayName: 'Proof of residence or electricity bill', isMandatory: true },
      { documentId: 'INCOME_CERTIFICATE', displayName: 'Household income certificate', isMandatory: true },
      { documentId: 'PASSPORT_PHOTO', displayName: 'Passport-size photograph of head of family', isMandatory: true },
    ],
    eligibilityCriteria: [
      {
        field: 'citizenship',
        operator: 'eq',
        value: 'INDIAN',
        description: 'Applicant must be an Indian citizen residing in the state.',
      },
      {
        field: 'annualIncome',
        operator: 'lte',
        value: 150000,
        description: 'Household annual income must be below the state priority household limit.',
      },
      {
        field: 'existingRationCard',
        operator: 'eq',
        value: false,
        description: 'Applicant must not already hold an active ration card.',
      },
    ],
    applicationProcessSummary: 'Visit your nearest Common Service Centre or state food portal with Aadhaar, address proof, and family details. Submit the form for verification by the local food supply officer.',
    officialPortalUrl: 'https://nfsa.gov.in/',
    isActive: true,
    keywords: ['ration card', 'food subsidy', 'rice', 'wheat', 'nfsa', 'pds', 'bpl card'],
  },
  {
    schemeId: 'SCHEME_OLD_AGE_PENSION_002',
    name: 'Indira Gandhi National Old Age Pension Scheme (IGNOAPS)',
    nameLocalized: {
      hi: 'वृद्धावस्था पेंशन योजना',
      bn: 'বার্ধক্য ভাতা প্রকল্প',
      ta: 'முதியோர் ஓய்வூதியத் திட்டம்',
      te: 'వృద్ధాప్య పెన్షన్ పథకం',
      mr: 'वृद्धापकाळ निवृत्तीवेतन योजना',
    },
    category: 'PENSION',
    description: 'Monthly financial pension support for senior citizens aged 60 years and above belonging to Below Poverty Line households.',
    requiredDocuments: [
      { documentId: 'AADHAAR', displayName: 'Aadhaar card', isMandatory: true },
      { documentId: 'AGE_PROOF', displayName: 'Age proof (Voter ID, birth certificate, or Aadhaar)', isMandatory: true },
      { documentId: 'BPL_CARD', displayName: 'BPL ration card or income certificate', isMandatory: true },
      { documentId: 'BANK_PASSBOOK', displayName: 'Bank or post office account passbook', isMandatory: true },
    ],
    eligibilityCriteria: [
      {
        field: 'age',
        operator: 'gte',
        value: 60,
        description: 'Applicant must be 60 years of age or older.',
      },
      {
        field: 'bplStatus',
        operator: 'eq',
        value: true,
        description: 'Applicant must belong to a Below Poverty Line household.',
      },
    ],
    applicationProcessSummary: 'Apply at your Gram Panchayat office, block office, or Common Service Centre with age proof and bank passbook. Pension is transferred directly to your bank account after verification.',
    officialPortalUrl: 'https://nsap.nic.in/',
    isActive: true,
    keywords: ['old age pension', 'senior citizen', 'budhapa pension', 'ignoaps', 'elderly pension'],
  },
  {
    schemeId: 'SCHEME_WIDOW_PENSION_003',
    name: 'Indira Gandhi National Widow Pension Scheme (IGNWPS)',
    nameLocalized: {
      hi: 'विधवा पेंशन योजना',
      bn: 'বিধবা ভাতা প্রকল্প',
      ta: 'விதவை ஓய்வூதியத் திட்டம்',
      te: 'వితంతు పెన్షన్ పథకం',
      mr: 'विधवा निवृत्तीवेतन योजना',
    },
    category: 'PENSION',
    description: 'Monthly pension assistance for widowed women from Below Poverty Line households to support basic living expenses.',
    requiredDocuments: [
      { documentId: 'AADHAAR', displayName: 'Aadhaar card', isMandatory: true },
      { documentId: 'DEATH_CERTIFICATE', displayName: 'Husband death certificate', isMandatory: true },
      { documentId: 'BPL_CARD', displayName: 'BPL card or income certificate', isMandatory: true },
      { documentId: 'BANK_PASSBOOK', displayName: 'Bank account passbook', isMandatory: true },
    ],
    eligibilityCriteria: [
      {
        field: 'maritalStatus',
        operator: 'eq',
        value: 'WIDOWED',
        description: 'Applicant must be a widow.',
      },
      {
        field: 'age',
        operator: 'gte',
        value: 40,
        description: 'Applicant must be aged 40 years or above (or per state relaxation).',
      },
      {
        field: 'bplStatus',
        operator: 'eq',
        value: true,
        description: 'Applicant must belong to a Below Poverty Line household.',
      },
    ],
    applicationProcessSummary: 'Submit your application at the Gram Panchayat, municipality, or Common Service Centre along with your husband death certificate and bank details. Once approved, monthly pension goes directly to your bank account.',
    officialPortalUrl: 'https://nsap.nic.in/',
    isActive: true,
    keywords: ['widow pension', 'vidhwa pension', 'ignwps', 'husband death pension'],
  },
  {
    schemeId: 'SCHEME_DISABILITY_PENSION_004',
    name: 'Indira Gandhi National Disability Pension Scheme (IGNDPS)',
    nameLocalized: {
      hi: 'दिव्यांग पेंशन योजना',
      bn: 'প্রতিবন্ধী ভাতা প্রকল্প',
      ta: 'மாற்றுத்திறனாளி ஓய்வூதியம்',
      te: 'వికలాంగుల పెన్షన్ పథకం',
      mr: 'दिव्यांग निवृत्तीवेतन योजना',
    },
    category: 'PENSION',
    description: 'Monthly pension support for persons with severe or multiple disabilities belonging to low-income households.',
    requiredDocuments: [
      { documentId: 'AADHAAR', displayName: 'Aadhaar card', isMandatory: true },
      { documentId: 'DISABILITY_CERTIFICATE', displayName: 'UDID card or medical disability certificate (40% or more)', isMandatory: true },
      { documentId: 'INCOME_CERTIFICATE', displayName: 'BPL card or income certificate', isMandatory: true },
      { documentId: 'BANK_PASSBOOK', displayName: 'Bank account passbook', isMandatory: true },
    ],
    eligibilityCriteria: [
      {
        field: 'disabilityPercentage',
        operator: 'gte',
        value: 40,
        description: 'Applicant must have certified disability of 40 percent or more (80 percent for central IGNDPS).',
      },
      {
        field: 'age',
        operator: 'gte',
        value: 18,
        description: 'Applicant must be 18 years of age or older.',
      },
      {
        field: 'bplStatus',
        operator: 'eq',
        value: true,
        description: 'Applicant must belong to a Below Poverty Line household.',
      },
    ],
    applicationProcessSummary: 'Apply through your Gram Panchayat, block office, or state social welfare portal with your UDID disability certificate and bank passbook. Monthly pension is credited directly to your account.',
    officialPortalUrl: 'https://nsap.nic.in/',
    isActive: true,
    keywords: ['disability pension', 'divyang pension', 'handicapped pension', 'udid', 'igndps'],
  },
  {
    schemeId: 'SCHEME_PMAY_HOUSING_005',
    name: 'Pradhan Mantri Awas Yojana - Gramin (PMAY-G)',
    nameLocalized: {
      hi: 'प्रधानमंत्री आवास योजना',
      bn: 'প্রধানমন্ত্রী আবাস যোজনা',
      ta: 'பிரதமர் வீடு கட்டும் திட்டம்',
      te: 'ప్రధానమంత్రి ఆవాస్ యోజన',
      mr: 'प्रधानमंत्री आवास योजना',
    },
    category: 'HOUSING',
    description: 'Financial assistance for homeless families and families living in kutcha or dilapidated houses to build a pucca house with basic amenities.',
    requiredDocuments: [
      { documentId: 'AADHAAR', displayName: 'Aadhaar card', isMandatory: true },
      { documentId: 'JOB_CARD', displayName: 'MGNREGA job card (if available)', isMandatory: false },
      { documentId: 'BANK_PASSBOOK', displayName: 'Bank account passbook linked with Aadhaar', isMandatory: true },
      { documentId: 'LAND_OR_HOUSING_PROOF', displayName: 'Affidavit stating no pucca house owned', isMandatory: true },
    ],
    eligibilityCriteria: [
      {
        field: 'ownsPuccaHouse',
        operator: 'eq',
        value: false,
        description: 'Household must not already own a pucca house.',
      },
      {
        field: 'seccListed',
        operator: 'eq',
        value: true,
        description: 'Family must appear in the SECC housing deprivation list or Awaas+ survey.',
      },
    ],
    applicationProcessSummary: 'Contact your Gram Panchayat secretary or village housing officer to check your name in the PMAY-G beneficiary list and verify documents. Installments are sent directly to your bank account as construction progresses.',
    officialPortalUrl: 'https://pmayg.nic.in/',
    isActive: true,
    keywords: ['housing', 'pmay', 'awas yojana', 'house construction', 'pucca house', 'home grant'],
  },
  {
    schemeId: 'SCHEME_AYUSHMAN_HEALTH_006',
    name: 'Ayushman Bharat - Pradhan Mantri Jan Arogya Yojana (PM-JAY)',
    nameLocalized: {
      hi: 'आयुष्मान भारत स्वास्थ्य योजना',
      bn: 'আয়ুষ্মান ভারত স্বাস্থ্য প্রকল্প',
      ta: 'ஆயுஷ்மான் பாரத் மருத்துவக் காப்பீடு',
      te: 'ఆయుష్మాన్ భారత్ ఆరోగ్య పథకం',
      mr: 'आयुष्मान भारत आरोग्य योजना',
    },
    category: 'HEALTH',
    description: 'Cashless hospital treatment coverage up to 5 lakh rupees per family per year at empanelled public and private hospitals.',
    requiredDocuments: [
      { documentId: 'AADHAAR', displayName: 'Aadhaar card', isMandatory: true },
      { documentId: 'RATION_CARD', displayName: 'Ration card or SECC family ID', isMandatory: true },
      { documentId: 'MOBILE_NUMBER', displayName: 'Active mobile number for e-KYC', isMandatory: true },
    ],
    eligibilityCriteria: [
      {
        field: 'seccOrSeniorEligible',
        operator: 'eq',
        value: true,
        description: 'Family must be covered under SECC eligibility, state ration card linkage, or be aged 70+.',
      },
    ],
    applicationProcessSummary: 'Visit a Common Service Centre or Ayushman Mitra desk at any empanelled hospital with your Aadhaar and ration card to check eligibility and generate your Ayushman Card. Show the card for cashless hospital treatment.',
    officialPortalUrl: 'https://beneficiary.nha.gov.in/',
    isActive: true,
    keywords: ['ayushman bharat', 'health insurance', 'hospital', 'medical card', 'pmjay', 'treatment'],
  },
  {
    schemeId: 'SCHEME_PMKISAN_AGRI_007',
    name: 'Pradhan Mantri Kisan Samman Nidhi (PM-KISAN)',
    nameLocalized: {
      hi: 'पीएम किसान सम्मान निधि',
      bn: 'পিএম কিষাণ সম্মান নিধি',
      ta: 'பிஎம் கிசான் திட்டம்',
      te: 'పీఎం కిసాన్ సమ్మాన్ నిధి',
      mr: 'पीएम किसान सन्मान निधी',
    },
    category: 'AGRICULTURE',
    description: 'Direct income support of 6,000 rupees per year in three equal installments to eligible landholding farmer families.',
    requiredDocuments: [
      { documentId: 'AADHAAR', displayName: 'Aadhaar card', isMandatory: true },
      { documentId: 'LAND_RECORD', displayName: 'Land ownership papers (Khatauni / RoR)', isMandatory: true },
      { documentId: 'BANK_PASSBOOK', displayName: 'Aadhaar-seeded bank account passbook', isMandatory: true },
    ],
    eligibilityCriteria: [
      {
        field: 'landHolding',
        operator: 'exists',
        value: true,
        description: 'Farmer family must own cultivable agricultural land in land records.',
      },
      {
        field: 'isInstitutionalOrTaxpayer',
        operator: 'eq',
        value: false,
        description: 'Applicant must not be an income-tax payer or excluded high-income category.',
      },
    ],
    applicationProcessSummary: 'Register at your nearest Common Service Centre or the PM-KISAN portal using your Aadhaar, land record details, and bank account, and complete e-KYC. Three installments of 2,000 rupees are sent directly to your bank each year.',
    officialPortalUrl: 'https://pmkisan.gov.in/',
    isActive: true,
    keywords: ['pm kisan', 'farmer', 'kisan', 'agriculture', 'crop money', '6000'],
  },
  {
    schemeId: 'SCHEME_MGNREGA_EMPLOYMENT_008',
    name: 'MGNREGA Rural Employment Guarantee (Job Card)',
    nameLocalized: {
      hi: 'मनरेगा रोजगार गारंटी (जॉब कार्ड)',
      bn: 'মনরেগা জব কার্ড প্রকল্প',
      ta: 'மகாத்மா காந்தி ஊரக வேலைவாய்ப்புத் திட்டம்',
      te: 'ఉపాధి హామీ పథకం (జాబ్ కార్డు)',
      mr: 'मनरेगा रोजगार हमी (जॉब कार्ड)',
    },
    category: 'EMPLOYMENT',
    description: 'Guarantees up to 100 days of wage employment per financial year to every rural household whose adult members volunteer to do unskilled manual work.',
    requiredDocuments: [
      { documentId: 'AADHAAR', displayName: 'Aadhaar card of adult household members', isMandatory: true },
      { documentId: 'RESIDENCE_PROOF', displayName: 'Local rural residence proof or ration card', isMandatory: true },
      { documentId: 'PASSPORT_PHOTO', displayName: 'Passport-size photos of adult applicants', isMandatory: true },
      { documentId: 'BANK_PASSBOOK', displayName: 'Bank or post office account passbook', isMandatory: true },
    ],
    eligibilityCriteria: [
      {
        field: 'ruralResident',
        operator: 'eq',
        value: true,
        description: 'Applicant household must reside in a rural Gram Panchayat area.',
      },
      {
        field: 'age',
        operator: 'gte',
        value: 18,
        description: 'Working members must be 18 years of age or older.',
      },
    ],
    applicationProcessSummary: 'Apply at your Gram Panchayat office to get a free MGNREGA Job Card, then submit a written or oral request for work. Wages are credited directly to your bank account within 15 days of work completion.',
    officialPortalUrl: 'https://nrega.nic.in/',
    isActive: true,
    keywords: ['mgnrega', 'nrega', 'job card', 'rural employment', 'work guarantee', 'daily wage'],
  },
  {
    schemeId: 'SCHEME_SCHOLARSHIP_EDU_009',
    name: 'National Scholarship Portal (NSP) Student Scholarships',
    nameLocalized: {
      hi: 'राष्ट्रीय छात्रवृत्ति योजना',
      bn: 'জাতীয় বৃত্তি প্রকল্প',
      ta: 'தேசிய கல்வி உதவித்தொகை திட்டம்',
      te: 'జాతీయ స్కాలర్‌షిప్ పథకం',
      mr: 'राष्ट्रीय शिष्यवृत्ती योजना',
    },
    category: 'EDUCATION',
    description: 'Pre-matric and post-matric financial scholarships for school and college students from economically weaker, SC, ST, OBC, and minority families.',
    requiredDocuments: [
      { documentId: 'AADHAAR', displayName: 'Student Aadhaar card', isMandatory: true },
      { documentId: 'INCOME_CERTIFICATE', displayName: 'Family annual income certificate', isMandatory: true },
      { documentId: 'MARKSHEET', displayName: 'Previous class marksheet and school bonafide certificate', isMandatory: true },
      { documentId: 'BANK_PASSBOOK', displayName: 'Student bank account passbook', isMandatory: true },
      { documentId: 'CASTE_CERTIFICATE', displayName: 'Caste or category certificate (if applicable)', isMandatory: false },
    ],
    eligibilityCriteria: [
      {
        field: 'isEnrolledStudent',
        operator: 'eq',
        value: true,
        description: 'Applicant must be enrolled in a recognized school, college, or institute.',
      },
      {
        field: 'annualIncome',
        operator: 'lte',
        value: 250000,
        description: 'Family annual income must fall within the scholarship scheme ceiling.',
      },
    ],
    applicationProcessSummary: 'Complete OTR registration and submit your scholarship form on the National Scholarship Portal or through a Common Service Centre with your income certificate and school marksheet. Your school verifies the form online before funds are sent to your bank account.',
    officialPortalUrl: 'https://scholarships.gov.in/',
    isActive: true,
    keywords: ['scholarship', 'student', 'education', 'school fee', 'college grant', 'nsp'],
  },
  {
    schemeId: 'SCHEME_MATERNITY_BENEFIT_010',
    name: 'Pradhan Mantri Matru Vandana Yojana (PMMVY)',
    nameLocalized: {
      hi: 'प्रधानमंत्री मातृ वंदना योजना',
      bn: 'প্রধানমন্ত্রী মাতৃ বন্দনা যোজনা',
      ta: 'பிரதமர் மகப்பேறு உதவித் திட்டம்',
      te: 'ప్రధానమంత్రి మాతృ వందన యోజన',
      mr: 'प्रधानमंत्री मातृ वंदना योजना',
    },
    category: 'HEALTH',
    description: 'Cash maternity benefit of 5,000 rupees for pregnant women and lactating mothers to support nutrition and health checkups around childbirth.',
    requiredDocuments: [
      { documentId: 'AADHAAR', displayName: 'Mother Aadhaar card', isMandatory: true },
      { documentId: 'MCP_CARD', displayName: 'Mother and Child Protection (MCP) card from Anganwadi', isMandatory: true },
      { documentId: 'BANK_PASSBOOK', displayName: 'Mother Aadhaar-linked bank or post office passbook', isMandatory: true },
    ],
    eligibilityCriteria: [
      {
        field: 'age',
        operator: 'gte',
        value: 19,
        description: 'Pregnant or lactating woman must be 19 years of age or older.',
      },
      {
        field: 'isPregnantOrLactating',
        operator: 'eq',
        value: true,
        description: 'Applicant must be pregnant or a lactating mother with registered antenatal checkups.',
      },
    ],
    applicationProcessSummary: 'Register your pregnancy at the nearest Anganwadi Centre or government health centre to get an MCP card, and ask the Anganwadi worker to submit your PMMVY form. Installments are paid directly into your bank account.',
    officialPortalUrl: 'https://pmmvy.wcd.gov.in/',
    isActive: true,
    keywords: ['maternity', 'pregnancy', 'pregnant woman', 'pmmvy', 'mother benefit', 'anganwadi'],
  },
];

/**
 * Idempotently seeds all 10 government schemes by upserting on schemeId.
 * @param {object} [options]
 * @param {boolean} [options.manageConnection=true]
 * @returns {Promise<{ upsertedCount: number, matchedCount: number, modifiedCount: number, totalSchemes: number }>}
 */
export async function seedSchemes({ manageConnection = true } = {}) {
  if (manageConnection) {
    await connectDB();
  }

  let upsertedCount = 0;
  let matchedCount = 0;
  let modifiedCount = 0;

  try {
    for (const scheme of SCHEMES_SEED_DATA) {
      const result = await Scheme.updateOne(
        { schemeId: scheme.schemeId },
        { $set: scheme },
        { upsert: true, runValidators: true }
      );
      upsertedCount += result.upsertedCount || 0;
      matchedCount += result.matchedCount || 0;
      modifiedCount += result.modifiedCount || 0;
    }

    const totalSchemes = await Scheme.countDocuments({
      schemeId: { $in: SCHEMES_SEED_DATA.map((s) => s.schemeId) },
    });

    const summary = { upsertedCount, matchedCount, modifiedCount, totalSchemes };
    logger.info('Seeded government schemes successfully', summary);
    return summary;
  } finally {
    if (manageConnection) {
      await disconnectDB();
    }
  }
}

const isCliExecution =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCliExecution) {
  seedSchemes()
    .then(() => {
      process.exit(0);
    })
    .catch((err) => {
      logger.error('Failed to seed schemes', { error: err.message });
      process.exit(1);
    });
}
