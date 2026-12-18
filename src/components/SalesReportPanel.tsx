import { useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import { BarChart3, Calendar, Download, FileSpreadsheet } from 'lucide-react';
import { formatCurrencyValue } from '../i18n/translations';
import type { BookingRecord, CurrencyConfig, EventItem } from '../types/models';

interface SalesReportPanelProps {
  title: string;
  subtitle: string;
  bookings: BookingRecord[];
  events: EventItem[];
  selectedCurrency: string;
  currencies: CurrencyConfig[];
  modeContext?: 'organizer' | 'seller' | 'admin';
}

interface PeriodBucket {
  period: string;
  orders: number;
  tickets: number;
  grossUsd: number;
  platformFeeUsd: number;
  sellerCommUsd: number;
  netUsd: number;
}

export function SalesReportPanel({
  title,
  subtitle,
  bookings,
  events,
  selectedCurrency,
  currencies,
  modeContext = 'organizer',
}: SalesReportPanelProps) {
  const [granularity, setGranularity] = useState<'daily' | 'monthly'>('daily');
  const [eventFilter, setEventFilter] = useState<string>('ALL');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'confirmed' | 'refunded'>('all');

  const eventMap = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);

  const filteredBookings = useMemo(() => {
    return bookings.filter((b) => {
      if (eventFilter !== 'ALL' && b.eventId !== eventFilter) return false;
      if (statusFilter === 'confirmed' && b.status !== 'confirmed') return false;
      if (statusFilter === 'refunded' && b.status !== 'refunded' && b.status !== 'refund_requested') return false;
      if (dateFilter) {
        const created = b.createdAt || '';
        const key = granularity === 'daily' ? created.slice(0, 10) : created.slice(0, 7);
        if (!key.startsWith(dateFilter)) return false;
      }
      return true;
    });
  }, [bookings, eventFilter, statusFilter, dateFilter, granularity]);

  const buckets = useMemo<PeriodBucket[]>(() => {
    const map = new Map<string, PeriodBucket>();
    for (const b of filteredBookings) {
      const created = b.createdAt || '';
      const period = (granularity === 'daily' ? created.slice(0, 10) : created.slice(0, 7)) || 'unknown';
      const existing = map.get(period) || {
        period,
        orders: 0,
        tickets: 0,
        grossUsd: 0,
        platformFeeUsd: 0,
        sellerCommUsd: 0,
        netUsd: 0,
      };
      existing.orders += 1;
      existing.tickets += b.quantity;
      if (b.status !== 'refunded' && b.status !== 'cancelled') {
        existing.grossUsd += b.totalAmount;
        existing.platformFeeUsd += b.platformFee ?? 0;
        existing.sellerCommUsd += b.sellerCommission ?? 0;
        existing.netUsd +=
          modeContext === 'seller'
            ? (b.sellerCommission ?? 0)
            : modeContext === 'admin'
              ? (b.platformFee ?? 0)
              : (b.organizerNet ?? b.totalAmount);
      }
      map.set(period, existing);
    }
    return Array.from(map.values()).sort((a, b) => a.period.localeCompare(b.period));
  }, [filteredBookings, granularity, modeContext]);

  const totals = useMemo(() => {
    return buckets.reduce(
      (acc, row) => ({
        orders: acc.orders + row.orders,
        tickets: acc.tickets + row.tickets,
        grossUsd: acc.grossUsd + row.grossUsd,
        platformFeeUsd: acc.platformFeeUsd + row.platformFeeUsd,
        sellerCommUsd: acc.sellerCommUsd + row.sellerCommUsd,
        netUsd: acc.netUsd + row.netUsd,
      }),
      { orders: 0, tickets: 0, grossUsd: 0, platformFeeUsd: 0, sellerCommUsd: 0, netUsd: 0 }
    );
  }, [buckets]);

  const chartBuckets = buckets.slice(-14);
  const maxChartVal = Math.max(1, ...chartBuckets.map((b) => b.grossUsd || b.tickets));

  const handleExportCsv = () => {
    const header = 'Period,Orders,TicketsSold,GrossUSD,PlatformFeesUSD,SellerCommissionUSD,NetEarningsUSD\n';
    const rows = buckets
      .map(
        (r) =>
          `${r.period},${r.orders},${r.tickets},${r.grossUsd.toFixed(2)},${r.platformFeeUsd.toFixed(2)},${r.sellerCommUsd.toFixed(2)},${r.netUsd.toFixed(2)}`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gtp_${modeContext}_${granularity}_sales_report_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPdf = () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    doc.setFillColor(9, 20, 43);
    doc.rect(0, 0, 595, 84, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.text('Global Ticket Pro — Sales Report', 40, 38);
    doc.setFontSize(10);
    doc.setTextColor(234, 179, 8);
    doc.text(`${title} (${granularity.toUpperCase()}) · Generated ${new Date().toISOString().slice(0, 10)}`, 40, 58);

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(11);
    doc.text(
      `Orders: ${totals.orders}   Tickets: ${totals.tickets}   Gross: $${totals.grossUsd.toFixed(2)}   Net: $${totals.netUsd.toFixed(2)}`,
      40,
      115
    );

    let y = 148;
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('PERIOD           ORDERS   TICKETS   GROSS USD    PLATFORM FEE   SELLER COMM   NET USD', 40, y);
    y += 16;
    doc.setTextColor(15, 23, 42);
    for (const row of buckets.slice(0, 32)) {
      const line = `${row.period.padEnd(15)}  ${String(row.orders).padEnd(7)}  ${String(row.tickets).padEnd(8)}  $${row.grossUsd
        .toFixed(2)
        .padEnd(10)}  $${row.platformFeeUsd.toFixed(2).padEnd(11)}  $${row.sellerCommUsd.toFixed(2).padEnd(10)}  $${row.netUsd.toFixed(2)}`;
      doc.text(line, 40, y);
      y += 16;
      if (y > 780) break;
    }

    doc.save(`gtp_${modeContext}_${granularity}_report.pdf`);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-[#09142B] flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[#2563EB]" />
            {title}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['daily', 'monthly'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => {
                  setGranularity(g);
                  setDateFilter('');
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md capitalize cursor-pointer ${
                  granularity === g ? 'bg-[#09142B] text-white' : 'text-slate-600 hover:text-[#09142B]'
                }`}
              >
                {g} Report
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#09142B] text-white rounded-lg hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            PDF Report
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
        <div>
          <label className="block font-medium text-slate-600 mb-1">Filter by Event</label>
          <select
            value={eventFilter}
            onChange={(e) => setEventFilter(e.target.value)}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-50"
          >
            <option value="ALL">All Events ({events.length})</option>
            {events.map((evt) => (
              <option key={evt.id} value={evt.id}>
                {evt.title}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block font-medium text-slate-600 mb-1">
            {granularity === 'daily' ? 'Specific Day (YYYY-MM-DD)' : 'Specific Month (YYYY-MM)'}
          </label>
          <div className="relative">
            <Calendar className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type={granularity === 'daily' ? 'date' : 'month'}
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="w-full ps-9 pe-3 py-2 border border-slate-200 rounded-lg bg-slate-50 font-mono"
            />
          </div>
        </div>

        <div>
          <label className="block font-medium text-slate-600 mb-1">Order Status</label>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'confirmed' | 'refunded')}
            className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-50"
          >
            <option value="all">All Transactions</option>
            <option value="confirmed">Confirmed Sales Only</option>
            <option value="refunded">Refunded / Requested Only</option>
          </select>
        </div>
      </div>

      {/* KPI Totals */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Gross Sales', value: formatCurrencyValue(totals.grossUsd, selectedCurrency, currencies) },
          { label: 'Tickets Sold', value: totals.tickets.toLocaleString() },
          { label: 'Platform Fees', value: formatCurrencyValue(totals.platformFeeUsd, selectedCurrency, currencies) },
          { label: 'Seller Commissions', value: formatCurrencyValue(totals.sellerCommUsd, selectedCurrency, currencies) },
          {
            label: modeContext === 'seller' ? 'Seller Net Earned' : modeContext === 'admin' ? 'Platform Net' : 'Organizer Net',
            value: formatCurrencyValue(totals.netUsd, selectedCurrency, currencies),
          },
        ].map((k) => (
          <div key={k.label} className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">{k.label}</div>
            <div className="font-mono tabular-nums text-lg font-bold text-[#09142B] mt-1">{k.value}</div>
          </div>
        ))}
      </div>

      {/* Visual SVG Revenue Trend Chart */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-bold text-[#09142B]">
            {granularity === 'daily' ? 'Daily Sales Trend (Last 14 Active Days)' : 'Monthly Revenue Trend'}
          </h3>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {chartBuckets.length} period(s)
          </span>
        </div>

        {chartBuckets.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            No bookings match the selected filters yet. Complete a TEST MODE or Free Entry ticket booking to populate live charts.
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <div className="min-w-[480px] flex items-end gap-3 h-44 pt-4 border-b border-slate-200 px-2">
              {chartBuckets.map((bucket) => {
                const metric = bucket.grossUsd > 0 ? bucket.grossUsd : bucket.tickets;
                const heightPct = Math.max(8, Math.round((metric / maxChartVal) * 100));
                return (
                  <div key={bucket.period} className="flex-1 flex flex-col items-center gap-1.5 group">
                    <div className="text-[11px] font-mono tabular-nums text-slate-600 font-semibold">
                      ${bucket.grossUsd.toFixed(0)}
                    </div>
                    <div className="w-full max-w-[44px] h-28 flex items-end justify-center">
                      <div
                        style={{ height: `${heightPct}%` }}
                        title={`${bucket.period}: $${bucket.grossUsd.toFixed(2)} (${bucket.tickets} tickets)`}
                        className="w-full bg-[#2563EB] group-hover:bg-[#09142B] rounded-t-md transition-all"
                      />
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 truncate max-w-[74px] pb-1">
                      {bucket.period}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Period Breakdown Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
            <tr>
              <th className="py-3 px-4 font-semibold">{granularity === 'daily' ? 'Date' : 'Month'}</th>
              <th className="py-3 px-4 font-semibold text-right">Orders</th>
              <th className="py-3 px-4 font-semibold text-right">Tickets</th>
              <th className="py-3 px-4 font-semibold text-right">Gross Volume</th>
              <th className="py-3 px-4 font-semibold text-right">Platform Fee</th>
              <th className="py-3 px-4 font-semibold text-right">Seller Comm</th>
              <th className="py-3 px-4 font-semibold text-right">Net Revenue</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
            {buckets.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center font-sans text-slate-500">
                  No sales records found for this period.
                </td>
              </tr>
            ) : (
              [...buckets].reverse().map((row) => (
                <tr key={row.period} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-semibold text-[#09142B]">{row.period}</td>
                  <td className="py-3 px-4 text-right">{row.orders}</td>
                  <td className="py-3 px-4 text-right">{row.tickets}</td>
                  <td className="py-3 px-4 text-right">{formatCurrencyValue(row.grossUsd, selectedCurrency, currencies)}</td>
                  <td className="py-3 px-4 text-right text-slate-600">
                    {formatCurrencyValue(row.platformFeeUsd, selectedCurrency, currencies)}
                  </td>
                  <td className="py-3 px-4 text-right text-slate-600">
                    {formatCurrencyValue(row.sellerCommUsd, selectedCurrency, currencies)}
                  </td>
                  <td className="py-3 px-4 text-right font-bold text-emerald-700">
                    {formatCurrencyValue(row.netUsd, selectedCurrency, currencies)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Itemized Orders Ledger */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-display text-sm font-bold text-[#09142B]">Itemized Booking Ledger</h3>
          <span className="text-xs font-mono text-slate-500">{filteredBookings.length} transaction(s)</span>
        </div>
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
            <tr>
              <th className="py-2.5 px-4 font-semibold">Date</th>
              <th className="py-2.5 px-4 font-semibold">Booking ID</th>
              <th className="py-2.5 px-4 font-semibold">Event</th>
              <th className="py-2.5 px-4 font-semibold">Method</th>
              <th className="py-2.5 px-4 font-semibold text-right">Qty</th>
              <th className="py-2.5 px-4 font-semibold text-right">Total</th>
              <th className="py-2.5 px-4 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredBookings.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-6 text-center text-slate-500">
                  No itemized transactions yet.
                </td>
              </tr>
            ) : (
              filteredBookings.slice(0, 50).map((b) => (
                <tr key={b.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-mono text-slate-500">{(b.createdAt || '').slice(0, 10)}</td>
                  <td className="py-2.5 px-4 font-mono text-[#09142B]">{b.id}</td>
                  <td className="py-2.5 px-4 font-medium text-[#09142B] max-w-[200px] truncate">
                    {eventMap.get(b.eventId)?.title || b.eventId}
                  </td>
                  <td className="py-2.5 px-4 uppercase font-mono text-[11px]">{(b.paymentProvider || '').replace(/_/g, ' ')}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{b.quantity ?? 0}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                    {formatCurrencyValue(b.totalAmount ?? 0, selectedCurrency, currencies)}
                  </td>
                  <td className="py-2.5 px-4 capitalize font-semibold">{(b.status || '').replace(/_/g, ' ')}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
