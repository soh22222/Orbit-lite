// Tones and output languages offered in the modal.
// The `guide` text is what the model sees; `label` and `hint` are what people see.

const TONES = {
  friendly: {
    label: 'Friendly',
    hint: 'Warm, like a teammate you get along with',
    guide: 'Warm and approachable, like a teammate the reader gets along with. Light and human, never gushing.',
  },
  polite: {
    label: 'Polite',
    hint: 'Respectful, for someone senior or new to you',
    guide: 'Respectful and courteous, suited to someone senior or someone the writer has not worked with much. Not stiff.',
  },
  concise: {
    label: 'Concise',
    hint: 'Shorter and clearer, every fact kept',
    guide: 'As short and clear as possible. Cut filler and hedging, lead with the point or the ask, keep every fact.',
  },
  softer: {
    label: 'Softer',
    hint: 'Gentler, for pushback or bad news',
    guide: 'Gentler, for pushback, bad news or a request that might feel demanding. Acknowledge the reader, keep the substance.',
  },
  direct: {
    label: 'Clear & direct',
    hint: 'Confident and unambiguous, still kind',
    guide: 'Confident and unambiguous without being rude. Make the ask and any deadline impossible to miss.',
  },
};

const LANGUAGES = {
  same: 'Same as my draft',
  en: 'English',
  ko: 'Korean',
  ja: 'Japanese',
  zh: 'Chinese',
  es: 'Spanish',
  de: 'German',
  fr: 'French',
};

const DEFAULT_TONE = 'friendly';
const DEFAULT_LANGUAGE = 'same';

module.exports = { TONES, LANGUAGES, DEFAULT_TONE, DEFAULT_LANGUAGE };
