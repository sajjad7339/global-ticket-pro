import { useEffect, useRef, useState } from 'react';
import { collection, doc, getDocs, query, updateDoc, where } from 'firebase/firestore';
import jsQR from 'jsqr';
import { Camera, CheckCircle2, CloudOff, RefreshCw, ShieldAlert, Upload, Wifi } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { db, formatPermissionError, signInWithGooglePopup } from '../lib/firebase';
import { verifyAndCheckInTicket } from '../services/firestoreService';
import type { TicketRecord } from '../types/models';
import { validateRequiredText } from '../utils/formValidation';
import {
  FieldErrorText,
  FieldStatusIcon,
  getValidatedInputClass,
  RequiredMark,
} from './ValidationIndicator';

const OFFLINE_CACHE_KEY = 'gtp_offline_tickets_cache';
const OFFLINE_QUEUE_KEY = 'gtp_offline_checkin_queue';

export function QrScannerView() {
  const { firebaseUser, events, isAdmin, scannerPrefill, setScannerPrefill } = useApp();
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [manualPayload, setManualPayload] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [offlineMode, setOfflineMode] = useState(!navigator.onLine);
  const [scanHistory, setScanHistory] = useState<
    { at: string; ok: boolean; status: string; ticketNumber?: string; holder?: string; message: string }[]
  >([]);
  const [cachedTickets, setCachedTickets] = useState<TicketRecord[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(OFFLINE_CACHE_KEY) || '[]') as TicketRecord[];
    } catch {
      return [];
    }
  });
  const [pendingQueue, setPendingQueue] = useState<{ ticketId: string; scannedAt: string }[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]') as { ticketId: string; scannedAt: string }[];
    } catch {
      return [];
    }
  });
  const [scanResult, setScanResult] = useState<{
    ok: boolean;
    status: string;
    message: string;
    ticket?: TicketRecord;
  } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (scannerPrefill) {
      setManualPayload(scannerPrefill);
      setScannerPrefill('');
    }
  }, [scannerPrefill, setScannerPrefill]);

  useEffect(() => {
    const onOnline = () => setOfflineMode(false);
    const onOffline = () => setOfflineMode(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      stopCamera();
    };
  }, []);

  const stopCamera = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraActive(false);
  };

  const processQrString = async (payload: string) => {
    if (!payload.trim()) return;
    stopCamera();

    // Offline verification path using synchronized local ticket cache
    if (offlineMode) {
      try {
        const parsed = JSON.parse(payload) as { tid?: string; eid?: string };
        const cached = cachedTickets.find((t) => t.id === parsed.tid || t.ticketNumber === payload.trim());
        if (!cached) {
          setScanResult({ ok: false, status: 'not_found', message: 'Ticket not in offline sync manifest.' });
          return;
        }
        if (selectedEventId && cached.eventId !== selectedEventId) {
          setScanResult({ ok: false, status: 'wrong_event', message: 'Ticket belongs to another event.' });
          return;
        }
        if (cached.entryStatus === 'used') {
          setScanResult({ ok: false, status: 'already_used', ticket: cached, message: 'Duplicate entry blocked (Offline Check).' });
          return;
        }
        const now = new Date().toISOString();
        const updated = cachedTickets.map((t) => (t.id === cached.id ? { ...t, entryStatus: 'used' as const, scannedAt: now } : t));
        setCachedTickets(updated);
        localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(updated));
        const nextQueue = [...pendingQueue, { ticketId: cached.id, scannedAt: now }];
        setPendingQueue(nextQueue);
        localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(nextQueue));
        setScanResult({ ok: true, status: 'admitted', ticket: cached, message: `Offline entry approved for ${cached.customerName}. Queued for sync.` });
      } catch {
        setScanResult({ ok: false, status: 'invalid_signature', message: 'Invalid QR code payload.' });
      }
      return;
    }

    // Online verification via HMAC server + Firestore atomic update
    try {
      const res = await verifyAndCheckInTicket(payload, selectedEventId || undefined);
      setScanResult(res);
      setScanHistory((prev) => [
        {
          at: new Date().toLocaleTimeString(),
          ok: res.ok,
          status: res.status,
          ticketNumber: res.ticket?.ticketNumber,
          holder: res.ticket?.customerName,
          message: res.message,
        },
        ...prev.slice(0, 9),
      ]);
    } catch (err) {
      const readable = formatPermissionError(err, 'Ticket verification failed.');
      setScanResult({ ok: false, status: 'permission_denied', message: readable });
      setScanHistory((prev) => [
        {
          at: new Date().toLocaleTimeString(),
          ok: false,
          status: 'permission_denied',
          message: readable,
        },
        ...prev.slice(0, 9),
      ]);
    }
  };

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play();
          scanLoop();
        }
      }, 100);
    } catch {
      setScanResult({
        ok: false,
        status: 'camera_error',
        message: 'Camera permission unavailable. Upload a QR image or paste the ticket QR payload below.',
      });
    }
  };

  const scanLoop = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !streamRef.current) return;
    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      canvas.height = video.videoHeight;
      canvas.width = video.videoWidth;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height);
        if (code?.data) {
          processQrString(code.data);
          return;
        }
      }
    }
    rafRef.current = requestAnimationFrame(scanLoop);
  };

  const handleUploadQrImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(data.data, data.width, data.height);
      if (decoded?.data) {
        processQrString(decoded.data);
      } else {
        setScanResult({ ok: false, status: 'decode_failed', message: 'No readable QR code found in uploaded image.' });
      }
    };
    img.src = URL.createObjectURL(file);
  };

  const syncOfflineManifest = async () => {
    if (!firebaseUser) return;
    try {
      const q = isAdmin
        ? query(collection(db, 'tickets'))
        : query(collection(db, 'tickets'), where('organizerId', '==', firebaseUser.uid));
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => d.data() as TicketRecord);
      setCachedTickets(list);
      localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(list));

      // Flush any queued offline check-ins
      let syncedCount = 0;
      let failedCount = 0;
      if (pendingQueue.length > 0 && navigator.onLine) {
        for (const item of pendingQueue) {
          try {
            await updateDoc(doc(db, 'tickets', item.ticketId), {
              entryStatus: 'used',
              scannedAt: item.scannedAt,
              scannedBy: firebaseUser.uid,
              updatedAt: new Date().toISOString(),
            });
            syncedCount++;
          } catch {
            failedCount++;
          }
        }
        if (failedCount === 0) {
          setPendingQueue([]);
          localStorage.removeItem(OFFLINE_QUEUE_KEY);
        }
      }

      setScanResult({
        ok: failedCount === 0,
        status: failedCount === 0 ? 'synced' : 'permission_denied',
        message:
          failedCount > 0
            ? `Synced ${list.length} ticket(s), ${syncedCount} check-in(s) uploaded, ${failedCount} failed permission check (organizer/admin required).`
            : `Synchronized ${list.length} ticket records for offline gate verification.`,
      });
    } catch (err) {
      setScanResult({
        ok: false,
        status: 'permission_denied',
        message: formatPermissionError(err, 'Failed to synchronize gate manifest.'),
      });
    }
  };

  if (!firebaseUser) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <h2 className="font-display text-2xl font-bold text-[#09142B]">Gate QR Verification Scanner</h2>
        <button
          type="button"
          onClick={() => signInWithGooglePopup()}
          className="px-6 py-2.5 bg-[#2563EB] text-white text-sm font-semibold rounded-lg cursor-pointer"
        >
          Sign In as Gate Staff / Organizer
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 pb-24 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#09142B]">Entrance QR Code Scanner</h1>
          <p className="text-sm text-slate-500">
            Cryptographic signature verification, duplicate-entry lock, and offline gate sync.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOfflineMode(!offlineMode)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
              offlineMode ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-white border-slate-200 text-slate-700'
            }`}
          >
            {offlineMode ? <CloudOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
            {offlineMode ? 'Offline Mode Active' : 'Online Live Mode'}
          </button>
          <button
            type="button"
            onClick={syncOfflineManifest}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#09142B] text-white rounded-lg cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Sync Gate Data ({cachedTickets.length})
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Filter Gate to Event (Optional)</label>
            <select
              value={selectedEventId}
              onChange={(e) => setSelectedEventId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            >
              <option value="">All Organizer Events</option>
              {events.map((evt) => (
                <option key={evt.id} value={evt.id}>{evt.title}</option>
              ))}
            </select>
          </div>

          <div className="aspect-[4/3] bg-[#09142B] rounded-xl overflow-hidden flex items-center justify-center relative">
            {cameraActive ? (
              <>
                <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
                <canvas ref={canvasRef} className="hidden" />
              </>
            ) : (
              <div className="text-center text-slate-300 p-6 space-y-3">
                <Camera className="w-10 h-10 mx-auto text-[#EAB308]" />
                <p className="text-xs">Start camera to scan QR codes directly at the venue entrance.</p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {!cameraActive ? (
              <button
                type="button"
                onClick={startCamera}
                className="flex-1 py-2.5 bg-[#2563EB] text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                Start Camera Scanner
              </button>
            ) : (
              <button
                type="button"
                onClick={stopCamera}
                className="flex-1 py-2.5 bg-red-600 text-white text-xs font-semibold rounded-lg cursor-pointer"
              >
                Stop Camera
              </button>
            )}

            <label className="inline-flex items-center gap-1.5 px-4 py-2.5 border border-slate-200 text-xs font-semibold rounded-lg hover:bg-slate-50 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Upload QR Image
              <input type="file" accept="image/*" onChange={handleUploadQrImage} className="hidden" />
            </label>
          </div>
        </div>

        <div className="lg:col-span-6 space-y-5">
          {(() => {
            const payloadVal = validateRequiredText(manualPayload, 'QR payload or Ticket ID', 3, 2000);
            return (
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                <h2 className="font-display text-base font-bold text-[#09142B]">
                  Verify QR Payload or Ticket ID <RequiredMark />
                </h2>
                <div>
                  <div className="relative">
                    <textarea
                      rows={3}
                      required
                      value={manualPayload}
                      onChange={(e) => setManualPayload(e.target.value)}
                      placeholder='Paste QR JSON payload ({"v":1,"tid":...}) OR Ticket Number (e.g. GTP-...)'
                      className={getValidatedInputClass(payloadVal, 'w-full p-3 text-xs font-mono border rounded-lg focus:outline-none transition-colors')}
                    />
                    <FieldStatusIcon validation={payloadVal} multiline />
                  </div>
                  <FieldErrorText validation={payloadVal} />
                </div>
                <button
                  type="button"
                  disabled={!payloadVal.valid}
                  onClick={() => processQrString(manualPayload)}
                  className="w-full py-2.5 bg-[#09142B] text-white text-xs font-semibold rounded-lg hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed cursor-pointer"
                >
                  Verify & Admit Holder
                </button>
              </div>
            );
          })()}

          {scanResult && (
            <div
              className={`border rounded-xl p-5 space-y-2 ${
                scanResult.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-sm">
                {scanResult.ok ? <CheckCircle2 className="w-5 h-5 text-emerald-700" /> : <ShieldAlert className="w-5 h-5 text-red-700" />}
                <span className="uppercase">{scanResult.status.replace('_', ' ')}</span>
              </div>
              <p className="text-xs">{scanResult.message}</p>
              {scanResult.ticket && (
                <div className="pt-2 border-t border-black/10 text-xs font-mono space-y-0.5">
                  <div>Ticket: {scanResult.ticket.ticketNumber}</div>
                  <div>Holder: {scanResult.ticket.customerName}</div>
                  <div>Tier: {scanResult.ticket.ticketTypeName}</div>
                  <div>Event: {scanResult.ticket.eventTitle}</div>
                </div>
              )}
            </div>
          )}

          {scanHistory.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
              <h3 className="font-display text-sm font-bold text-[#09142B]">Gate Check-In Log</h3>
              <div className="divide-y divide-slate-100 text-xs">
                {scanHistory.map((item, idx) => (
                  <div key={idx} className="py-2 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-[#09142B] truncate">
                        {item.ticketNumber || 'QR Scan'} · {item.holder || item.status}
                      </div>
                      <div className="text-slate-500 truncate">{item.message}</div>
                    </div>
                    <span className={`font-mono font-bold uppercase shrink-0 ${item.ok ? 'text-emerald-700' : 'text-red-600'}`}>
                      {item.at}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
