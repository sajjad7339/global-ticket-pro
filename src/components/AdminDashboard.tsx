import { useEffect, useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatCurrencyValue } from '../i18n/translations';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  adminModerateReview,
  adminSaveCountry,
  adminSaveCurrency,
  adminUpdateEventFlags,
  adminUpdatePayoutStatusAndWallet,
  approveOrRejectRefundWithBookingSync,
  fetchAdminDashboardData,
  logSecurityAudit,
  seedInitialMarketplaceCatalog,
} from '../services/firestoreService';
import type {
  AuditLogRecord,
  BookingRecord,
  EventItem,
  OrganizerProfile,
  PaymentRecord,
  PayoutRecord,
  RefundRecord,
  ReviewRecord,
  TicketRecord,
  UserProfile,
} from '../types/models';
import { SalesReportPanel } from './SalesReportPanel';

export function AdminDashboard() {
  const {
    isAdmin,
    firebaseUser,
    events,
    countries,
    currencies,
    commissionConfig,
    selectedCurrency,
    openScannerWithPayload,
  } = useApp();
  const [tab, setTab] = useState<
    'overview' | 'reports' | 'events' | 'users' | 'organizers' | 'commission' | 'payouts' | 'countries' | 'audit'
  >('overview');

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [organizers, setOrganizers] = useState<OrganizerProfile[]>([]);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [payouts, setPayouts] = useState<PayoutRecord[]>([]);
  const [reviews, setReviews] = useState<ReviewRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [tickets, setTickets] = useState<TicketRecord[]>([]);

  // Commission Config Form
  const [pct, setPct] = useState(commissionConfig.percentagePct);
  const [fixedFee, setFixedFee] = useState(commissionConfig.fixedTicketFeeUsd);
  const [sellerPct, setSellerPct] = useState(commissionConfig.defaultSellerCommissionPct);
  const [withdrawPct, setWithdrawPct] = useState(commissionConfig.withdrawalFeePct);
  const [msg, setMsg] = useState('');

  // Country & Currency quick-add forms
  const [newCountryCode, setNewCountryCode] = useState('');
  const [newCountryName, setNewCountryName] = useState('');
  const [newCountryCur, setNewCountryCur] = useState('USD');
  const [newCountryTax, setNewCountryTax] = useState(10);

  const [newCurrencyCode, setNewCurrencyCode] = useState('');
  const [newCurrencySymbol, setNewCurrencySymbol] = useState('');
  const [newCurrencyName, setNewCurrencyName] = useState('');
  const [newCurrencyRate, setNewCurrencyRate] = useState(1);

  const loadAdminData = async () => {
    if (!isAdmin) return;
    const data = await fetchAdminDashboardData();
    setUsers(data.users);
    setOrganizers(data.organizers);
    setBookings(data.bookings);
    setPayments(data.payments);
    setRefunds(data.refunds);
    setPayouts(data.payouts);
    setReviews(data.reviews);
    setAuditLogs(data.auditLogs);
    setTickets(data.tickets);
  };

  useEffect(() => {
    loadAdminData();
  }, [isAdmin]);

  useEffect(() => {
    setPct(commissionConfig.percentagePct);
    setFixedFee(commissionConfig.fixedTicketFeeUsd);
    setSellerPct(commissionConfig.defaultSellerCommissionPct);
    setWithdrawPct(commissionConfig.withdrawalFeePct);
  }, [commissionConfig]);

  if (!isAdmin || !firebaseUser) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-3">
        <ShieldCheck className="w-10 h-10 text-slate-400 mx-auto" />
        <h2 className="font-display text-2xl font-bold text-[#09142B]">Super Admin Access Required</h2>
        <p className="text-sm text-slate-600">
          This control center is restricted to verified Super Administrator accounts.
        </p>
      </div>
    );
  }

  const grossVolumeUsd = bookings
    .filter((b) => b.status !== 'refunded' && b.status !== 'cancelled')
    .reduce((s, b) => s + b.totalAmount, 0);
  const platformRevenueUsd = bookings
    .filter((b) => b.status !== 'refunded' && b.status !== 'cancelled')
    .reduce((s, b) => s + (b.platformFee ?? 0), 0);

  const saveCommissionSettings = async () => {
    try {
      await updateDoc(doc(db, 'commissions', 'default'), {
        percentagePct: pct,
        fixedTicketFeeUsd: fixedFee,
        defaultSellerCommissionPct: sellerPct,
        withdrawalFeePct: withdrawPct,
        updatedAt: new Date().toISOString(),
      });
      await logSecurityAudit('UPDATE_COMMISSION_RULES', 'commissions', 'default', 'warning', `Set ${pct}% + $${fixedFee}`);
      setMsg('Platform commission structure updated.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'commissions/default');
    }
  };

  const toggleUserSuspension = async (u: UserProfile) => {
    const nextStatus = u.status === 'suspended' ? 'active' : 'suspended';
    await updateDoc(doc(db, 'users', u.uid), { status: nextStatus, updatedAt: new Date().toISOString() });
    await logSecurityAudit('USER_STATUS_CHANGE', 'users', u.uid, 'warning', `Set status to ${nextStatus}`);
    await loadAdminData();
  };

  const verifyUserKyc = async (u: UserProfile) => {
    await updateDoc(doc(db, 'users', u.uid), { kycStatus: 'verified', updatedAt: new Date().toISOString() });
    await logSecurityAudit('KYC_VERIFIED', 'users', u.uid, 'info', 'Verified identity documents');
    await loadAdminData();
  };

  const updateOrganizerApproval = async (org: OrganizerProfile, approvalStatus: OrganizerProfile['approvalStatus']) => {
    await updateDoc(doc(db, 'organizers', org.id), { approvalStatus, updatedAt: new Date().toISOString() });
    await logSecurityAudit('ORGANIZER_APPROVAL', 'organizers', org.id, 'info', `Status: ${approvalStatus}`);
    await loadAdminData();
  };

  const updatePayoutStatus = async (p: PayoutRecord, status: PayoutRecord['status']) => {
    await adminUpdatePayoutStatusAndWallet(p, status);
    await logSecurityAudit('PAYOUT_DECISION', 'payouts', p.id, 'warning', `Payout ${status}`);
    setMsg(`Payout ${p.id} marked ${status} and wallet reconciled.`);
    await loadAdminData();
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-24 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#09142B]">Super Admin Control Center</h1>
          <p className="text-sm text-slate-500">Global governance, daily/monthly sales reports, commission engine, KYC, payouts, and audit trail.</p>
        </div>
        <button
          type="button"
          onClick={() => seedInitialMarketplaceCatalog(firebaseUser.uid).then(() => setMsg('Catalog verified & synchronized.'))}
          className="px-4 py-2 text-xs font-semibold bg-[#09142B] text-white rounded-lg cursor-pointer"
        >
          Sync Global Seed Catalog
        </button>
      </div>

      {/* Platform Analytics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Total Users', value: String(users.length) },
          { label: 'Live Events', value: String(events.length) },
          { label: 'Gross Volume', value: formatCurrencyValue(grossVolumeUsd, selectedCurrency, currencies) },
          { label: 'Platform Fees', value: formatCurrencyValue(platformRevenueUsd, selectedCurrency, currencies) },
          { label: 'Issued Tickets', value: String(tickets.length) },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">{kpi.label}</div>
            <div className="font-mono tabular-nums text-xl font-bold text-[#09142B] mt-1">{kpi.value}</div>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto w-fit max-w-full">
        {(
          [
            { id: 'overview', label: 'Overview' },
            { id: 'reports', label: 'Sales Reports' },
            { id: 'events', label: 'Events & Tickets' },
            { id: 'users', label: 'Users & KYC' },
            { id: 'organizers', label: 'Organizers' },
            { id: 'commission', label: 'Commission' },
            { id: 'payouts', label: `Payouts (${payouts.filter((p) => p.status === 'pending').length})` },
            { id: 'countries', label: 'Countries & FX' },
            { id: 'audit', label: 'Audit Logs' },
          ] as const
        ).map((tKey) => (
          <button
            key={tKey.id}
            type="button"
            onClick={() => setTab(tKey.id)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer ${
              tab === tKey.id ? 'bg-[#09142B] text-white' : 'text-slate-600 hover:text-[#09142B]'
            }`}
          >
            {tKey.label}
          </button>
        ))}
      </div>

      {msg && <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-[#09142B]">{msg}</div>}

      {tab === 'overview' && (
        <div className="grid md:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <h2 className="font-display text-base font-bold text-[#09142B]">Recent Verified Payments</h2>
            {payments.length === 0 ? (
              <p className="text-xs text-slate-500">No payments processed yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {payments.slice(0, 10).map((p) => (
                  <div key={p.id} className="py-2.5 flex justify-between">
                    <span className="font-mono">
                      {p.id} · {p.provider.toUpperCase()} {p.providerRef ? `(${p.providerRef.slice(0, 14)})` : ''}
                    </span>
                    <span className="font-mono tabular-nums font-bold">${p.amount.toFixed(2)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-base font-bold text-[#09142B]">Refunds & Moderation Queue</h2>
            <div className="space-y-2 text-xs">
              {refunds.filter((r) => r.status === 'requested').length === 0 ? (
                <p className="text-slate-500">No pending refund requests.</p>
              ) : (
                refunds
                  .filter((r) => r.status === 'requested')
                  .map((r) => (
                    <div key={r.id} className="p-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-3">
                      <div>
                        <div className="font-mono font-bold text-[#09142B]">{r.bookingId} · ${r.amount.toFixed(2)}</div>
                        <div className="text-slate-600">{r.reason}</div>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => approveOrRejectRefundWithBookingSync(r, 'approved').then(loadAdminData)}
                          className="px-2.5 py-1 bg-emerald-700 text-white rounded font-semibold cursor-pointer"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => approveOrRejectRefundWithBookingSync(r, 'rejected').then(loadAdminData)}
                          className="px-2.5 py-1 bg-red-600 text-white rounded font-semibold cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  ))
              )}
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-2 text-xs">
              <div className="font-semibold text-[#09142B]">
                Reported Reviews ({reviews.filter((r) => r.reported).length})
              </div>
              {reviews
                .filter((r) => r.reported)
                .map((rev) => (
                  <div key={rev.id} className="p-3 bg-amber-50 border border-amber-200 rounded-lg flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-[#09142B]">{rev.authorName} ({rev.rating}/5)</div>
                      <div className="text-slate-700">{rev.comment}</div>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => adminModerateReview(rev.id, 'clear').then(loadAdminData)}
                        className="px-2.5 py-1 bg-white border border-slate-200 rounded font-semibold cursor-pointer"
                      >
                        Keep
                      </button>
                      <button
                        type="button"
                        onClick={() => adminModerateReview(rev.id, 'delete').then(loadAdminData)}
                        className="px-2.5 py-1 bg-red-600 text-white rounded font-semibold cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'reports' && (
        <SalesReportPanel
          title="Global Platform Daily & Monthly Sales Reports"
          subtitle="Platform-wide ticket sales, TEST MODE & live orders, platform commission revenue, and seller commissions."
          bookings={bookings}
          events={events}
          selectedCurrency={selectedCurrency}
          currencies={currencies}
          modeContext="admin"
        />
      )}

      {tab === 'events' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-200 font-display text-sm font-bold text-[#09142B]">
              Platform Event Directory ({events.length})
            </div>
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-semibold">Event</th>
                  <th className="py-3 px-4 font-semibold">Country</th>
                  <th className="py-3 px-4 font-semibold text-right">Sold / Cap</th>
                  <th className="py-3 px-4 font-semibold">Flags</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Admin Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {events.map((evt) => (
                  <tr key={evt.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-semibold text-[#09142B]">{evt.title}</td>
                    <td className="py-3 px-4">{evt.city}, {evt.country}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{evt.soldQuantity} / {evt.totalQuantity}</td>
                    <td className="py-3 px-4 space-x-2">
                      <button
                        type="button"
                        onClick={() => adminUpdateEventFlags(evt.id, { featured: !evt.featured }).then(() => setMsg(`Updated Featured flag on ${evt.title}`))}
                        className={`px-2 py-0.5 rounded border cursor-pointer ${evt.featured ? 'bg-amber-100 border-amber-300 text-amber-900 font-semibold' : 'border-slate-200 text-slate-500'}`}
                      >
                        Featured
                      </button>
                      <button
                        type="button"
                        onClick={() => adminUpdateEventFlags(evt.id, { trending: !evt.trending }).then(() => setMsg(`Updated Trending flag on ${evt.title}`))}
                        className={`px-2 py-0.5 rounded border cursor-pointer ${evt.trending ? 'bg-blue-100 border-blue-300 text-[#2563EB] font-semibold' : 'border-slate-200 text-slate-500'}`}
                      >
                        Trending
                      </button>
                    </td>
                    <td className="py-3 px-4 uppercase font-semibold">{evt.status}</td>
                    <td className="py-3 px-4 text-right">
                      <select
                        value={evt.status}
                        onChange={(e) => adminUpdateEventFlags(evt.id, { status: e.target.value as EventItem['status'] }).then(() => setMsg(`Event status updated.`))}
                        className="px-2 py-1 border border-slate-200 rounded bg-white text-xs"
                      >
                        <option value="published">Published</option>
                        <option value="paused">Paused</option>
                        <option value="completed">Completed</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-200 font-display text-sm font-bold text-[#09142B]">
              Issued Platform Tickets ({tickets.length})
            </div>
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Ticket #</th>
                  <th className="py-2.5 px-4 font-semibold">Holder</th>
                  <th className="py-2.5 px-4 font-semibold">Event / Tier</th>
                  <th className="py-2.5 px-4 font-semibold">Payment</th>
                  <th className="py-2.5 px-4 font-semibold">Entry</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Gate Test</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tickets.slice(0, 30).map((tkt) => (
                  <tr key={tkt.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono font-semibold text-[#09142B]">{tkt.ticketNumber}</td>
                    <td className="py-2.5 px-4">{tkt.customerName}</td>
                    <td className="py-2.5 px-4">{tkt.eventTitle} · {tkt.ticketTypeName}</td>
                    <td className="py-2.5 px-4 uppercase font-mono">{tkt.paymentStatus}</td>
                    <td className="py-2.5 px-4 uppercase font-semibold">{tkt.entryStatus}</td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => openScannerWithPayload(tkt.qrPayload)}
                        className="text-[#2563EB] font-semibold hover:underline cursor-pointer"
                      >
                        Load in Scanner
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="py-3 px-4 font-semibold">User</th>
                <th className="py-3 px-4 font-semibold">Role</th>
                <th className="py-3 px-4 font-semibold">Country</th>
                <th className="py-3 px-4 font-semibold">KYC</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {users.map((u) => (
                <tr key={u.uid} className="hover:bg-slate-50">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#09142B]">{u.fullName}</div>
                    <div className="text-slate-500">{u.email}</div>
                  </td>
                  <td className="py-3 px-4 font-mono">{u.role}</td>
                  <td className="py-3 px-4">{u.country}</td>
                  <td className="py-3 px-4 uppercase">{u.kycStatus}</td>
                  <td className="py-3 px-4 uppercase font-semibold">{u.status}</td>
                  <td className="py-3 px-4 text-right space-x-3">
                    {u.kycStatus !== 'verified' && (
                      <button type="button" onClick={() => verifyUserKyc(u)} className="text-[#2563EB] font-semibold hover:underline cursor-pointer">
                        Verify KYC
                      </button>
                    )}
                    <button type="button" onClick={() => toggleUserSuspension(u)} className="text-red-600 font-semibold hover:underline cursor-pointer">
                      {u.status === 'suspended' ? 'Activate' : 'Suspend'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'organizers' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          {organizers.map((org) => (
            <div key={org.id} className="py-3 border-b border-slate-100 last:border-0 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div>
                <div className="font-bold text-sm text-[#09142B]">{org.organizationName}</div>
                <div className="text-slate-500">
                  {org.country} · Plan: {org.subscriptionPlan} · Limit: {org.eventLimit} events · Status: {org.approvalStatus}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => updateOrganizerApproval(org, 'approved')}
                  className="px-3 py-1.5 bg-emerald-700 text-white font-semibold rounded-md cursor-pointer"
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => updateOrganizerApproval(org, 'suspended')}
                  className="px-3 py-1.5 bg-red-600 text-white font-semibold rounded-md cursor-pointer"
                >
                  Suspend
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'commission' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-xl space-y-4">
          <h2 className="font-display text-lg font-bold text-[#09142B]">Global Platform Commission Engine</h2>
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block text-slate-600 mb-1">Platform Commission (%)</label>
              <input type="number" step="0.1" value={pct} onChange={(e) => setPct(Number(e.target.value))} className="w-full px-3 py-2 font-mono border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">Fixed Ticket Fee (USD)</label>
              <input type="number" step="0.1" value={fixedFee} onChange={(e) => setFixedFee(Number(e.target.value))} className="w-full px-3 py-2 font-mono border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">Default Seller Commission (%)</label>
              <input type="number" step="0.1" value={sellerPct} onChange={(e) => setSellerPct(Number(e.target.value))} className="w-full px-3 py-2 font-mono border border-slate-200 rounded-lg" />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">Withdrawal Fee (%)</label>
              <input type="number" step="0.1" value={withdrawPct} onChange={(e) => setWithdrawPct(Number(e.target.value))} className="w-full px-3 py-2 font-mono border border-slate-200 rounded-lg" />
            </div>
          </div>
          <button
            type="button"
            onClick={saveCommissionSettings}
            className="px-5 py-2.5 bg-[#2563EB] text-white text-xs font-semibold rounded-lg cursor-pointer"
          >
            Save Commission Rules
          </button>
        </div>
      )}

      {tab === 'payouts' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          {payouts.length === 0 ? (
            <p className="text-sm text-slate-500">No payout requests awaiting review.</p>
          ) : (
            payouts.map((p) => (
              <div key={p.id} className="py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div>
                  <div className="font-mono font-bold text-[#09142B]">{p.id} · ${p.netAmount.toFixed(2)} net (${p.amount.toFixed(2)} gross)</div>
                  <div className="text-slate-500">{p.method} · {p.destinationMask} · KYC: {p.kycVerified ? 'Yes' : 'No'} · Status: {p.status}</div>
                </div>
                {p.status === 'pending' && (
                  <div className="flex gap-2">
                    <button type="button" onClick={() => updatePayoutStatus(p, 'paid')} className="px-3 py-1.5 bg-emerald-700 text-white rounded-md font-semibold cursor-pointer">
                      Mark Paid
                    </button>
                    <button type="button" onClick={() => updatePayoutStatus(p, 'rejected')} className="px-3 py-1.5 bg-red-600 text-white rounded-md font-semibold cursor-pointer">
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'countries' && (
        <div className="space-y-6">
          <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
              <h3 className="font-display text-sm font-bold text-[#09142B]">Add / Update Country</h3>
              <div className="grid grid-cols-2 gap-2">
                <input value={newCountryCode} onChange={(e) => setNewCountryCode(e.target.value.toUpperCase())} placeholder="ISO (e.g. TR)" className="px-3 py-2 border border-slate-200 rounded-lg font-mono" />
                <input value={newCountryName} onChange={(e) => setNewCountryName(e.target.value)} placeholder="Country Name" className="px-3 py-2 border border-slate-200 rounded-lg" />
                <input value={newCountryCur} onChange={(e) => setNewCountryCur(e.target.value.toUpperCase())} placeholder="Currency (TRY)" className="px-3 py-2 border border-slate-200 rounded-lg font-mono" />
                <input type="number" value={newCountryTax} onChange={(e) => setNewCountryTax(Number(e.target.value))} placeholder="Tax %" className="px-3 py-2 border border-slate-200 rounded-lg font-mono" />
              </div>
              <button
                type="button"
                onClick={async () => {
                  if (!newCountryCode.trim() || !newCountryName.trim()) return;
                  await adminSaveCountry({
                    id: newCountryCode.trim(),
                    name: newCountryName.trim(),
                    defaultCurrency: newCountryCur.trim() || 'USD',
                    taxRatePct: newCountryTax,
                    supportedPayments: ['stripe', 'local'],
                    enabled: true,
                  });
                  setNewCountryCode('');
                  setNewCountryName('');
                  setMsg('Country configuration saved.');
                }}
                className="px-4 py-2 bg-[#09142B] text-white font-semibold rounded-lg cursor-pointer"
              >
                Save Country
              </button>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
              <h3 className="font-display text-sm font-bold text-[#09142B]">Add / Update Currency</h3>
              <div className="grid grid-cols-2 gap-2">
                <input value={newCurrencyCode} onChange={(e) => setNewCurrencyCode(e.target.value.toUpperCase())} placeholder="Code (e.g. TRY)" className="px-3 py-2 border border-slate-200 rounded-lg font-mono" />
                <input value={newCurrencySymbol} onChange={(e) => setNewCurrencySymbol(e.target.value)} placeholder="Symbol (₺)" className="px-3 py-2 border border-slate-200 rounded-lg" />
                <input value={newCurrencyName} onChange={(e) => setNewCurrencyName(e.target.value)} placeholder="Currency Name" className="px-3 py-2 border border-slate-200 rounded-lg" />
                <input type="number" step="0.01" value={newCurrencyRate} onChange={(e) => setNewCurrencyRate(Number(e.target.value))} placeholder="Rate to 1 USD" className="px-3 py-2 border border-slate-200 rounded-lg font-mono" />
              </div>
              <button
                type="button"
                onClick={async () => {
                  if (!newCurrencyCode.trim() || !newCurrencyName.trim()) return;
                  await adminSaveCurrency({
                    id: newCurrencyCode.trim(),
                    symbol: newCurrencySymbol.trim() || newCurrencyCode.trim(),
                    name: newCurrencyName.trim(),
                    rateToUsd: Math.max(0.001, newCurrencyRate),
                    enabled: true,
                  });
                  setNewCurrencyCode('');
                  setNewCurrencyName('');
                  setNewCurrencySymbol('');
                  setMsg('Currency exchange rate saved.');
                }}
                className="px-4 py-2 bg-[#2563EB] text-white font-semibold rounded-lg cursor-pointer"
              >
                Save Currency
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-semibold">Country</th>
                  <th className="py-3 px-4 font-semibold">Currency</th>
                  <th className="py-3 px-4 font-semibold">Tax Rate</th>
                  <th className="py-3 px-4 font-semibold">Legal Payment Gateways</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {countries.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3 px-4 font-semibold text-[#09142B]">{c.name} ({c.id})</td>
                    <td className="py-3 px-4 font-mono">{c.defaultCurrency}</td>
                    <td className="py-3 px-4 font-mono tabular-nums">{c.taxRatePct}%</td>
                    <td className="py-3 px-4">{c.supportedPayments.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-2 text-xs font-mono">
          {auditLogs.length === 0 ? (
            <p className="text-slate-500 font-sans">No security or financial audit logs recorded yet.</p>
          ) : (
            auditLogs.map((log) => (
              <div key={log.id} className="py-2 border-b border-slate-100 flex justify-between gap-4">
                <span>[{log.severity.toUpperCase()}] {log.action} · {log.targetCollection}/{log.targetId} — {log.details}</span>
                <span className="text-slate-400 shrink-0">{new Date(log.createdAt).toLocaleString()}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
