import { useEffect, useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import {
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Mail,
  QrCode,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  Ticket,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { buildDefaultRulesForEvent } from '../data/catalog';
import { formatCurrencyValue, t } from '../i18n/translations';
import {
  db,
  formatPermissionError,
  signInWithGooglePopup,
} from '../lib/firebase';
import {
  fetchUserDashboardData,
  requestBookingRefund,
  sendTicketEmailReceiptRecord,
} from '../services/firestoreService';
import type { BookingRecord, NotificationRecord, TicketRecord } from '../types/models';
import { downloadTicketPdf, generateQrDataUrl } from '../utils/pdfTicket';
import { validateRequiredText } from '../utils/formValidation';
import { EventRulesSection } from './EventRulesSection';
import {
  FieldErrorText,
  FieldStatusIcon,
  getValidatedInputClass,
  RequiredMark,
} from './ValidationIndicator';

function QrPreview({ payload }: { payload: string }) {
  const [src, setSrc] = useState<string>('');
  useEffect(() => {
    generateQrDataUrl(payload).then(setSrc).catch(() => {});
  }, [payload]);

  if (!src) {
    return <div className="w-28 h-28 bg-slate-100 rounded-lg animate-pulse" />;
  }
  return <img src={src} alt="Ticket QR Code" className="w-28 h-28 rounded-lg border border-slate-200 bg-white p-1" />;
}

export function CustomerTicketsView() {
  const {
    firebaseUser,
    events,
    eventRules,
    selectedCurrency,
    currencies,
    language,
    setActiveView,
    openScannerWithPayload,
  } = useApp();
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<'tickets' | 'bookings' | 'notifications'>('tickets');
  const [expandedRules, setExpandedRules] = useState<Record<string, boolean>>({});
  const [refundReason, setRefundReason] = useState('');
  const [refundTarget, setRefundTarget] = useState<BookingRecord | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const loadData = async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setErrorMessage('');
    try {
      const data = await fetchUserDashboardData(firebaseUser.uid);
      setTickets(data.tickets);
      setBookings(data.bookings);
      setNotifications(data.notifications);
    } catch (err) {
      setErrorMessage(formatPermissionError(err, 'Could not load your tickets and bookings.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [firebaseUser]);

  if (!firebaseUser) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <Ticket className="w-10 h-10 text-[#2563EB] mx-auto" />
        <h2 className="font-display text-2xl font-bold text-[#09142B]">Sign in to view your tickets</h2>
        <p className="text-sm text-slate-600">
          Access your HMAC-signed QR passes, downloadable PDF tickets, booking receipts, and notifications.
        </p>
        <button
          type="button"
          onClick={() => signInWithGooglePopup()}
          className="px-6 py-2.5 bg-[#2563EB] text-white text-sm font-semibold rounded-lg hover:bg-blue-700 cursor-pointer"
        >
          Sign In with Google
        </button>
      </div>
    );
  }

  const handleRequestRefund = async () => {
    if (!refundTarget || refundReason.trim().length < 5) return;
    setErrorMessage('');
    setStatusMessage('');
    try {
      await requestBookingRefund(refundTarget, refundReason.trim());
      setStatusMessage(`Refund request submitted for booking ${refundTarget.id}.`);
      setRefundTarget(null);
      setRefundReason('');
      await loadData();
    } catch (err) {
      setErrorMessage(formatPermissionError(err, 'Unable to submit refund request.'));
    }
  };

  const markNotificationRead = async (id: string) => {
    setErrorMessage('');
    try {
      await updateDoc(doc(db, 'notifications', id), { read: true });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    } catch (err) {
      setErrorMessage(formatPermissionError(err, 'Could not mark notification as read.'));
    }
  };

  const getRulesForTicket = (tkt: TicketRecord) => {
    const live = eventRules.filter((r) => r.eventId === tkt.eventId);
    if (live.length > 0) return live;
    const evt = events.find((e) => e.id === tkt.eventId);
    if (evt) {
      return buildDefaultRulesForEvent(evt.id, evt.organizerId, evt.refundPolicy, {
        minimumAge: evt.minimumAge ?? 0,
      });
    }
    return [];
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-24 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#09142B]">{t(language, 'myTickets')}</h1>
          <p className="text-sm text-slate-500">Digital QR passes, PDF exports, event rules, and refund requests.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['tickets', 'bookings', 'notifications'] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md capitalize cursor-pointer ${
                  tab === key ? 'bg-[#09142B] text-white' : 'text-slate-600 hover:text-[#09142B]'
                }`}
              >
                {key} ({key === 'tickets' ? tickets.length : key === 'bookings' ? bookings.length : notifications.length})
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={loadData}
            aria-label="Refresh"
            className="p-2 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 text-slate-600 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {errorMessage && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 font-medium">
          {errorMessage}
        </div>
      )}

      {statusMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
          {statusMessage}
        </div>
      )}

      {tab === 'tickets' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {tickets.length === 0 ? (
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
              <QrCode className="w-10 h-10 text-slate-400 mx-auto" />
              <h3 className="font-display text-lg font-bold text-[#09142B]">No tickets issued yet</h3>
              <p className="text-sm text-slate-500">Browse events to claim Free Entry passes or book international seats.</p>
              <button
                type="button"
                onClick={() => setActiveView('explore')}
                className="px-5 py-2 bg-[#2563EB] text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                Explore Events
              </button>
            </div>
          ) : (
            tickets.map((tkt) => {
              const matchingEvt = events.find((e) => e.id === tkt.eventId);
              const matchingRules = getRulesForTicket(tkt);
              const isExpanded = Boolean(expandedRules[tkt.id]);

              return (
                <div key={tkt.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex gap-5 items-center justify-between">
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono font-semibold text-[#2563EB]">{tkt.ticketNumber}</span>
                        <span aria-hidden="true">·</span>
                        <span className="uppercase font-semibold">{tkt.entryStatus}</span>
                        <span aria-hidden="true">·</span>
                        <span className="uppercase">{tkt.paymentStatus}</span>
                      </div>
                      <h3 className="font-display text-base font-bold text-[#09142B] truncate">{tkt.eventTitle}</h3>
                      <p className="text-xs text-slate-600">
                        {tkt.ticketTypeName} · {tkt.eventDate}
                      </p>
                      <p className="text-xs text-slate-500 truncate">{tkt.venue}</p>

                      {tkt.acceptedEventRules && (
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            {t(language, 'rulesConfirmedLabel')}
                            {tkt.acceptedRulesAt ? ` · ${new Date(tkt.acceptedRulesAt).toLocaleDateString()}` : ''}
                          </span>
                        </div>
                      )}

                      <div className="pt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => downloadTicketPdf(tkt, matchingRules, language)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#09142B] text-white text-xs font-semibold rounded-lg hover:bg-slate-800 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => openScannerWithPayload(tkt.qrPayload)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#2563EB] text-white text-xs font-semibold rounded-lg hover:bg-blue-700 cursor-pointer"
                        >
                          <ScanLine className="w-3.5 h-3.5" />
                          Scan at Gate
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(tkt.qrPayload).catch(() => {});
                            setStatusMessage(`Copied QR payload for ${tkt.ticketNumber}.`);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          Copy QR
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            setErrorMessage('');
                            setStatusMessage('');
                            try {
                              const targetEmail = firebaseUser.email || 'user@globalticketpro.com';
                              await sendTicketEmailReceiptRecord(tkt, targetEmail);
                              setStatusMessage(`Email copy dispatched to ${targetEmail} for ${tkt.ticketNumber}.`);
                              await loadData();
                            } catch (err) {
                              setErrorMessage(formatPermissionError(err, 'Unable to send email copy.'));
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          Email Copy
                        </button>
                      </div>
                    </div>
                    <div className="shrink-0 text-center">
                      <QrPreview payload={tkt.qrPayload} />
                    </div>
                  </div>

                  {/* Expandable Event Rules & Policies Drawer inside Ticket Details */}
                  <div className="border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedRules((prev) => ({ ...prev, [tkt.id]: !prev[tkt.id] }))
                      }
                      className="w-full flex items-center justify-between text-xs font-semibold text-[#09142B] hover:text-[#2563EB] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-[#2563EB]" />
                        {isExpanded ? t(language, 'hideEventRules') : t(language, 'viewEventRules')}
                        {matchingRules.length > 0 && (
                          <span className="font-mono text-slate-500">({matchingRules.length})</span>
                        )}
                      </span>
                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>

                    {isExpanded && (
                      <div className="mt-3">
                        {matchingRules.length > 0 ? (
                          <EventRulesSection
                            rules={matchingRules}
                            minimumAge={matchingEvt?.minimumAge}
                            ageRestrictionNote={matchingEvt?.ageRestrictionNote}
                            compact
                          />
                        ) : tkt.rulesSummary ? (
                          <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 whitespace-pre-line">
                            {tkt.rulesSummary}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-500">Standard Global Ticket Pro event gate rules apply.</p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'bookings' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="py-3 px-4 font-semibold">Booking ID</th>
                <th className="py-3 px-4 font-semibold">Qty</th>
                <th className="py-3 px-4 font-semibold">Provider</th>
                <th className="py-3 px-4 font-semibold text-right">Total</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bookings.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No bookings recorded yet.
                  </td>
                </tr>
              ) : (
                bookings.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono text-xs">{b.id}</td>
                    <td className="py-3 px-4 font-mono tabular-nums">{b.quantity}</td>
                    <td className="py-3 px-4 capitalize">{b.paymentProvider}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatCurrencyValue(b.totalAmount, selectedCurrency, currencies)}
                    </td>
                    <td className="py-3 px-4 capitalize text-xs font-semibold">{(b.status || '').replace(/_/g, ' ')}</td>
                    <td className="py-3 px-4 text-right">
                      {b.status === 'confirmed' && (
                        <button
                          type="button"
                          onClick={() => setRefundTarget(b)}
                          className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                        >
                          Request Refund
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'notifications' && (
        <div className="space-y-3">
          {notifications.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              No notifications yet.
            </div>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`bg-white border rounded-xl p-4 flex items-start justify-between gap-4 ${
                  n.read ? 'border-slate-200' : 'border-[#2563EB]'
                }`}
              >
                <div className="flex items-start gap-3">
                  <Bell className="w-4 h-4 text-[#2563EB] mt-1 shrink-0" />
                  <div>
                    <div className="text-sm font-bold text-[#09142B]">{n.title}</div>
                    <p className="text-xs text-slate-600 mt-0.5">{n.body}</p>
                    <div className="text-[11px] text-slate-400 mt-1">
                      Channel: {n.channel} · {new Date(n.createdAt).toLocaleString()}
                    </div>
                  </div>
                </div>
                {!n.read && (
                  <button
                    type="button"
                    onClick={() => markNotificationRead(n.id)}
                    className="text-xs font-semibold text-[#2563EB] hover:underline shrink-0 cursor-pointer"
                  >
                    Mark Read
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {refundTarget && (() => {
        const refundReasonVal = validateRequiredText(refundReason, 'Refund reason', 5, 500);
        return (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4">
              <h3 className="font-display text-lg font-bold text-[#09142B]">Request Refund</h3>
              <p className="text-xs text-slate-600">
                Booking <span className="font-mono font-semibold">{refundTarget.id}</span> · Amount:{' '}
                <span className="font-mono font-semibold">
                  {formatCurrencyValue(refundTarget.totalAmount, selectedCurrency, currencies)}
                </span>
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Refund Reason <RequiredMark />
                </label>
                <div className="relative">
                  <textarea
                    rows={3}
                    required
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value)}
                    placeholder="Explain your refund reason (minimum 5 characters)..."
                    className={getValidatedInputClass(refundReasonVal, 'w-full p-3 text-sm border rounded-lg focus:outline-none transition-colors')}
                  />
                  <FieldStatusIcon validation={refundReasonVal} multiline />
                </div>
                <FieldErrorText validation={refundReasonVal} />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRefundTarget(null);
                    setRefundReason('');
                  }}
                  className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!refundReasonVal.valid}
                  onClick={handleRequestRefund}
                  className="px-4 py-2 text-xs font-semibold bg-[#2563EB] hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white rounded-lg cursor-pointer"
                >
                  Submit Request
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
