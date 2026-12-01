import { useEffect, useState } from 'react';
import { FileText, LogOut, ShieldCheck, UserCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { LANGUAGES } from '../i18n/translations';
import { signInWithApplePopup, signInWithGooglePopup, signOutAccount } from '../lib/firebase';
import { updateUserProfileFields } from '../services/firestoreService';
import type { LanguageCode, UserRole } from '../types/models';

export function ProfileAndLegalView({ initialTab = 'profile' }: { initialTab?: 'profile' | 'legal' }) {
  const {
    firebaseUser,
    profile,
    setProfile,
    isAdmin,
    countries,
    currencies,
    language,
    setLanguage,
    selectedCurrency,
    setSelectedCurrency,
  } = useApp();

  const [tab, setTab] = useState<'profile' | 'legal'>(initialTab);
  const [fullName, setFullName] = useState(profile?.fullName || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [country, setCountry] = useState(profile?.country || 'US');
  const [city, setCity] = useState(profile?.city || '');
  const [role, setRole] = useState<UserRole>(profile?.role || 'customer');
  const [message, setMessage] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (profile) {
      setFullName(profile.fullName || '');
      setPhone(profile.phone || '');
      setCountry(profile.country || 'US');
      setCity(profile.city || '');
      setRole(profile.role || 'customer');
    }
  }, [profile]);

  const handleRegisterWithProvider = async (provider: 'google' | 'apple') => {
    setMessage('');
    try {
      const cred = provider === 'google' ? await signInWithGooglePopup() : await signInWithApplePopup();
      if (cred.user && (fullName.trim() || phone.trim() || city.trim())) {
        const safeRole: UserRole = role === 'super_admin' ? 'customer' : role;
        await updateUserProfileFields(cred.user.uid, {
          ...(fullName.trim() ? { fullName: fullName.trim() } : {}),
          ...(phone.trim() ? { phone: phone.trim() } : {}),
          country,
          ...(city.trim() ? { city: city.trim() } : {}),
          language,
          currency: selectedCurrency,
          role: safeRole,
        });
      }
      setMessage('Signed in and regional registration preferences saved.');
    } catch {
      setMessage(
        provider === 'apple'
          ? 'Apple Sign-In requires Apple Developer setup in Firebase Console. Please use Google Sign-In.'
          : 'Sign-in popup was closed or blocked. Please allow popups and try again.'
      );
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile) return;
    const safeRole: UserRole = isAdmin && profile.role === 'super_admin' ? 'super_admin' : role;
    await updateUserProfileFields(firebaseUser.uid, {
      fullName: fullName.trim() || profile.fullName,
      phone: phone.trim(),
      country,
      city: city.trim(),
      language,
      currency: selectedCurrency,
      role: safeRole === 'super_admin' && !isAdmin ? 'customer' : safeRole,
    });
    setProfile({
      ...profile,
      fullName: fullName.trim() || profile.fullName,
      phone: phone.trim(),
      country,
      city: city.trim(),
      language,
      currency: selectedCurrency,
      role: safeRole,
    });
    setMessage('Profile preferences and regional currency saved.');
  };

  const handleSubmitKyc = async () => {
    if (!firebaseUser || !profile) return;
    await updateUserProfileFields(firebaseUser.uid, { kycStatus: 'pending' });
    setProfile({ ...profile, kycStatus: 'pending' });
    setMessage('KYC verification submitted for Super Admin review.');
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 pb-24 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#09142B]">Customer Account, KYC & Legal Hub</h1>
          <p className="text-sm text-slate-500">Global registration, workspace role, RTL language, and compliance policies.</p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('profile')}
            className={`px-4 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              tab === 'profile' ? 'bg-[#09142B] text-white' : 'text-slate-600'
            }`}
          >
            Registration & Account
          </button>
          <button
            type="button"
            onClick={() => setTab('legal')}
            className={`px-4 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              tab === 'legal' ? 'bg-[#09142B] text-white' : 'text-slate-600'
            }`}
          >
            Legal & Compliance
          </button>
        </div>
      </div>

      {tab === 'profile' && (
        <div className="space-y-6">
          {!firebaseUser ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 max-w-2xl mx-auto space-y-5">
              <div className="space-y-1">
                <h2 className="font-display text-xl font-bold text-[#09142B]">Customer Registration & Global Login</h2>
                <p className="text-sm text-slate-600">
                  Complete your regional details below (optional for returning users) and authenticate securely to book tickets, compete, or host events.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Full Name</label>
                  <input
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Ayesha Khan"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Mobile Number</label>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+1 555 010 9988"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Country</label>
                  <select value={country} onChange={(e) => setCountry(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                    {countries.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">City</label>
                  <input
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Dubai, London, Karachi..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Preferred Language</label>
                  <select value={language} onChange={(e) => setLanguage(e.target.value as LanguageCode)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                    {LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>{l.label} ({l.nativeLabel})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Account Role</label>
                  <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                    <option value="customer">Customer</option>
                    <option value="organizer">Event Organizer</option>
                    <option value="seller">Ticket Seller</option>
                    <option value="player">Player / Participant</option>
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => handleRegisterWithProvider('google')}
                  className="w-full py-2.5 px-4 bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  Continue with Google
                </button>
                <button
                  type="button"
                  onClick={() => handleRegisterWithProvider('apple')}
                  className="w-full py-2.5 px-4 bg-[#09142B] hover:bg-slate-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  Continue with Apple
                </button>
              </div>
              {message && <p className="text-xs text-amber-800">{message}</p>}
            </div>
          ) : (
            <div className="grid lg:grid-cols-12 gap-6">
              <form onSubmit={handleSave} className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <div className="font-bold text-[#09142B]">{profile?.fullName}</div>
                    <div className="text-xs text-slate-500">{profile?.email}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => signOutAccount()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-600 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>

                <div className="grid sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Full Name</label>
                    <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Mobile Number</label>
                    <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1 555 010 9988" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Country</label>
                    <select value={country} onChange={(e) => setCountry(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                      {countries.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">City</label>
                    <input value={city} onChange={(e) => setCity(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Preferred Language (RTL for Urdu/Arabic)</label>
                    <select value={language} onChange={(e) => setLanguage(e.target.value as LanguageCode)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                      {LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>{l.label} ({l.nativeLabel})</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Display Currency</label>
                    <select value={selectedCurrency} onChange={(e) => setSelectedCurrency(e.target.value)} className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg">
                      {currencies.map((cur) => (
                        <option key={cur.id} value={cur.id}>{cur.id} — {cur.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {!isAdmin && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Primary Workspace Role</label>
                    <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                      <option value="customer">Customer</option>
                      <option value="organizer">Event Organizer</option>
                      <option value="seller">Ticket Seller</option>
                      <option value="player">Player / Participant</option>
                    </select>
                  </div>
                )}

                {message && <p className="text-xs text-emerald-700 font-medium">{message}</p>}

                <button type="submit" className="px-5 py-2.5 bg-[#2563EB] text-white text-xs font-semibold rounded-lg cursor-pointer">
                  Save Profile Preferences
                </button>
              </form>

              <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex items-center gap-2 font-display text-base font-bold text-[#09142B]">
                  <UserCheck className="w-4 h-4 text-[#2563EB]" />
                  Identity & KYC Status
                </div>
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs space-y-1">
                  <div className="text-slate-500">Current Verification</div>
                  <div className="font-mono font-bold uppercase text-[#09142B]">{profile?.kycStatus || 'unverified'}</div>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Identity verification (KYC) is required before organizers and ticket sellers can withdraw funds to international bank accounts.
                </p>
                {profile?.kycStatus === 'unverified' && (
                  <button
                    type="button"
                    onClick={handleSubmitKyc}
                    className="w-full py-2.5 bg-[#09142B] text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    Submit KYC Verification
                  </button>
                )}
                {profile?.kycStatus === 'verified' && (
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <ShieldCheck className="w-4 h-4" />
                    KYC Cleared for Payouts
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'legal' && (
        <div className="grid md:grid-cols-2 gap-6">
          {[
            {
              title: 'Terms and Conditions',
              body: 'All tickets issued via Global Ticket Pro carry a unique server-signed QR token valid for single entry. Resale above face value or duplication of QR signatures is prohibited and voids gate admission.',
            },
            {
              title: 'Privacy Policy & Data Protection',
              body: 'Personal contact details are isolated in owner-only encrypted Firestore records. Raw payment card data is never stored on platform servers; payment sessions execute exclusively via PCI-compliant gateways.',
            },
            {
              title: 'Refund Policy',
              body: 'Refund eligibility follows each event’s declared policy (Flexible: up to 48h prior; Moderate: 7 days prior; Strict: event cancellation only). Approved refunds return to the original payment method.',
            },
            {
              title: 'Organizer Agreement, Tax & Licensing',
              body: 'Organizers certify valid local event licensing and accept automated country-specific VAT/GST tax calculation, platform commission deductions, and KYC screening prior to payout settlement.',
            },
            {
              title: 'Cookie Policy',
              body: 'Essential storage is used strictly for authentication state, selected currency/language preferences, and offline gate ticket verification manifests.',
            },
          ].map((item) => (
            <div key={item.title} className="bg-white border border-slate-200 rounded-xl p-6 space-y-2">
              <div className="flex items-center gap-2 font-display text-base font-bold text-[#09142B]">
                <FileText className="w-4 h-4 text-[#2563EB]" />
                {item.title}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{item.body}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
