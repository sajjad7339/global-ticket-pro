import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { getRuleCategoryLabel, isRtlLanguage, t, translateRuleContent } from '../i18n/translations';
import type { EventRule, LanguageCode, TicketRecord } from '../types/models';

export async function generateQrDataUrl(payload: string): Promise<string> {
  return QRCode.toDataURL(payload, {
    width: 320,
    margin: 2,
    color: {
      dark: '#09142B',
      light: '#FFFFFF',
    },
    errorCorrectionLevel: 'M',
  });
}

export function buildRulesSummaryText(rules: EventRule[], lang: LanguageCode = 'en'): string {
  return rules
    .slice(0, 8)
    .map((r) => {
      const cat = getRuleCategoryLabel(r.category, lang);
      const { title, description } = translateRuleContent(r, lang);
      const extras: string[] = [];
      if (typeof r.minimumAge === 'number' && r.minimumAge > 0) extras.push(`${r.minimumAge}+`);
      if (r.prohibitedItems && r.prohibitedItems.length > 0) {
        extras.push(`${t(lang, 'prohibitedItemsLabel')}: ${r.prohibitedItems.slice(0, 6).join(', ')}`);
      }
      return `[${cat}] ${title}: ${description}${extras.length ? ` (${extras.join(' | ')})` : ''}`;
    })
    .join('\n')
    .slice(0, 1950);
}

function wrapCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      // Handle CJK or unbroken strings cleanly
      if (ctx.measureText(word).width > maxWidth) {
        let chunk = '';
        for (const ch of word) {
          if (ctx.measureText(chunk + ch).width > maxWidth) {
            if (chunk) lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function renderRulesBlockToDataUrl(
  heading: string,
  confirmedNotice: string,
  lines: { label: string; body: string }[],
  rtl: boolean
): { dataUrl: string; heightMm: number } | null {
  if (typeof document === 'undefined' || lines.length === 0) return null;
  const widthPx = 1040;
  const padX = 28;
  const maxTextW = widthPx - padX * 2;

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return null;

  const prepared: { label: string; wrappedBody: string[] }[] = [];
  let totalH = 74;
  mCtx.font = '400 18px system-ui, -apple-system, "Segoe UI", sans-serif';
  for (const item of lines) {
    const wrapped = wrapCanvasText(mCtx, item.body, maxTextW);
    prepared.push({ label: item.label, wrappedBody: wrapped });
    totalH += 26 + wrapped.length * 24 + 14;
  }
  totalH += 16;

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = totalH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, widthPx, totalH);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, widthPx - 2, totalH - 2);

  ctx.fillStyle = '#09142B';
  ctx.fillRect(0, 0, widthPx, 46);

  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.textAlign = rtl ? 'right' : 'left';
  const anchorX = rtl ? widthPx - padX : padX;

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 20px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText(heading, anchorX, 30);

  if (confirmedNotice) {
    ctx.fillStyle = '#FDE047';
    ctx.font = '600 14px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = rtl ? 'left' : 'right';
    ctx.fillText(confirmedNotice, rtl ? padX : widthPx - padX, 29);
    ctx.textAlign = rtl ? 'right' : 'left';
  }

  let y = 74;
  for (const entry of prepared) {
    ctx.fillStyle = '#1D4ED8';
    ctx.font = '700 17px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillText(entry.label, anchorX, y);
    y += 24;

    ctx.fillStyle = '#334155';
    ctx.font = '400 17px system-ui, -apple-system, "Segoe UI", sans-serif';
    for (const line of entry.wrappedBody) {
      ctx.fillText(line, anchorX, y);
      y += 23;
    }
    y += 12;
  }

  const widthMm = 174;
  const heightMm = Math.min(125, (totalH / widthPx) * widthMm);
  return { dataUrl: canvas.toDataURL('image/png'), heightMm };
}

export async function downloadTicketPdf(
  ticket: TicketRecord,
  eventRules?: EventRule[],
  language: LanguageCode = 'en'
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const qrDataUrl = await generateQrDataUrl(ticket.qrPayload);

  // Header band in Dark Navy
  doc.setFillColor(9, 20, 43);
  doc.rect(0, 0, 210, 40, 'F');

  // Gold accent rule
  doc.setFillColor(200, 146, 20);
  doc.rect(0, 40, 210, 2, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(20);
  doc.text('GLOBAL TICKET PRO', 18, 19);
  doc.setFontSize(10);
  doc.setTextColor(203, 213, 225);
  doc.text('OFFICIAL VERIFIED EVENT PASS', 18, 28);

  // Ticket Number & Status
  doc.setTextColor(9, 20, 43);
  doc.setFontSize(16);
  doc.text(ticket.eventTitle, 18, 56, { maxWidth: 174 });

  doc.setFontSize(10.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Tier: ${ticket.ticketTypeName}`, 18, 70);
  doc.text(`Date: ${ticket.eventDate}`, 18, 77);
  doc.text(`Venue: ${ticket.venue}`, 18, 84, { maxWidth: 110 });
  doc.text(`Attendee: ${ticket.customerName}`, 18, 95);
  doc.text(`Ticket ID: ${ticket.ticketNumber}`, 18, 102);
  doc.text(`Payment: ${ticket.paymentStatus.toUpperCase()} (${ticket.currency} ${ticket.price.toFixed(2)})`, 18, 109);
  doc.text(`Entry Status: ${ticket.entryStatus.toUpperCase()}`, 18, 116);
  doc.text(`Issued: ${new Date(ticket.purchasedAt).toLocaleString()}`, 18, 123);

  // QR Code Box
  doc.setDrawColor(203, 213, 225);
  doc.rect(134, 64, 58, 66);
  doc.addImage(qrDataUrl, 'PNG', 138, 68, 50, 50);
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('SCAN AT GATE ENTRANCE', 143, 124);

  // Verification Signature Footer line
  doc.setDrawColor(226, 232, 240);
  doc.line(18, 136, 192, 136);
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Cryptographic Signature: ${ticket.qrSignature.slice(0, 48)}...`, 18, 142);

  // Render multilingual Event Rules & Policies block
  const ruleLines: { label: string; body: string }[] = [];
  if (eventRules && eventRules.length > 0) {
    for (const r of eventRules.slice(0, 6)) {
      const cat = getRuleCategoryLabel(r.category, language);
      const localized = translateRuleContent(r, language);
      let body = localized.description;
      if (typeof r.minimumAge === 'number' && r.minimumAge > 0) {
        body += ` (${t(language, 'ageRestriction')}: ${r.minimumAge}+)`;
      }
      if (r.prohibitedItems && r.prohibitedItems.length > 0) {
        body += ` · ${t(language, 'prohibitedItemsLabel')}: ${r.prohibitedItems.slice(0, 6).join(', ')}`;
      }
      ruleLines.push({ label: `${cat} — ${localized.title}`, body });
    }
  } else if (ticket.rulesSummary) {
    for (const rawLine of ticket.rulesSummary.split('\n').slice(0, 6)) {
      const idx = rawLine.indexOf(':');
      if (idx > 0) {
        ruleLines.push({ label: rawLine.slice(0, idx), body: rawLine.slice(idx + 1).trim() });
      } else if (rawLine.trim()) {
        ruleLines.push({ label: t(language, 'ticketRulesHeading'), body: rawLine.trim() });
      }
    }
  }

  if (ruleLines.length > 0) {
    const rtl = isRtlLanguage(language);
    const confirmedNotice = ticket.acceptedEventRules
      ? `${t(language, 'rulesConfirmedLabel')}${ticket.acceptedRulesAt ? ` (${new Date(ticket.acceptedRulesAt).toLocaleDateString()})` : ''}`
      : '';
    const block = renderRulesBlockToDataUrl(t(language, 'ticketRulesHeading'), confirmedNotice, ruleLines, rtl);
    if (block) {
      doc.addImage(block.dataUrl, 'PNG', 18, 148, 174, block.heightMm);
    }
  } else {
    doc.text('Do not share your QR code. Each ticket admits one holder and becomes invalid once scanned.', 18, 150);
  }

  doc.save(`${ticket.ticketNumber}.pdf`);
}
