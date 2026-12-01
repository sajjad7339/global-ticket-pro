import { useEffect } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { CustomerTicketsView } from './components/CustomerTicketsView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { EventDetailView } from './components/EventDetailView';
import { MarketplaceHome } from './components/MarketplaceHome';
import { Navbar } from './components/Navbar';
import { OrganizerDashboard } from './components/OrganizerDashboard';
import { ProfileAndLegalView } from './components/ProfileAndLegalView';
import { QrScannerView } from './components/QrScannerView';
import { PlayerHubView, SellerDashboard } from './components/SellerAndPlayerViews';
import { AppProvider, useApp } from './context/AppContext';
import { completeBookingTransaction } from './services/firestoreService';

function MainRouter() {
  const { activeView, setActiveView, firebaseUser, profile, events, ticketTypes } = useApp();

  // Verify returning Stripe Checkout session automatically
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get('stripe_session_id');
    const rawDraft = sessionStorage.getItem('gtp_pending_checkout');
    if (!sessionId || !rawDraft || !firebaseUser || !profile) return;

    const finalizeStripe = async () => {
      try {
        const res = await fetch(`/api/payments/stripe/verify?session_id=${encodeURIComponent(sessionId)}`);
        const data = (await res.json()) as { verified?: boolean };
        if (!data.verified) return;

        const draft = JSON.parse(rawDraft);
        const evt = events.find((e) => e.id === draft.eventId);
        const tier = ticketTypes.find((t) => t.id === draft.ticketTypeId);
        if (!evt || !tier) return;

        await completeBookingTransaction({
          event: evt,
          ticketType: tier,
          quantity: draft.quantity,
          customer: profile,
          paymentProvider: 'stripe',
          paymentSessionId: sessionId,
          coupon: draft.coupon,
          sellerId: draft.sellerId,
          acceptedEventRules: Boolean(draft.acceptedEventRules ?? true),
          rulesSummary: draft.rulesSummary,
          financials: draft.financials,
        });
        sessionStorage.removeItem('gtp_pending_checkout');
        window.history.replaceState({}, '', window.location.pathname);
        setActiveView('my_tickets');
      } catch (err) {
        console.error('Stripe finalization error:', err);
      }
    };
    finalizeStripe();
  }, [firebaseUser, profile, events, ticketTypes, setActiveView]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <Navbar />

      <main className="flex-1">
        {activeView === 'home' && <MarketplaceHome mode="home" />}
        {activeView === 'explore' && <MarketplaceHome mode="explore" />}
        {activeView === 'event_detail' && <EventDetailView />}
        {activeView === 'my_tickets' && <CustomerTicketsView />}
        {activeView === 'organizer' && <OrganizerDashboard />}
        {activeView === 'seller' && <SellerDashboard />}
        {activeView === 'players' && <PlayerHubView />}
        {activeView === 'scanner' && <QrScannerView />}
        {activeView === 'admin' && <AdminDashboard />}
        {activeView === 'profile' && <ProfileAndLegalView initialTab="profile" />}
        {activeView === 'legal' && <ProfileAndLegalView initialTab="legal" />}
      </main>

      <footer className="bg-[#09142B] text-slate-300 border-t border-white/10 pb-16 md:pb-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-wrap items-center justify-between gap-6 text-xs">
          <div>
            <span className="font-display font-bold text-white text-sm">Global Ticket Pro</span>
            <p className="text-slate-400 mt-1">
              International event ticketing, tournament registration, and cryptographic QR verification.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button type="button" onClick={() => setActiveView('explore')} className="hover:text-white cursor-pointer">
              Explore
            </button>
            <button type="button" onClick={() => setActiveView('my_tickets')} className="hover:text-white cursor-pointer">
              My Tickets
            </button>
            <button type="button" onClick={() => setActiveView('organizer')} className="hover:text-white cursor-pointer">
              Organize
            </button>
            <button type="button" onClick={() => setActiveView('seller')} className="hover:text-white cursor-pointer">
              Seller Desk
            </button>
            <button type="button" onClick={() => setActiveView('scanner')} className="hover:text-white cursor-pointer">
              QR Gate Scanner
            </button>
            <button type="button" onClick={() => setActiveView('admin')} className="hover:text-white cursor-pointer">
              Admin
            </button>
            <button type="button" onClick={() => setActiveView('legal')} className="hover:text-white cursor-pointer">
              Terms, Privacy & Refund Policy
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <MainRouter />
      </AppProvider>
    </ErrorBoundary>
  );
}
