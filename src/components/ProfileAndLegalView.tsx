import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Copy, FileText, LogOut, RefreshCw, ShieldAlert, ShieldCheck, UserCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { LANGUAGES } from '../i18n/translations';
import {
  formatPermissionError,
  isBootstrapAdminEmail,
  signInWithApplePopup,
  signInWithGooglePopup,
  signOutAccount,
} from '../lib/firebase';
import {
  applyOrEnsureOrganizerProfile,
  ensureUserProfile,
  initializeBootstrapSuperAdmin,
  inspectCurrentAccountDiagnostics,
  updateUserProfileFields,
  type AccountDiagnostics,
} from '../services/firestoreService';
import type { LanguageCode, UserRole } from '../types/models';

import {
  validateEmail,
  validatePhone,
  validateRequiredText,
} from '../utils/formValidation';
import {
  FieldErrorText,
  FieldStatusIcon,
  getValidatedInputClass,
  RequiredMark,
} from './ValidationIndicator';

export function ProfileAndLegalView({ initialTab = 'profile' }: { initialTab?: 'profile' | 'legal' }) {
  const {
    firebaseUser,
    profile,
    setProfile,
    authError,
    isAdmin,
    countries,
    currencies,
    language,
    setLanguage,
    selectedCurrency,
    setSelectedCurrency,
    setActiveView,
  } = useApp();

  const [tab, setTab] = useState<'profile' | 'legal'>(initialTab);
  const [fullName, setFullName] = useState(profile?.fullName || '');
  const [regEmail, setRegEmail] = useState('');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [country, setCountry] = useState(profile?.country || 'US');
  const [city, setCity] = useState(profile?.city || '');
  const [role, setRole] = useState<UserRole>(profile?.role || 'customer');
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [diagnostics, setDiagnostics] = useState<AccountDiagnostics | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [initLoading, setInitLoading] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);

  const runDiagnostics = async () => {
    setDiagLoading(true);
    try {
      const res = await inspectCurrentAccountDiagnostics();
      setDiagnostics(res);
    } finally {
      setDiagLoading(false);
    }
  };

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

  useEffect(() => {
    runDiagnostics();
  }, [firebaseUser, profile]);

  const fullNameVal = validateRequiredText(fullName, 'Full name', 2, 120);
  const regEmailVal = validateEmail(regEmail, true, 'Email address');
  const phoneVal = validatePhone(phone, true, 'Mobile number');
  const cityVal = validateRequiredText(city, 'City', 2, 80);

  const isRegistrationValid = fullNameVal.valid && regEmailVal.valid && phoneVal.valid && cityVal.valid && Boolean(country);
  const isProfileFormValid = fullNameVal.valid && phoneVal.valid && cityVal.valid && Boolean(country);

  const handleQuickSignIn = async () => {
    setMessage('');
    setErrorMsg('');
    try {
      await signInWithGooglePopup();
      setMessage('Signed in to your existing account.');
    } catch {
      setErrorMsg('Sign-in popup was closed or blocked. Please allow popups and try again.');
    }
  };

  const handleRegisterWithProvider = async (provider: 'google' | 'apple') => {
    setMessage('');
    setErrorMsg('');
    if (!isRegistrationValid) {
      setErrorMsg('Please fix all highlighted registration fields before continuing.');
      return;
    }
    try {
      const cred = provider === 'google' ? await signInWithGooglePopup() : await signInWithApplePopup();
      if (cred.user) {
        const initialProf = await ensureUserProfile({
          uid: cred.user.uid,
          displayName: cred.user.displayName,
          email: cred.user.email,
          photoURL: cred.user.photoURL,
          emailVerified: cred.user.emailVerified,
        });
        const isBootstrap =
          isBootstrapAdminEmail(cred.user.email) || initialProf.role === 'super_admin';
        const safeRole: UserRole = isBootstrap
          ? 'super_admin'
          : role === 'super_admin'
            ? 'customer'
            : role;
        const nextFullName = fullName.trim();
        await updateUserProfileFields(cred.user.uid, {
          fullName: nextFullName,
          phone: phone.trim(),
          country,
          city: city.trim(),
          language,
          currency: selectedCurrency,
          role: safeRole,
        });
        if (safeRole === 'organizer') {
          await applyOrEnsureOrganizerProfile(cred.user.uid, {
            organizationName: nextFullName,
            country,
            city: city.trim(),
          });
        }
        setProfile({
          ...initialProf,
          fullName: nextFullName,
          phone: phone.trim(),
          country,
          city: city.trim(),
          language,
          currency: selectedCurrency,
          role: safeRole,
        });
      }
      setMessage('Signed in and regional registration preferences saved.');
    } catch (err) {
      const errText = err instanceof Error ? err.message : '';
      if (provider === 'apple' && !errText.toLowerCase().includes('permission') && !errText.toLowerCase().includes('verified')) {
        setErrorMsg('Apple Sign-In requires Apple Developer setup in Firebase Console. Please use Google Sign-In.');
      } else if (errText.includes('auth/popup-closed-by-user') || errText.includes('auth/popup-blocked')) {
        setErrorMsg('Sign-in popup was closed or blocked. Please allow popups and try again.');
      } else {
        setErrorMsg(formatPermissionError(err, 'Registration failed. Please verify your account and try again.'));
      }
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !profile || !isProfileFormValid) return;
    setMessage('');
    setErrorMsg('');
    const safeRole: UserRole = isAdmin && profile.role === 'super_admin' ? 'super_admin' : role;
    const finalRole: UserRole = safeRole === 'super_admin' && !isAdmin ? 'customer' : safeRole;
    try {
      await updateUserProfileFields(firebaseUser.uid, {
        fullName: fullName.trim() || profile.fullName,
        phone: phone.trim(),
        country,
        city: city.trim(),
        language,
        currency: selectedCurrency,
        role: finalRole,
      });
      if (finalRole === 'organizer') {
        const orgRec = await applyOrEnsureOrganizerProfile(firebaseUser.uid, {
          organizationName: fullName.trim() || profile.fullName,
          country,
          city: city.trim(),
        });
        setMessage(
          orgRec.approvalStatus === 'approved'
            ? 'Profile preferences saved. Your organizer account is approved.'
            : `Profile preferences saved. Organizer profile status is "${orgRec.approvalStatus}" (awaiting Super Admin approval if pending).`
        );
      } else {
        setMessage('Profile preferences and regional currency saved.');
      }
      setProfile({
        ...profile,
        fullName: fullName.trim() || profile.fullName,
        phone: phone.trim(),
        country,
        city: city.trim(),
        language,
        currency: selectedCurrency,
        role: finalRole,
      });
      await runDiagnostics();
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Failed to save profile preferences.'));
    }
  };

  const handleSubmitKyc = async () => {
    if (!firebaseUser || !profile) return;
    setMessage('');
    setErrorMsg('');
    try {
      await updateUserProfileFields(firebaseUser.uid, { kycStatus: 'pending' });
      setProfile({ ...profile, kycStatus: 'pending' });
      setMessage('KYC verification submitted for Super Admin review.');
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Failed to submit KYC verification.'));
    }
  };

  const handleInitializeSuperAdmin = async () => {
    setMessage('');
    setErrorMsg('');
    setInitLoading(true);
    try {
      const res = await initializeBootstrapSuperAdmin();
      setProfile(res.profile);
      setDiagnostics(res.diagnostics);
      setMessage('Super Admin initialized and verified across /users, /users_public, /admins, and /organizers.');
    } catch (err) {
      setErrorMsg(formatPermissionError(err, 'Failed to initialize Super Admin account.'));
    } finally {
      setInitLoading(false);
    }
  };

  const handleCopyUid = async () => {
    if (!diagnostics?.uid) return;
    try {
      await navigator.clipboard.writeText(diagnostics.uid);
      setCopiedUid(true);
      setTimeout(() => setCopiedUid(false), 1800);
    } catch {
      // Ignore clipboard failure in restricted iframes
    }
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

      {authError && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 font-medium">
          {authError}
        </div>
      )}

      {tab === 'profile' && (
        <div className="space-y-6">
          {!firebaseUser ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 max-w-2xl mx-auto space-y-5">
              <div className="space-y-1">
                <h2 className="font-display text-xl font-bold text-[#09142B]">Customer Registration & Global Login</h2>
                <p className="text-sm text-slate-600">
                  Complete the required registration details below to create your account, or use quick sign-in if you already registered.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-medium text-slate-600 mb-1">
                    Full Name <RequiredMark />
                  </label>
                  <div className="relative">
                    <input
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Ayesha Khan"
                      className={getValidatedInputClass(fullNameVal)}
                    />
                    <FieldStatusIcon validation={fullNameVal} />
                  </div>
                  <FieldErrorText validation={fullNameVal} />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">
                    Email Address <RequiredMark />
                  </label>
                  <div className="relative">
                    <input
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="name@domain.com"
                      className={getValidatedInputClass(regEmailVal)}
                    />
                    <FieldStatusIcon validation={regEmailVal} />
                  </div>
                  <FieldErrorText validation={regEmailVal} />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">
                    Mobile Number <RequiredMark />
                  </label>
                  <div className="relative">
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+1 555 010 9988"
                      className={getValidatedInputClass(phoneVal)}
                    />
                    <FieldStatusIcon validation={phoneVal} />
                  </div>
                  <FieldErrorText validation={phoneVal} />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">
                    City <RequiredMark />
                  </label>
                  <div className="relative">
                    <input
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Dubai, London, Karachi..."
                      className={getValidatedInputClass(cityVal)}
                    />
                    <FieldStatusIcon validation={cityVal} />
                  </div>
                  <FieldErrorText validation={cityVal} />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">
                    Country <RequiredMark />
                  </label>
                  <select value={country} onChange={(e) => setCountry(e.target.value)} className="w-full px-3 py-2 text-sm border border-emerald-500 rounded-lg focus:outline-none">
                    {countries.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Preferred Language</label>
                  <select value={language} onChange={(e) => setLanguage(e.target.value as LanguageCode)} className="w-full px-3 py-2 text-sm border border-emerald-500 rounded-lg focus:outline-none">
                    {LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>{l.label} ({l.nativeLabel})</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-600 mb-1">Account Role</label>
                  <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} className="w-full px-3 py-2 text-sm border border-emerald-500 rounded-lg focus:outline-none">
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
                  disabled={!isRegistrationValid}
                  onClick={() => handleRegisterWithProvider('google')}
                  className="w-full py-2.5 px-4 bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  Continue with Google
                </button>
                <button
                  type="button"
                  disabled={!isRegistrationValid}
                  onClick={() => handleRegisterWithProvider('apple')}
                  className="w-full py-2.5 px-4 bg-[#09142B] hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-lg cursor-pointer"
                >
                  Continue with Apple
                </button>
              </div>
              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={handleQuickSignIn}
                  className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                >
                  Already registered? Quick Sign In with Google
                </button>
              </div>
              {errorMsg && <p className="text-xs text-red-700 font-medium">{errorMsg}</p>}
              {message && <p className="text-xs text-emerald-700 font-medium">{message}</p>}
            </div>
          ) : (
            <div className="grid lg:grid-cols-12 gap-6">
              <form onSubmit={handleSave} className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <div className="font-bold text-[#09142B]">{profile?.fullName}</div>
                    <div className="text-xs text-slate-500 flex items-center gap-1.5">
                      <span>{profile?.email}</span>
                      {profile?.email && <span className="text-emerald-600 font-bold">✓</span>}
                    </div>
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
                    <label className="block font-medium text-slate-600 mb-1">
                      Full Name <RequiredMark />
                    </label>
                    <div className="relative">
                      <input
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className={getValidatedInputClass(fullNameVal)}
                      />
                      <FieldStatusIcon validation={fullNameVal} />
                    </div>
                    <FieldErrorText validation={fullNameVal} />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">
                      Mobile Number <RequiredMark />
                    </label>
                    <div className="relative">
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+1 555 010 9988"
                        className={getValidatedInputClass(phoneVal)}
                      />
                      <FieldStatusIcon validation={phoneVal} />
                    </div>
                    <FieldErrorText validation={phoneVal} />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">
                      Country <RequiredMark />
                    </label>
                    <select value={country} onChange={(e) => setCountry(e.target.value)} className="w-full px-3 py-2 text-sm border border-emerald-500 rounded-lg focus:outline-none">
                      {countries.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">
                      City <RequiredMark />
                    </label>
                    <div className="relative">
                      <input
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className={getValidatedInputClass(cityVal)}
                      />
                      <FieldStatusIcon validation={cityVal} />
                    </div>
                    <FieldErrorText validation={cityVal} />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Preferred Language (RTL for Urdu/Arabic)</label>
                    <select value={language} onChange={(e) => setLanguage(e.target.value as LanguageCode)} className="w-full px-3 py-2 text-sm border border-emerald-500 rounded-lg focus:outline-none">
                      {LANGUAGES.map((l) => (
                        <option key={l.code} value={l.code}>{l.label} ({l.nativeLabel})</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Display Currency</label>
                    <select value={selectedCurrency} onChange={(e) => setSelectedCurrency(e.target.value)} className="w-full px-3 py-2 text-sm font-mono border border-emerald-500 rounded-lg focus:outline-none">
                      {currencies.map((cur) => (
                        <option key={cur.id} value={cur.id}>{cur.id} — {cur.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {!isAdmin && (
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Primary Workspace Role</label>
                    <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} className="w-full px-3 py-2 text-sm border border-emerald-500 rounded-lg focus:outline-none">
                      <option value="customer">Customer</option>
                      <option value="organizer">Event Organizer</option>
                      <option value="seller">Ticket Seller</option>
                      <option value="player">Player / Participant</option>
                    </select>
                  </div>
                )}

                {errorMsg && <p className="text-xs text-red-700 font-medium">{errorMsg}</p>}
                {message && <p className="text-xs text-emerald-700 font-medium">{message}</p>}

                <button
                  type="submit"
                  disabled={!isProfileFormValid}
                  className="px-5 py-2.5 bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Save Profile Preferences
                </button>
              </form>

              <div className="lg:col-span-4 space-y-6">
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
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

                {/* Live Firebase Auth & Super Admin Diagnostics */}
                <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-display text-base font-bold text-[#09142B]">
                      {diagnostics?.isSuspended || (diagnostics?.blockers.length ?? 0) > 0 ? (
                        <ShieldAlert className="w-4 h-4 text-amber-600" />
                      ) : (
                        <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      )}
                      Auth & Role Diagnostics
                    </div>
                    <button
                      type="button"
                      onClick={runDiagnostics}
                      disabled={diagLoading}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563EB] hover:underline disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${diagLoading ? 'animate-spin' : ''}`} />
                      Refresh
                    </button>
                  </div>

                  {diagnostics && (
                    <div className="space-y-2.5 text-xs">
                      <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                        <div className="flex items-center justify-between text-slate-500">
                          <span>Firebase UID</span>
                          {diagnostics.uid && (
                            <button
                              type="button"
                              onClick={handleCopyUid}
                              className="inline-flex items-center gap-1 text-[11px] text-[#2563EB] font-semibold cursor-pointer"
                            >
                              <Copy className="w-3 h-3" />
                              {copiedUid ? 'Copied' : 'Copy'}
                            </button>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-[#09142B] break-all">
                          {diagnostics.uid || 'Not signed in'}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                          <div className="text-[11px] text-slate-500">Assigned Role</div>
                          <div className="font-mono font-bold text-[#09142B] mt-0.5">{diagnostics.assignedRole}</div>
                        </div>
                        <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                          <div className="text-[11px] text-slate-500">Account Status</div>
                          <div
                            className={`font-mono font-bold uppercase mt-0.5 ${
                              diagnostics.accountStatus === 'active'
                                ? 'text-emerald-700'
                                : diagnostics.accountStatus === 'suspended'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            {diagnostics.accountStatus}
                          </div>
                        </div>
                        <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                          <div className="text-[11px] text-slate-500">Suspended Check</div>
                          <div
                            className={`font-mono font-bold mt-0.5 ${
                              diagnostics.isSuspended ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            {diagnostics.isSuspended ? 'SUSPENDED' : 'Not Suspended'}
                          </div>
                        </div>
                        <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                          <div className="text-[11px] text-slate-500">Firestore Profile</div>
                          <div className="font-mono font-bold text-[#09142B] mt-0.5">
                            {diagnostics.profileExists ? 'Verified' : 'Missing'}
                          </div>
                        </div>
                        <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                          <div className="text-[11px] text-slate-500">Admin Registry</div>
                          <div className="font-mono font-bold text-[#09142B] mt-0.5">
                            {diagnostics.hasAdminDoc ? 'Registered' : 'Standard User'}
                          </div>
                        </div>
                        <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                          <div className="text-[11px] text-slate-500">Events & Inventory</div>
                          <div
                            className={`font-mono font-bold mt-0.5 ${
                              diagnostics.canCreateEvents ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {diagnostics.canCreateEvents ? 'Authorized' : 'Blocked'}
                          </div>
                        </div>
                      </div>

                      {diagnostics.blockers.length > 0 ? (
                        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg space-y-1.5 text-amber-950">
                          <div className="font-semibold flex items-center gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                            Authorization Notes ({diagnostics.blockers.length})
                          </div>
                          <ul className="list-disc pl-4 space-y-1 text-[11px]">
                            {diagnostics.blockers.map((b) => (
                              <li key={b}>{b}</li>
                            ))}
                          </ul>
                        </div>
                      ) : (
                        <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-900 flex items-center gap-2 font-medium">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          Account active and verified for event creation and inventory management.
                        </div>
                      )}

                      {diagnostics.isBootstrapEmail && (
                        <button
                          type="button"
                          disabled={initLoading}
                          onClick={handleInitializeSuperAdmin}
                          className="w-full py-2.5 bg-[#09142B] hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          {initLoading ? 'Initializing Super Admin...' : 'Initialize / Sync Super Admin Account'}
                        </button>
                      )}

                      {diagnostics.effectiveIsAdmin && (
                        <button
                          type="button"
                          onClick={() => setActiveView('admin')}
                          className="w-full py-2 bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                        >
                          Open Super Admin Control Center
                        </button>
                      )}
                    </div>
                  )}
                </div>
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
