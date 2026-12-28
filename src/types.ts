export interface GlossaryEntry {
  id: string;
  original: string;
  translation: string;
  notes?: string;
}

export interface Chapter {
  id: string;
  number: number;
  title: string;
  originalText: string;
  sourceLang: 'CN' | 'EN' | 'KR';
  targetLang: 'FR';
  
  // Pipeline stages
  draftText?: string;
  validationNotes?: string;
  translatedText?: string; // final refined prose
  
  status: 'pending' | 'translating' | 'done' | 'failed';
  error?: string;
  createdAt: string;
  translatedAt?: string;

  // Ordre de lecture : `number` peut être décimal (41.1) pour placer un chapitre
  // que la VO a publié en retard. Son numéro VO reste dans `sourceNumber`.
  sourceNumber?: number;
  sourceTitle?: string; // titre VO d'origine, jamais écrasé par la traduction
  raccord?: string;     // comment le début enchaîne sur la fin du chapitre précédent
  // Paragraphes fusionnés ou coupés par la traduction : [index VO, nb VO, nb VF] (src/translation-check.js)
  alignment?: [number, number, number][];
  orderNote?: string;   // pourquoi le chapitre n'est pas à sa place VO
}

export interface WebnovelProject {
  id: string;
  name: string;
  description?: string;
  sourceLang: 'CN' | 'EN' | 'KR';
  targetLang: 'FR';
  glossary: GlossaryEntry[];
  chapters: Chapter[];
  createdAt: string;
}
