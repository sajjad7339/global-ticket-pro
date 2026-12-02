import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  DEFAULT_COMMISSION_CONFIG,
  DEFAULT_COUNTRIES,
  DEFAULT_CURRENCIES,
  SEED_EVENT_RULES,
  SEED_EVENTS,
  SEED_TICKET_TYPES,
} from '../data/catalog';
import { isRtlLanguage } from '../i18n/translations';
import { auth, formatPermissionError, isBootstrapAdminEmail } from '../lib/firebase';
import {
  ensureUserProfile,
  seedInitialMarketplaceCatalog,
  subscribePublicCatalog,
} from '../services/firestoreService';
import type {
  CommissionConfig,
  CountryConfig,
  CurrencyConfig,
  EventItem,
  EventRule,
  LanguageCode,
  TicketType,
  UserProfile,
} from '../types/models';

export type ActiveView =
  | 'home'
  | 'explore'
  | 'event_detail'
  | 'my_tickets'
  | 'organizer'
  | 'seller'
  | 'players'
  | 'scanner'
  | 'admin'
  | 'profile'
  | 'legal';

interface AppContextValue {
  authReady: boolean;
  firebaseUser: FirebaseUser | null;
  profile: UserProfile | null;
  setProfile: React.Dispatch<React.SetStateAction<UserProfile | null>>;
  authError: string;
  clearAuthError: () => void;
  isAdmin: boolean;
  activeView: ActiveView;
  setActiveView: (view: ActiveView) => void;
  selectedEventId: string | null;
  openEventDetail: (eventId: string) => void;
  selectedCountry: string;
  setSelectedCountry: (country: string) => void;
  selectedCurrency: string;
  setSelectedCurrency: (currency: string) => void;
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  isRtl: boolean;
  events: EventItem[];
  ticketTypes: TicketType[];
  eventRules: EventRule[];
  countries: CountryConfig[];
  currencies: CurrencyConfig[];
  commissionConfig: CommissionConfig;
  refreshNotice: number;
  triggerRefresh: () => void;
  scannerPrefill: string;
  setScannerPrefill: (payload: string) => void;
  openScannerWithPayload: (payload: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const initialSharedEventId = useMemo(() => {
    const param = new URLSearchParams(window.location.search).get('event');
    return param && /^[a-zA-Z0-9_\-]+$/.test(param) ? param : null;
  }, []);

  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authError, setAuthError] = useState('');

  const [activeView, setActiveView] = useState<ActiveView>(initialSharedEventId ? 'event_detail' : 'home');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(initialSharedEventId);

  const [selectedCountry, setSelectedCountry] = useState<string>('ALL');
  const [selectedCurrency, setSelectedCurrency] = useState<string>('USD');
  const [language, setLanguage] = useState<LanguageCode>('en');

  const [events, setEvents] = useState<EventItem[]>(SEED_EVENTS);
  const [ticketTypes, setTicketTypes] = useState<TicketType[]>(SEED_TICKET_TYPES);
  const [eventRules, setEventRules] = useState<EventRule[]>(SEED_EVENT_RULES);
  const [countries, setCountries] = useState<CountryConfig[]>(DEFAULT_COUNTRIES);
  const [currencies, setCurrencies] = useState<CurrencyConfig[]>(DEFAULT_CURRENCIES);
  const [commissionConfig, setCommissionConfig] = useState<CommissionConfig>(DEFAULT_COMMISSION_CONFIG);
  const [refreshNotice, setRefreshNotice] = useState(0);
  const [scannerPrefill, setScannerPrefill] = useState('');

  const isRtl = isRtlLanguage(language);

  useEffect(() => {
    document.documentElement.dir = isRtl ? 'rtl' : 'ltr';
    document.documentElement.lang = language;
  }, [isRtl, language]);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthError('');
      if (user) {
        try {
          const userProf = await ensureUserProfile({
            uid: user.uid,
            displayName: user.displayName,
            email: user.email,
            photoURL: user.photoURL,
            emailVerified: user.emailVerified,
          });
          setProfile(userProf);
          setLanguage(userProf.language || 'en');
          setSelectedCurrency(userProf.currency || 'USD');
          if (
            user.emailVerified === true &&
            (isBootstrapAdminEmail(user.email) || userProf.role === 'super_admin')
          ) {
            await seedInitialMarketplaceCatalog(user.uid);
          }
        } catch (e) {
          console.error('Failed loading profile:', e);
          setAuthError(formatPermissionError(e, 'Failed to initialize your account profile.'));
        }
      } else {
        setProfile(null);
      }
      setAuthReady(true);
    });

    return () => {
      unsubAuth();
    };
  }, []);

  useEffect(() => {
    if (!authReady) return;
    const catalogUnsubs = subscribePublicCatalog({
      onEvents: setEvents,
      onTicketTypes: setTicketTypes,
      onEventRules: setEventRules,
      onCountries: setCountries,
      onCurrencies: setCurrencies,
      onCommissionConfig: setCommissionConfig,
    });
    return () => {
      catalogUnsubs.forEach((u) => u());
    };
  }, [authReady]);

  const isAdmin = Boolean(
    firebaseUser &&
      firebaseUser.emailVerified === true &&
      (isBootstrapAdminEmail(firebaseUser.email) ||
        (profile?.role === 'super_admin' && profile?.status === 'active'))
  );

  const openEventDetail = (eventId: string) => {
    setSelectedEventId(eventId);
    setActiveView('event_detail');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openScannerWithPayload = (payload: string) => {
    setScannerPrefill(payload);
    setActiveView('scanner');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const value = useMemo<AppContextValue>(
    () => ({
      authReady,
      firebaseUser,
      profile,
      setProfile,
      authError,
      clearAuthError: () => setAuthError(''),
      isAdmin,
      activeView,
      setActiveView,
      selectedEventId,
      openEventDetail,
      selectedCountry,
      setSelectedCountry,
      selectedCurrency,
      setSelectedCurrency,
      language,
      setLanguage,
      isRtl,
      events,
      ticketTypes,
      eventRules,
      countries,
      currencies,
      commissionConfig,
      refreshNotice,
      triggerRefresh: () => setRefreshNotice((n) => n + 1),
      scannerPrefill,
      setScannerPrefill,
      openScannerWithPayload,
    }),
    [
      authReady,
      firebaseUser,
      profile,
      authError,
      isAdmin,
      activeView,
      selectedEventId,
      selectedCountry,
      selectedCurrency,
      language,
      isRtl,
      events,
      ticketTypes,
      eventRules,
      countries,
      currencies,
      commissionConfig,
      refreshNotice,
      scannerPrefill,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
