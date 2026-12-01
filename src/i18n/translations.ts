import type { CurrencyConfig, EventRule, EventRuleCategory, LanguageCode } from '../types/models';

export const LANGUAGES: { code: LanguageCode; label: string; nativeLabel: string; rtl: boolean }[] = [
  { code: 'en', label: 'English', nativeLabel: 'English', rtl: false },
  { code: 'ur', label: 'Urdu', nativeLabel: 'اردو', rtl: true },
  { code: 'ar', label: 'Arabic', nativeLabel: 'العربية', rtl: true },
  { code: 'es', label: 'Spanish', nativeLabel: 'Español', rtl: false },
  { code: 'fr', label: 'French', nativeLabel: 'Français', rtl: false },
  { code: 'de', label: 'German', nativeLabel: 'Deutsch', rtl: false },
  { code: 'zh', label: 'Chinese', nativeLabel: '中文', rtl: false },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी', rtl: false },
  { code: 'pt', label: 'Portuguese', nativeLabel: 'Português', rtl: false },
];

export type TranslationKeys = {
  brand: string;
  explore: string;
  myTickets: string;
  organize: string;
  tournaments: string;
  admin: string;
  signIn: string;
  profile: string;
  heroTitle: string;
  heroSubtitle: string;
  searchPlaceholder: string;
  allCountries: string;
  allCategories: string;
  featuredEvents: string;
  trendingNow: string;
  upcomingEvents: string;
  bookNow: string;
  freeEntry: string;
  ticketsLeft: string;
  soldOut: string;
  qrScanner: string;
  sellerPortal: string;
  playerHub: string;
  legalHub: string;
  backToMarketplace: string;
  // Event Description sections
  eventOverview: string;
  fullEventInfo: string;
  participatingTeams: string;
  highlightsAttractions: string;
  eventGallery: string;
  ticketPricingInfo: string;
  organizerContact: string;
  shareEvent: string;
  copyLink: string;
  linkCopied: string;
  doorsOpen: string;
  ageRestriction: string;
  allAgesWelcome: string;
  // Event Rules & Policies sections
  eventRulesPolicies: string;
  manageEventRules: string;
  ruleCatRefund: string;
  ruleCatTransfer: string;
  ruleCatAge: string;
  ruleCatEntryQr: string;
  ruleCatProhibited: string;
  acceptRulesCheckbox: string;
  mustAcceptRulesError: string;
  mandatoryRule: string;
  optionalRule: string;
  transferAllowedYes: string;
  transferAllowedNo: string;
  prohibitedItemsLabel: string;
  addRule: string;
  editRule: string;
  deleteRule: string;
  loadDefaultRules: string;
  viewEventRules: string;
  hideEventRules: string;
  ticketRulesHeading: string;
  rulesConfirmedLabel: string;
};

const EN: TranslationKeys = {
  brand: 'Global Ticket Pro',
  explore: 'Explore',
  myTickets: 'My Tickets',
  organize: 'Organize',
  tournaments: 'Tournaments',
  admin: 'Admin',
  signIn: 'Sign In',
  profile: 'Profile',
  heroTitle: 'Live sports, esports, and global stages in one verified pass.',
  heroSubtitle: 'Discover international matches, tournaments, and concerts with multi-currency checkout and cryptographic QR entry.',
  searchPlaceholder: 'Search events, cities, stadiums, or tournaments',
  allCountries: 'All Countries',
  allCategories: 'All Categories',
  featuredEvents: 'Featured Worldwide',
  trendingNow: 'Trending Events',
  upcomingEvents: 'Upcoming Schedule',
  bookNow: 'Get Tickets',
  freeEntry: 'Free Entry',
  ticketsLeft: 'tickets remaining',
  soldOut: 'Sold Out',
  qrScanner: 'Gate Scanner',
  sellerPortal: 'Seller Desk',
  playerHub: 'Player Hub',
  legalHub: 'Legal & Policies',
  backToMarketplace: 'Back to Marketplace',
  eventOverview: 'Event Overview',
  fullEventInfo: 'Full Event Information & Schedule',
  participatingTeams: 'Participating Teams, Players & Lineup',
  highlightsAttractions: 'Event Highlights & Special Attractions',
  eventGallery: 'Venue & Event Gallery',
  ticketPricingInfo: 'Ticket Tiers & Pricing',
  organizerContact: 'Organizer Contact & Support',
  shareEvent: 'Share Event',
  copyLink: 'Copy Link',
  linkCopied: 'Link Copied',
  doorsOpen: 'Doors Open',
  ageRestriction: 'Age Restriction',
  allAgesWelcome: 'All Ages Welcome',
  eventRulesPolicies: 'Event Rules & Policies',
  manageEventRules: 'Manage Event Rules',
  ruleCatRefund: 'Refund & Cancellation',
  ruleCatTransfer: 'Ticket Transfer',
  ruleCatAge: 'Age Restrictions',
  ruleCatEntryQr: 'Entry & QR Verification',
  ruleCatProhibited: 'Prohibited Items & Safety',
  acceptRulesCheckbox: 'I have read and accept all event rules, age restrictions, refund policy, and QR entry terms.',
  mustAcceptRulesError: 'You must accept the event rules and policies before purchasing tickets.',
  mandatoryRule: 'Mandatory',
  optionalRule: 'Advisory',
  transferAllowedYes: 'Official Transfer Allowed',
  transferAllowedNo: 'Non-Transferable',
  prohibitedItemsLabel: 'Prohibited Items',
  addRule: 'Add Rule',
  editRule: 'Edit Rule',
  deleteRule: 'Delete',
  loadDefaultRules: 'Load Default 5-Category Rules',
  viewEventRules: 'View Event Rules & Policies',
  hideEventRules: 'Hide Rules',
  ticketRulesHeading: 'Event Rules & Gate Policies',
  rulesConfirmedLabel: 'Rules Accepted at Purchase',
};

const DICTIONARIES: Record<LanguageCode, Partial<TranslationKeys>> = {
  en: EN,
  ur: {
    explore: 'تلاش کریں',
    myTickets: 'میرے ٹکٹ',
    organize: 'ایونٹ بنائیں',
    tournaments: 'ٹورنامنٹس',
    admin: 'ایڈمن',
    signIn: 'سائن ان',
    profile: 'پروفائل',
    heroTitle: 'عالمی کھیل، ای اسپورٹس اور لائیو شوز ایک محفوظ پاس میں۔',
    heroSubtitle: 'بین الاقوامی میچز، ٹورنامنٹس اور کنسرٹس کے ٹکٹ کثیر کرنسی اور کیو آر تصدیق کے ساتھ بک کریں۔',
    searchPlaceholder: 'ایونٹس، شہر یا اسٹیڈیم تلاش کریں',
    allCountries: 'تمام ممالک',
    allCategories: 'تمام کیٹیگریز',
    featuredEvents: 'نمایاں عالمی ایونٹس',
    trendingNow: 'مقبول ایونٹس',
    upcomingEvents: 'آنے والے ایونٹس',
    bookNow: 'ٹکٹ حاصل کریں',
    freeEntry: 'مفت داخلہ',
    ticketsLeft: 'ٹکٹ باقی',
    soldOut: 'فروخت ہو چکے',
    qrScanner: 'کیو آر اسکینر',
    sellerPortal: 'سیلر پورٹل',
    playerHub: 'پلیئر رجسٹریشن',
    legalHub: 'قواعد و پالیسیاں',
    backToMarketplace: 'مارکیٹ پلیس پر واپس جائیں',
    eventOverview: 'ایونٹ کا خلاصہ',
    fullEventInfo: 'مکمل تفصیلات اور شیڈول',
    participatingTeams: 'شریک ٹیمیں اور کھلاڑی',
    highlightsAttractions: 'خصوصی جھلکیاں اور کشش',
    eventGallery: 'ایونٹ اور مقام کی گیلری',
    ticketPricingInfo: 'ٹکٹ کی اقسام اور قیمتیں',
    organizerContact: 'منتظم سے رابطہ',
    shareEvent: 'ایونٹ شیئر کریں',
    copyLink: 'لنک کاپی کریں',
    linkCopied: 'لنک کاپی ہو گیا',
    doorsOpen: 'دروازے کھلنے کا وقت',
    ageRestriction: 'عمر کی پابندی',
    allAgesWelcome: 'ہر عمر کے لیے کھلا',
    eventRulesPolicies: 'ایونٹ کے قواعد و ضوابط',
    manageEventRules: 'ایونٹ کے قواعد منظم کریں',
    ruleCatRefund: 'ریفنڈ اور منسوخی کی پالیسی',
    ruleCatTransfer: 'ٹکٹ کی منتقلی کے قواعد',
    ruleCatAge: 'عمر کی پابندیاں',
    ruleCatEntryQr: 'داخلہ اور کیو آر تصدیق',
    ruleCatProhibited: 'ممنوعہ اشیاء اور حفاظت',
    acceptRulesCheckbox: 'میں نے اس ایونٹ کے تمام قواعد، عمر کی پابندی، ریفنڈ پالیسی اور کیو آر شرائط پڑھ کر قبول کر لی ہیں۔',
    mustAcceptRulesError: 'ٹکٹ خریدنے سے پہلے ایونٹ کے قواعد و ضوابط قبول کرنا لازمی ہے۔',
    mandatoryRule: 'لازمی',
    optionalRule: 'ہدایت',
    transferAllowedYes: 'منتقلی کی اجازت ہے',
    transferAllowedNo: 'ناقابلِ منتقلی',
    prohibitedItemsLabel: 'ممنوعہ اشیاء',
    addRule: 'قواعد شامل کریں',
    editRule: 'ترمیم کریں',
    deleteRule: 'حذف کریں',
    loadDefaultRules: 'معیاری 5 قواعد لوڈ کریں',
    viewEventRules: 'ایونٹ کے قواعد دیکھیں',
    hideEventRules: 'قواعد چھپائیں',
    ticketRulesHeading: 'ٹکٹ اور گیٹ کے قواعد و ضوابط',
    rulesConfirmedLabel: 'خریداری پر قواعد قبول کیے گئے',
  },
  ar: {
    explore: 'استكشاف',
    myTickets: 'تذاكري',
    organize: 'تنظيم',
    tournaments: 'البطولات',
    admin: 'الإدارة',
    signIn: 'تسجيل الدخول',
    profile: 'الملف الشخصي',
    heroTitle: 'الرياضة العالمية والرياضات الإلكترونية والعروض الحية في تذكرة موثقة واحدة.',
    heroSubtitle: 'احجز تذاكر المباريات والبطولات والحفلات الدولية بعملات متعددة ورمز QR مشفر.',
    searchPlaceholder: 'ابحث عن الفعاليات أو المدن أو الملاعب',
    allCountries: 'كل الدول',
    allCategories: 'كل الفئات',
    featuredEvents: 'فعاليات عالمية مميزة',
    trendingNow: 'الأكثر رواجاً',
    upcomingEvents: 'الجدول القادم',
    bookNow: 'احصل على التذاكر',
    freeEntry: 'دخول مجاني',
    ticketsLeft: 'تذكرة متبقية',
    soldOut: 'نفدت التذاكر',
    qrScanner: 'ماسح البوابة',
    sellerPortal: 'بوابة البائع',
    playerHub: 'تسجيل اللاعبين',
    legalHub: 'الشروط والسياسات',
    backToMarketplace: 'العودة إلى المتجر',
    eventOverview: 'نظرة عامة على الفعالية',
    fullEventInfo: 'المعلومات الكاملة والجدول الزمني',
    participatingTeams: 'الفرق واللاعبون المشاركون',
    highlightsAttractions: 'أبرز الفعاليات ومناطق الجذب',
    eventGallery: 'معرض صور الفعالية والمكان',
    ticketPricingInfo: 'فئات التذاكر والأسعار',
    organizerContact: 'معلومات التواصل مع المنظم',
    shareEvent: 'مشاركة الفعالية',
    copyLink: 'نسخ الرابط',
    linkCopied: 'تم نسخ الرابط',
    doorsOpen: 'فتح الأبواب',
    ageRestriction: 'قيود العمر',
    allAgesWelcome: 'مرحب بجميع الأعمار',
    eventRulesPolicies: 'قواعد وسياسات الفعالية',
    manageEventRules: 'إدارة قواعد الفعالية',
    ruleCatRefund: 'سياسة الاسترداد والإلغاء',
    ruleCatTransfer: 'قواعد نقل التذاكر',
    ruleCatAge: 'قيود العمر',
    ruleCatEntryQr: 'قواعد الدخول والتحقق عبر QR',
    ruleCatProhibited: 'الممنوعات وقواعد السلامة',
    acceptRulesCheckbox: 'لقد قرأت وأوافق على جميع قواعد الفعالية وقيود العمر وسياسة الاسترداد وشروط رمز QR.',
    mustAcceptRulesError: 'يجب قبول قواعد وسياسات الفعالية قبل شراء التذاكر.',
    mandatoryRule: 'إلزامي',
    optionalRule: 'إرشادي',
    transferAllowedYes: 'مسموح بنقل التذكرة',
    transferAllowedNo: 'غير قابلة للنقل',
    prohibitedItemsLabel: 'المواد المحظورة',
    addRule: 'إضافة قاعدة',
    editRule: 'تعديل القاعدة',
    deleteRule: 'حذف',
    loadDefaultRules: 'تحميل القواعد الافتراضية الخمس',
    viewEventRules: 'عرض قواعد وسياسات الفعالية',
    hideEventRules: 'إخفاء القواعد',
    ticketRulesHeading: 'قواعد الفعالية وسياسات البوابة',
    rulesConfirmedLabel: 'تم قبول القواعد عند الشراء',
  },
  es: {
    explore: 'Explorar',
    myTickets: 'Mis Entradas',
    organize: 'Organizar',
    tournaments: 'Torneos',
    admin: 'Admin',
    signIn: 'Iniciar sesión',
    profile: 'Perfil',
    heroTitle: 'Deportes en vivo, esports y escenarios globales en un pase verificado.',
    heroSubtitle: 'Reserva partidos internacionales, torneos y conciertos con pago multimoneda y entrada QR verificada.',
    searchPlaceholder: 'Buscar eventos, ciudades o estadios',
    allCountries: 'Todos los países',
    allCategories: 'Todas las categorías',
    featuredEvents: 'Destacados Mundiales',
    trendingNow: 'Tendencias',
    upcomingEvents: 'Próximos Eventos',
    bookNow: 'Comprar Entradas',
    freeEntry: 'Entrada Gratis',
    ticketsLeft: 'entradas disponibles',
    soldOut: 'Agotado',
    qrScanner: 'Escáner de Puerta',
    sellerPortal: 'Portal de Vendedor',
    playerHub: 'Registro de Jugadores',
    legalHub: 'Legal y Políticas',
    backToMarketplace: 'Volver al Marketplace',
    eventOverview: 'Resumen del Evento',
    fullEventInfo: 'Información Completa y Horarios',
    participatingTeams: 'Equipos y Jugadores Participantes',
    highlightsAttractions: 'Lo Más Destacado y Atracciones',
    eventGallery: 'Galería del Evento y Recinto',
    ticketPricingInfo: 'Tipos de Entradas y Precios',
    organizerContact: 'Contacto del Organizador',
    shareEvent: 'Compartir Evento',
    copyLink: 'Copiar Enlace',
    linkCopied: 'Enlace Copiado',
    doorsOpen: 'Apertura de Puertas',
    ageRestriction: 'Restricción de Edad',
    allAgesWelcome: 'Apto para Todas las Edades',
    eventRulesPolicies: 'Reglas y Políticas del Evento',
    manageEventRules: 'Gestionar Reglas',
    ruleCatRefund: 'Reembolso y Cancelación',
    ruleCatTransfer: 'Transferencia de Entradas',
    ruleCatAge: 'Restricciones de Edad',
    ruleCatEntryQr: 'Entrada y Verificación QR',
    ruleCatProhibited: 'Artículos Prohibidos y Seguridad',
    acceptRulesCheckbox: 'He leído y acepto todas las reglas del evento, restricciones de edad, política de reembolso y términos de entrada QR.',
    mustAcceptRulesError: 'Debes aceptar las reglas y políticas del evento antes de comprar entradas.',
    mandatoryRule: 'Obligatorio',
    optionalRule: 'Recomendación',
    transferAllowedYes: 'Transferencia Oficial Permitida',
    transferAllowedNo: 'No Transferible',
    prohibitedItemsLabel: 'Artículos Prohibidos',
    addRule: 'Agregar Regla',
    editRule: 'Editar Regla',
    deleteRule: 'Eliminar',
    loadDefaultRules: 'Cargar Reglas Predeterminadas',
    viewEventRules: 'Ver Reglas y Políticas',
    hideEventRules: 'Ocultar Reglas',
    ticketRulesHeading: 'Reglas del Evento y Acceso',
    rulesConfirmedLabel: 'Reglas Aceptadas en Compra',
  },
  fr: {
    explore: 'Explorer',
    myTickets: 'Mes Billets',
    organize: 'Organiser',
    tournaments: 'Tournois',
    admin: 'Admin',
    signIn: 'Connexion',
    profile: 'Profil',
    heroTitle: 'Sports en direct, esports et scènes mondiales dans un passe vérifié.',
    heroSubtitle: 'Réservez des matchs, tournois et concerts internationaux avec paiement multidevise et QR sécurisé.',
    searchPlaceholder: 'Rechercher événements, villes ou stades',
    allCountries: 'Tous les pays',
    allCategories: 'Toutes les catégories',
    featuredEvents: 'À la une',
    trendingNow: 'Tendances',
    upcomingEvents: 'Prochains événements',
    bookNow: 'Réserver',
    freeEntry: 'Entrée Gratuite',
    ticketsLeft: 'billets restants',
    soldOut: 'Complet',
    qrScanner: 'Scanner d’Entrée',
    sellerPortal: 'Guichet Vendeur',
    playerHub: 'Espace Joueurs',
    legalHub: 'Mentions Légales',
    backToMarketplace: 'Retour au Marketplace',
    eventOverview: 'Présentation de l’Événement',
    fullEventInfo: 'Informations Complètes et Programme',
    participatingTeams: 'Équipes et Joueurs Participants',
    highlightsAttractions: 'Points Forts et Attractions',
    eventGallery: 'Galerie Photos',
    ticketPricingInfo: 'Catégories de Billets et Tarifs',
    organizerContact: 'Contact de l’Organisateur',
    shareEvent: 'Partager l’Événement',
    copyLink: 'Copier le Lien',
    linkCopied: 'Lien Copié',
    doorsOpen: 'Ouverture des Portes',
    ageRestriction: 'Limite d’Âge',
    allAgesWelcome: 'Tout Public',
    eventRulesPolicies: 'Règlement et Politiques',
    manageEventRules: 'Gérer le Règlement',
    ruleCatRefund: 'Remboursement et Annulation',
    ruleCatTransfer: 'Transfert de Billets',
    ruleCatAge: 'Restrictions d’Âge',
    ruleCatEntryQr: 'Entrée et Vérification QR',
    ruleCatProhibited: 'Objets Interdits et Sécurité',
    acceptRulesCheckbox: 'J’ai lu et j’accepte toutes les règles de l’événement, la limite d’âge, la politique de remboursement et le contrôle QR.',
    mustAcceptRulesError: 'Vous devez accepter les règles de l’événement avant d’acheter des billets.',
    mandatoryRule: 'Obligatoire',
    optionalRule: 'Conseil',
    transferAllowedYes: 'Transfert Autorisé',
    transferAllowedNo: 'Non Transférable',
    prohibitedItemsLabel: 'Objets Interdits',
    addRule: 'Ajouter une Règle',
    editRule: 'Modifier',
    deleteRule: 'Supprimer',
    loadDefaultRules: 'Charger les 5 Règles Standard',
    viewEventRules: 'Voir le Règlement',
    hideEventRules: 'Masquer le Règlement',
    ticketRulesHeading: 'Règles de l’Événement et Accès',
    rulesConfirmedLabel: 'Règlement Accepté',
  },
  de: {
    explore: 'Entdecken',
    myTickets: 'Meine Tickets',
    organize: 'Veranstalten',
    tournaments: 'Turniere',
    admin: 'Admin',
    signIn: 'Anmelden',
    profile: 'Profil',
    heroTitle: 'Live-Sport, Esports und globale Bühnen in einem verifizierten Pass.',
    heroSubtitle: 'Buchen Sie internationale Spiele, Turniere und Konzerte mit Mehrwährungs-Checkout und QR-Einlass.',
    searchPlaceholder: 'Events, Städte oder Stadien suchen',
    allCountries: 'Alle Länder',
    allCategories: 'Alle Kategorien',
    featuredEvents: 'Weltweite Highlights',
    trendingNow: 'Im Trend',
    upcomingEvents: 'Kommende Events',
    bookNow: 'Tickets sichern',
    freeEntry: 'Freier Eintritt',
    ticketsLeft: 'Tickets verfügbar',
    soldOut: 'Ausverkauft',
    qrScanner: 'Einlass-Scanner',
    sellerPortal: 'Verkäufer-Desk',
    playerHub: 'Spieler-Hub',
    legalHub: 'Rechtliches',
    backToMarketplace: 'Zurück zum Marktplatz',
    eventOverview: 'Event-Überblick',
    fullEventInfo: 'Vollständige Event-Informationen',
    participatingTeams: 'Teilnehmende Teams & Spieler',
    highlightsAttractions: 'Highlights & Attraktionen',
    eventGallery: 'Event- & Venue-Galerie',
    ticketPricingInfo: 'Ticketkategorien & Preise',
    organizerContact: 'Veranstalter-Kontakt',
    shareEvent: 'Event teilen',
    copyLink: 'Link kopieren',
    linkCopied: 'Link kopiert',
    doorsOpen: 'Einlass ab',
    ageRestriction: 'Altersbeschränkung',
    allAgesWelcome: 'Alle Altersgruppen',
    eventRulesPolicies: 'Event-Regeln & Richtlinien',
    manageEventRules: 'Regeln verwalten',
    ruleCatRefund: 'Rückerstattung & Stornierung',
    ruleCatTransfer: 'Ticket-Übertragung',
    ruleCatAge: 'Altersbeschränkungen',
    ruleCatEntryQr: 'Einlass & QR-Prüfung',
    ruleCatProhibited: 'Verbotene Gegenstände & Sicherheit',
    acceptRulesCheckbox: 'Ich habe alle Event-Regeln, Altersbeschränkungen, Stornierungsbedingungen und QR-Einlassregeln gelesen und akzeptiert.',
    mustAcceptRulesError: 'Bitte akzeptieren Sie vor dem Kauf die Event-Regeln und Richtlinien.',
    mandatoryRule: 'Verpflichtend',
    optionalRule: 'Hinweis',
    transferAllowedYes: 'Übertragung erlaubt',
    transferAllowedNo: 'Nicht übertragbar',
    prohibitedItemsLabel: 'Verbotene Gegenstände',
    addRule: 'Regel hinzufügen',
    editRule: 'Bearbeiten',
    deleteRule: 'Löschen',
    loadDefaultRules: 'Standardregeln laden',
    viewEventRules: 'Event-Regeln anzeigen',
    hideEventRules: 'Regeln ausblenden',
    ticketRulesHeading: 'Event-Regeln & Einlassbedingungen',
    rulesConfirmedLabel: 'Regeln beim Kauf akzeptiert',
  },
  zh: {
    explore: '探索',
    myTickets: '我的门票',
    organize: '创建活动',
    tournaments: '赛事',
    admin: '管理后台',
    signIn: '登录',
    profile: '个人中心',
    heroTitle: '全球体育、电竞与现场演出，一码通行验证。',
    heroSubtitle: '支持多币种结算与加密二维码入场的国际赛事与演出票务平台。',
    searchPlaceholder: '搜索活动、城市、场馆或赛事',
    allCountries: '所有国家/地区',
    allCategories: '全部分类',
    featuredEvents: '全球精选',
    trendingNow: '热门活动',
    upcomingEvents: '即将开始',
    bookNow: '立即购票',
    freeEntry: '免费入场',
    ticketsLeft: '余票',
    soldOut: '已售罄',
    qrScanner: '检票扫码器',
    sellerPortal: '售票台',
    playerHub: '选手报名',
    legalHub: '法律与政策',
    backToMarketplace: '返回票务市场',
    eventOverview: '活动概览',
    fullEventInfo: '完整活动信息与日程',
    participatingTeams: '参赛队伍与选手阵容',
    highlightsAttractions: '活动亮点与特别体验',
    eventGallery: '场馆与活动图集',
    ticketPricingInfo: '票档与价格说明',
    organizerContact: '主办方联系方式',
    shareEvent: '分享活动',
    copyLink: '复制链接',
    linkCopied: '已复制链接',
    doorsOpen: '入场时间',
    ageRestriction: '年龄限制',
    allAgesWelcome: '全年龄开放',
    eventRulesPolicies: '活动规则与政策',
    manageEventRules: '管理活动规则',
    ruleCatRefund: '退款与取消政策',
    ruleCatTransfer: '门票转让规则',
    ruleCatAge: '年龄限制',
    ruleCatEntryQr: '入场与二维码核验',
    ruleCatProhibited: '违禁物品与安全须知',
    acceptRulesCheckbox: '我已阅读并同意本活动的全部规则、年龄限制、退款政策及二维码入场条款。',
    mustAcceptRulesError: '购票前必须先同意活动规则与政策。',
    mandatoryRule: '强制',
    optionalRule: '提示',
    transferAllowedYes: '允许官方转赠',
    transferAllowedNo: '不可转让',
    prohibitedItemsLabel: '禁止携带物品',
    addRule: '添加规则',
    editRule: '编辑规则',
    deleteRule: '删除',
    loadDefaultRules: '加载默认五类规则',
    viewEventRules: '查看活动规则与政策',
    hideEventRules: '收起规则',
    ticketRulesHeading: '活动规则与入场须知',
    rulesConfirmedLabel: '购票时已确认同意规则',
  },
  hi: {
    explore: 'खोजें',
    myTickets: 'मेरे टिकट',
    organize: 'आयोजन करें',
    tournaments: 'टूर्नामेंट',
    admin: 'एडमिन',
    signIn: 'साइन इन',
    profile: 'प्रोफ़ाइल',
    heroTitle: 'लाइव स्पोर्ट्स, ई-स्पोर्ट्स और वैश्विक शो एक सत्यापित पास में।',
    heroSubtitle: 'मल्टी-करेंसी पेमेंट और सुरक्षित QR एंट्री के साथ अंतर्राष्ट्रीय मैच और कॉन्सर्ट बुक करें।',
    searchPlaceholder: 'इवेंट, शहर या स्टेडियम खोजें',
    allCountries: 'सभी देश',
    allCategories: 'सभी श्रेणियां',
    featuredEvents: 'प्रमुख अंतर्राष्ट्रीय इवेंट',
    trendingNow: 'ट्रेंडिंग',
    upcomingEvents: 'आगामी कार्यक्रम',
    bookNow: 'टिकट बुक करें',
    freeEntry: 'निःशुल्क प्रवेश',
    ticketsLeft: 'टिकट शेष',
    soldOut: 'सोल्ड आउट',
    qrScanner: 'गेट स्कैनर',
    sellerPortal: 'सेलर डेस्क',
    playerHub: 'प्लेयर हब',
    legalHub: 'नियम और नीतियां',
    backToMarketplace: 'मार्केटप्लेस पर लौटें',
    eventOverview: 'इवेंट अवलोकन',
    fullEventInfo: 'पूर्ण इवेंट विवरण और समय-सारणी',
    participatingTeams: 'भाग लेने वाली टीमें और खिलाड़ी',
    highlightsAttractions: 'इवेंट हाइलाइट्स और विशेष आकर्षण',
    eventGallery: 'इवेंट और वेन्यू गैलरी',
    ticketPricingInfo: 'टिकट श्रेणी और मूल्य',
    organizerContact: 'आयोजक संपर्क विवरण',
    shareEvent: 'इवेंट साझा करें',
    copyLink: 'लिंक कॉपी करें',
    linkCopied: 'लिंक कॉपी किया गया',
    doorsOpen: 'प्रवेश द्वार खुलने का समय',
    ageRestriction: 'आयु प्रतिबंध',
    allAgesWelcome: 'सभी आयु वर्गों के लिए खुला',
    eventRulesPolicies: 'इवेंट नियम और नीतियां',
    manageEventRules: 'इवेंट नियम प्रबंधित करें',
    ruleCatRefund: 'रिफंड और रद्दीकरण नीति',
    ruleCatTransfer: 'टिकट ट्रांसफर नियम',
    ruleCatAge: 'आयु सीमा',
    ruleCatEntryQr: 'प्रवेश और QR सत्यापन',
    ruleCatProhibited: 'प्रतिबंधित वस्तुएं और सुरक्षा',
    acceptRulesCheckbox: 'मैंने सभी इवेंट नियम, आयु प्रतिबंध, रिफंड नीति और QR प्रवेश शर्तें पढ़ी और स्वीकार की हैं।',
    mustAcceptRulesError: 'टिकट खरीदने से पहले आपको इवेंट नियम और नीतियां स्वीकार करनी होंगी।',
    mandatoryRule: 'अनिवार्य',
    optionalRule: 'सलाह',
    transferAllowedYes: 'ट्रांसफर की अनुमति है',
    transferAllowedNo: 'गैर-हस्तांतरणीय',
    prohibitedItemsLabel: 'प्रतिबंधित वस्तुएं',
    addRule: 'नियम जोड़ें',
    editRule: 'संपादित करें',
    deleteRule: 'हटाएं',
    loadDefaultRules: 'डिफ़ॉल्ट 5 नियम लोड करें',
    viewEventRules: 'इवेंट नियम और नीतियां देखें',
    hideEventRules: 'नियम छिपाएं',
    ticketRulesHeading: 'इवेंट नियम और प्रवेश नीति',
    rulesConfirmedLabel: 'खरीद पर नियम स्वीकृत',
  },
  pt: {
    explore: 'Explorar',
    myTickets: 'Meus Ingressos',
    organize: 'Organizar',
    tournaments: 'Torneios',
    admin: 'Admin',
    signIn: 'Entrar',
    profile: 'Perfil',
    heroTitle: 'Esportes ao vivo, esports e palcos globais em um passe verificado.',
    heroSubtitle: 'Reserve jogos internacionais, torneios e shows com pagamento multimoeda e entrada QR verificada.',
    searchPlaceholder: 'Buscar eventos, cidades ou estádios',
    allCountries: 'Todos os países',
    allCategories: 'Todas as categorias',
    featuredEvents: 'Destaques Globais',
    trendingNow: 'Em Alta',
    upcomingEvents: 'Próximos Eventos',
    bookNow: 'Comprar Ingressos',
    freeEntry: 'Entrada Gratuita',
    ticketsLeft: 'ingressos restantes',
    soldOut: 'Esgotado',
    qrScanner: 'Scanner de Portaria',
    sellerPortal: 'Balcão do Vendedor',
    playerHub: 'Central do Jogador',
    legalHub: 'Termos e Políticas',
    backToMarketplace: 'Voltar ao Marketplace',
    eventOverview: 'Visão Geral do Evento',
    fullEventInfo: 'Informações Completas e Programação',
    participatingTeams: 'Equipes e Jogadores Participantes',
    highlightsAttractions: 'Destaques e Atrações Especiais',
    eventGallery: 'Galeria do Evento e Local',
    ticketPricingInfo: 'Tipos de Ingressos e Preços',
    organizerContact: 'Contato do Organizador',
    shareEvent: 'Compartilhar Evento',
    copyLink: 'Copiar Link',
    linkCopied: 'Link Copiado',
    doorsOpen: 'Abertura dos Portões',
    ageRestriction: 'Restrição de Idade',
    allAgesWelcome: 'Todas as Idades',
    eventRulesPolicies: 'Regras e Políticas do Evento',
    manageEventRules: 'Gerenciar Regras',
    ruleCatRefund: 'Reembolso e Cancelamento',
    ruleCatTransfer: 'Transferência de Ingressos',
    ruleCatAge: 'Restrições de Idade',
    ruleCatEntryQr: 'Entrada e Verificação QR',
    ruleCatProhibited: 'Itens Proibidos e Segurança',
    acceptRulesCheckbox: 'Li e aceito todas as regras do evento, restrições de idade, política de reembolso e termos de entrada QR.',
    mustAcceptRulesError: 'Você deve aceitar as regras e políticas do evento antes de comprar ingressos.',
    mandatoryRule: 'Obrigatório',
    optionalRule: 'Orientação',
    transferAllowedYes: 'Transferência Permitida',
    transferAllowedNo: 'Intransferível',
    prohibitedItemsLabel: 'Itens Proibidos',
    addRule: 'Adicionar Regra',
    editRule: 'Editar Regra',
    deleteRule: 'Excluir',
    loadDefaultRules: 'Carregar 5 Regras Padrão',
    viewEventRules: 'Ver Regras e Políticas',
    hideEventRules: 'Ocultar Regras',
    ticketRulesHeading: 'Regras do Evento e Portaria',
    rulesConfirmedLabel: 'Regras Aceitas na Compra',
  },
};

export function t(lang: LanguageCode, key: keyof TranslationKeys): string {
  return DICTIONARIES[lang]?.[key] || EN[key];
}

export function isRtlLanguage(lang: LanguageCode): boolean {
  return lang === 'ur' || lang === 'ar';
}

export function getRuleCategoryLabel(category: EventRuleCategory, lang: LanguageCode): string {
  switch (category) {
    case 'refund_cancellation':
      return t(lang, 'ruleCatRefund');
    case 'ticket_transfer':
      return t(lang, 'ruleCatTransfer');
    case 'age_restriction':
      return t(lang, 'ruleCatAge');
    case 'entry_qr':
      return t(lang, 'ruleCatEntryQr');
    case 'prohibited_safety':
      return t(lang, 'ruleCatProhibited');
  }
}

const RULE_TEMPLATES: Record<string, Partial<Record<LanguageCode, { title: string; description: string }>>> = {
  tpl_refund_flexible: {
    en: {
      title: 'Flexible Refund & Cancellation Policy',
      description: 'Full refund available up to 48 hours before event start. If cancelled by organizer, 100% automatic refund or rescheduled pass applies.',
    },
    ur: {
      title: 'لچکدار ریفنڈ اور منسوخی پالیسی',
      description: 'ایونٹ شروع ہونے سے 48 گھنٹے پہلے تک مکمل ریفنڈ دستیاب ہے۔ منتظم کی جانب سے منسوخی پر 100% رقم واپس کی جائے گی۔',
    },
    ar: {
      title: 'سياسة الاسترداد والإلغاء المرنة',
      description: 'يتوفر استرداد كامل حتى 48 ساعة قبل بدء الفعالية. في حال إلغاء المنظم يتم رد المبلغ بالكامل تلقائياً.',
    },
    es: {
      title: 'Política Flexible de Reembolso y Cancelación',
      description: 'Reembolso completo hasta 48 horas antes del evento. Si el organizador cancela, se aplica reembolso total automático.',
    },
    fr: {
      title: 'Politique de Remboursement Flexible',
      description: 'Remboursement intégral jusqu’à 48 h avant l’événement. Remboursement à 100 % en cas d’annulation par l’organisateur.',
    },
    de: {
      title: 'Flexible Erstattungs- & Stornierungsrichtlinie',
      description: 'Volle Rückerstattung bis 48 Stunden vor Veranstaltungsbeginn. Bei Absage durch den Veranstalter 100 % Erstattung.',
    },
    zh: {
      title: '灵活退款与取消政策',
      description: '活动开始前 48 小时内可申请全额退款；若主办方取消活动，将自动 100% 全额退票。',
    },
    hi: {
      title: 'लचीली रिफंड और रद्दीकरण नीति',
      description: 'इवेंट शुरू होने से 48 घंटे पहले तक पूर्ण रिफंड उपलब्ध है। आयोजक द्वारा रद्द करने पर 100% स्वचालित रिफंड मिलेगा।',
    },
    pt: {
      title: 'Política Flexível de Reembolso',
      description: 'Reembolso integral até 48 horas antes do início. Em caso de cancelamento pelo organizador, reembolso automático de 100%.',
    },
  },
  tpl_refund_moderate: {
    en: {
      title: 'Moderate Refund & Rescheduling Policy',
      description: 'Refund requests accepted up to 7 days before event date. Within 7 days, tickets remain valid for rescheduled dates or official face-value transfer.',
    },
    ur: {
      title: 'معتدل ریفنڈ اور ری شیڈولنگ پالیسی',
      description: 'ایونٹ سے 7 دن پہلے تک ریفنڈ کی درخواستیں قبول کی جائیں گی۔ اس کے بعد ٹکٹ نئی تاریخ کے لیے کارآمد رہیں گے۔',
    },
    ar: {
      title: 'سياسة الاسترداد المعتدلة وإعادة الجدولة',
      description: 'تُقبل طلبات الاسترداد قبل 7 أيام من موعد الفعالية. بعد ذلك تبقى التذاكر صالحة للمواعيد المعاد جدولتها.',
    },
    es: {
      title: 'Política Moderada de Reembolso',
      description: 'Reembolsos aceptados hasta 7 días antes del evento. Después de ese plazo solo aplica transferencia oficial o reprogramación.',
    },
    fr: {
      title: 'Politique de Remboursement Modérée',
      description: 'Remboursements acceptés jusqu’à 7 jours avant l’événement. Passé ce délai, billet valable en cas de report.',
    },
    de: {
      title: 'Moderate Erstattungsrichtlinie',
      description: 'Erstattungsanträge bis 7 Tage vor dem Event möglich. Danach gültig für Ersatztermine oder offizielle Übertragung.',
    },
    zh: {
      title: '适中退款与改期政策',
      description: '活动日期前 7 天以上可申请退款；7 天内仅支持官方改期或按规定转让。',
    },
    hi: {
      title: 'मध्यम रिफंड और पुनर्निर्धारण नीति',
      description: 'इवेंट तिथि से 7 दिन पहले तक रिफंड अनुरोध स्वीकार किए जाते हैं। उसके बाद टिकट नई तिथि के लिए मान्य रहेंगे।',
    },
    pt: {
      title: 'Política Moderada de Reembolso',
      description: 'Reembolsos aceitos até 7 dias antes do evento. Após o prazo, os ingressos permanecem válidos para datas remarcadas.',
    },
  },
  tpl_refund_strict: {
    en: {
      title: 'Strict Refund Policy',
      description: 'All sales are final except in case of full event cancellation by the organizer, in which case face value is refunded within 7 business days.',
    },
    ur: {
      title: 'سخت ریفنڈ پالیسی',
      description: 'تمام فروخت حتمی ہے، سوائے ایونٹ کی مکمل منسوخی کے جس صورت میں اصل قیمت 7 کاروباری دنوں میں واپس کی جائے گی۔',
    },
    ar: {
      title: 'سياسة استرداد صارمة',
      description: 'جميع المبيعات نهائية باستثناء الإلغاء الكامل للفعالية، حيث يتم رد القيمة الاسمية خلال 7 أيام عمل.',
    },
    es: {
      title: 'Política Estricta de Reembolso',
      description: 'Todas las ventas son definitivas salvo cancelación total del evento por parte del organizador.',
    },
    fr: {
      title: 'Politique de Remboursement Stricte',
      description: 'Ventes définitives sauf annulation complète de l’événement par l’organisateur.',
    },
    de: {
      title: 'Strenge Erstattungsrichtlinie',
      description: 'Alle Verkäufe sind endgültig, außer bei vollständiger Absage durch den Veranstalter.',
    },
    zh: {
      title: '严格退款政策',
      description: '除主办方完全取消活动外，门票一经售出概不退换。',
    },
    hi: {
      title: 'सख्त रिफंड नीति',
      description: 'आयोजक द्वारा इवेंट पूर्णतः रद्द करने के अलावा सभी टिकट बिक्री अंतिम हैं।',
    },
    pt: {
      title: 'Política Estrita de Reembolso',
      description: 'Todas as vendas são finais, exceto em caso de cancelamento total do evento pelo organizador.',
    },
  },
  tpl_transfer_standard: {
    en: {
      title: 'Ticket Transfer & Anti-Scalping Rules',
      description: 'Official attendee name transfer is permitted up to 24 hours prior to doors opening. Resale above face value or unauthorized QR duplication voids entry.',
    },
    ur: {
      title: 'ٹکٹ منتقلی اور بلیک مارکیٹنگ کی ممانعت',
      description: 'ایونٹ سے 24 گھنٹے پہلے تک نام کی منتقلی کی اجازت ہے۔ اصل قیمت سے زیادہ فروخت یا جعلی کاپی پر داخلہ منسوخ ہوگا۔',
    },
    ar: {
      title: 'قواعد نقل التذاكر ومكافحة السوق السوداء',
      description: 'يُسمح بنقل اسم الحامل قبل 24 ساعة من فتح الأبواب. يُمنع إعادة البيع بأعلى من السعر الرسمي أو نسخ رمز QR.',
    },
    es: {
      title: 'Transferencia de Entradas y Antireventa',
      description: 'Transferencia oficial permitida hasta 24 horas antes de la apertura. La reventa con sobreprecio anula la entrada.',
    },
    fr: {
      title: 'Transfert de Billet & Anti-Spéculation',
      description: 'Transfert nominatif autorisé jusqu’à 24 h avant l’ouverture des portes. Toute revente illicite annule le billet.',
    },
    de: {
      title: 'Ticketübertragung & Schwarzmarktverbot',
      description: 'Offizielle Namensübertragung bis 24 Stunden vor Einlass erlaubt. Weiterverkauf über Nennwert führt zum Ausschluss.',
    },
    zh: {
      title: '门票转让与反黄牛规定',
      description: '开场前 24 小时可进行官方实名转赠；禁止加价倒卖或复制二维码，违者门票作废。',
    },
    hi: {
      title: 'टिकट ट्रांसफर और कालाबाजारी रोकथाम नियम',
      description: 'प्रवेश खुलने से 24 घंटे पहले तक आधिकारिक ट्रांसफर की अनुमति है। अधिक कीमत पर पुनर्विक्रय या नकली QR अमान्य होगा।',
    },
    pt: {
      title: 'Transferência de Ingresso e Combate ao Cambismo',
      description: 'Transferência oficial permitida até 24 horas antes dos portões abrirem. Revenda acima do valor nominal anula o ingresso.',
    },
  },
  tpl_age_general: {
    en: {
      title: 'Age Restrictions & Gate Identification',
      description: 'Attendees under 14 must be accompanied by an adult ticket holder (18+). Valid government-issued photo ID is required for VIP, Backstage, and Player check-in.',
    },
    ur: {
      title: 'عمر کی حد اور شناختی کارڈ کی شرط',
      description: '14 سال سے کم عمر افراد کے ساتھ 18+ بالغ کا ہونا ضروری ہے۔ وی آئی پی اور پلیئر چیک ان کے لیے اصل شناختی کارڈ لازمی ہے۔',
    },
    ar: {
      title: 'قيود العمر وإثبات الهوية',
      description: 'يجب مرافقة شخص بالغ (18+) لمن هم دون 14 عاماً. الهوية الرسمية مطلوبة لدخول كبار الشخصيات واللاعبين.',
    },
    es: {
      title: 'Restricciones de Edad e Identificación',
      description: 'Menores de 14 años deben asistir con un adulto (18+). Se exige documento oficial con foto para VIP y jugadores.',
    },
    fr: {
      title: 'Conditions d’Âge et Pièce d’Identité',
      description: 'Les moins de 14 ans doivent être accompagnés d’un adulte (18+). Pièce d’identité requise pour les accès VIP et joueurs.',
    },
    de: {
      title: 'Altersbeschränkung & Ausweispflicht',
      description: 'Unter 14-Jährige nur in Begleitung eines Erwachsenen (18+). Gültiger Lichtbildausweis für VIP und Spieler erforderlich.',
    },
    zh: {
      title: '年龄限制与实名核验',
      description: '14 岁以下观众须由 18 岁以上成人陪同入场；VIP、后台及参赛选手须出示有效身份证件。',
    },
    hi: {
      title: 'आयु प्रतिबंध और पहचान पत्र',
      description: '14 वर्ष से कम उम्र के दर्शकों के साथ 18+ वयस्क होना आवश्यक है। VIP व खिलाड़ी प्रवेश के लिए वैध फोटो ID अनिवार्य है।',
    },
    pt: {
      title: 'Restrições de Idade e Identificação',
      description: 'Menores de 14 anos devem estar acompanhados por adulto (18+). Documento oficial com foto exigido para VIP e jogadores.',
    },
  },
  tpl_entry_qr: {
    en: {
      title: 'Gate Entry & Single-Use QR Verification',
      description: 'Doors open 90 minutes before start time. Each HMAC-signed QR pass permits single admission only and automatically marks as USED upon scan—no re-entry.',
    },
    ur: {
      title: 'گیٹ داخلہ اور سنگل یوز کیو آر تصدیق',
      description: 'دروازے شروع ہونے سے 90 منٹ پہلے کھلیں گے۔ ہر کیو آر پاس صرف ایک بار داخلے کے لیے ہے اور اسکین ہوتے ہی USED ہو جائے گا۔',
    },
    ar: {
      title: 'الدخول والتحقق من رمز QR لمرة واحدة',
      description: 'تُفتح الأبواب قبل 90 دقيقة من البداية. كل رمز QR المشفر صالح لدخول واحد فقط ويصبح مستخدماً فور مسحه.',
    },
    es: {
      title: 'Acceso y Verificación QR de Un Solo Uso',
      description: 'Puertas abiertas 90 minutos antes. Cada código QR firmado admite un único ingreso y queda marcado como USADO tras el escaneo.',
    },
    fr: {
      title: 'Contrôle d’Entrée & QR à Usage Unique',
      description: 'Ouverture des portes 90 min avant le début. Chaque billet QR chiffré est valide pour une seule entrée et désactivé après scan.',
    },
    de: {
      title: 'Einlass & Einmal-QR-Verifizierung',
      description: 'Einlass 90 Minuten vor Beginn. Jeder signierte QR-Pass gilt nur für einen einmaligen Zutritt und wird beim Scan entwertet.',
    },
    zh: {
      title: '入场时间与一次性二维码核验',
      description: '开场前 90 分钟开放入场。每张加密二维码门票仅限单次核销入场，扫码后即刻失效，不可重复进出。',
    },
    hi: {
      title: 'प्रवेश द्वार और सिंगल-यूज़ QR सत्यापन',
      description: 'शुरुआत से 90 मिनट पहले द्वार खुलेंगे। प्रत्येक हस्ताक्षरित QR पास केवल एक बार प्रवेश की अनुमति देता है और स्कैन के बाद USED चिह्नित हो जाता है।',
    },
    pt: {
      title: 'Entrada no Portão e QR de Uso Único',
      description: 'Portões abrem 90 minutos antes. Cada passe QR assinado permite uma única entrada e é marcado como USADO após a leitura.',
    },
  },
  tpl_prohibited_safety: {
    en: {
      title: 'Prohibited Items & Venue Safety Screening',
      description: 'All guests undergo security bag checks. Strictly prohibited: outside alcohol, glass bottles, pyrotechnics/flares, weapons, drones, laser pointers, and oversized bags (>35cm).',
    },
    ur: {
      title: 'ممنوعہ اشیاء اور سیکیورٹی چیک',
      description: 'تمام مہمانوں کی سیکیورٹی چیکنگ ہوگی۔ شیشے کی بوتلیں، آتش بازی، ہتھیار، ڈرون، لیزر لائٹس اور بڑے بیگ لانا سخت ممنوع ہے۔',
    },
    ar: {
      title: 'الممنوعات والفحص الأمني للسلامة',
      description: 'يخضع جميع الحضور للفحص الأمني. يُمنع منعاً باتاً إدخال الزجاجات، الألعاب النارية، الأسلحة، الطائرات المسيرة، الليزر والحقائب الكبيرة.',
    },
    es: {
      title: 'Artículos Prohibidos y Seguridad',
      description: 'Control de seguridad obligatorio. Prohibido: botellas de vidrio, pirotecnia, armas, drones, punteros láser y mochilas grandes.',
    },
    fr: {
      title: 'Objets Interdits et Contrôle de Sécurité',
      description: 'Fouille de sécurité à l’entrée. Sont interdits : bouteilles en verre, engins pyrotechniques, armes, drones, lasers et grands sacs.',
    },
    de: {
      title: 'Verbotene Gegenstände & Sicherheitskontrolle',
      description: 'Sicherheitskontrolle am Einlass. Verboten: Glasflaschen, Pyrotechnik, Waffen, Drohnen, Laserpointer und große Taschen.',
    },
    zh: {
      title: '违禁物品与场馆安检规范',
      description: '入场须接受安全包检。严禁携带玻璃瓶、烟花爆竹、管制物品、无人机、激光笔及大型背包进入场馆。',
    },
    hi: {
      title: 'प्रतिबंधित वस्तुएं और सुरक्षा जांच',
      description: 'सभी दर्शकों की सुरक्षा जांच अनिवार्य है। कांच की बोतलें, आतिशबाजी, हथियार, ड्रोन, लेजर पॉइंटर और बड़े बैग सख्त वर्जित हैं।',
    },
    pt: {
      title: 'Itens Proibidos e Segurança',
      description: 'Revista obrigatória na entrada. Proibido: garrafas de vidro, fogos de artifício, armas, drones, lasers e bolsas grandes.',
    },
  },
};

export function translateRuleContent(
  rule: Pick<EventRule, 'templateKey' | 'title' | 'description'>,
  lang: LanguageCode
): { title: string; description: string } {
  if (rule.templateKey && RULE_TEMPLATES[rule.templateKey]?.[lang]) {
    return RULE_TEMPLATES[rule.templateKey][lang]!;
  }
  return { title: rule.title, description: rule.description };
}

export function convertUsdToCurrency(amountUsd: number, targetCurrency: string, currencies: CurrencyConfig[]): number {
  const curr = currencies.find((c) => c.id === targetCurrency);
  const rate = curr?.rateToUsd || 1;
  return Math.round(amountUsd * rate * 100) / 100;
}

export function formatCurrencyValue(
  amountInBaseUsd: number,
  targetCurrency: string,
  currencies: CurrencyConfig[]
): string {
  if (amountInBaseUsd === 0) return 'Free';
  const curr = currencies.find((c) => c.id === targetCurrency);
  const symbol = curr?.symbol || '$';
  const converted = convertUsdToCurrency(amountInBaseUsd, targetCurrency, currencies);
  const decimals = targetCurrency === 'JPY' ? 0 : 2;
  return `${symbol}${converted.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}
