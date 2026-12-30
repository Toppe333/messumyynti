import { useEffect, useState } from 'react';
import { ToastProvider } from './components/ui';
import { useCards, useCardsById, useCollections, useOffers, useSales, useSelection } from './hooks';
import { selectionLines } from './lib/calc';
import { CardsView } from './views/CardsView';
import { CollectionsView } from './views/CollectionsView';
import { OffersView } from './views/Offers';
import { SalesView } from './views/SalesView';
import { SelectionBar, SelectionSheet } from './views/SelectionSheet';
import { SettingsView } from './views/SettingsView';

type Tab = 'cards' | 'collections' | 'offers' | 'sales' | 'settings';

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'cards', label: 'Kortit', icon: '🃏' },
  { id: 'collections', label: 'Kokoelmat', icon: '📦' },
  { id: 'offers', label: 'Tarjoukset', icon: '🤝' },
  { id: 'sales', label: 'Myynnit', icon: '🧾' },
  { id: 'settings', label: 'Asetukset', icon: '⚙️' },
];

function Shell() {
  const [tab, setTab] = useState<Tab>('cards');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [offer, setOffer] = useState('');
  const cards = useCards();
  const selection = useSelection();
  const collections = useCollections();
  const sales = useSales();
  const offers = useOffers();
  const cardsById = useCardsById(cards);
  const lines = selection ? selectionLines(selection, cardsById) : [];

  // Tarjous nollautuu, kun valinta tyhjenee.
  useEffect(() => {
    if (lines.length === 0 && offer) setOffer('');
  }, [lines.length, offer]);

  const loading = !cards || !selection || !collections || !sales || !offers;
  const openOffers = offers?.filter((o) => o.status === 'open').length ?? 0;
  // Tarjoukset-välilehti näkyy, kun avoimia tarjouksia on (ja niin kauan kuin se on auki).
  const tabs = TABS.filter((t) => t.id !== 'offers' || openOffers > 0 || tab === 'offers');

  return (
    <div className="app">
      <div className="main-wrap">
        <main className="content">
          {loading ? (
            <p className="muted center">Ladataan…</p>
          ) : tab === 'cards' ? (
            <CardsView cards={cards} collections={collections} selection={selection} onImport={() => setTab('settings')} />
          ) : tab === 'collections' ? (
            <CollectionsView collections={collections} offers={offers} cards={cards} selection={selection} cardsById={cardsById} />
          ) : tab === 'offers' ? (
            <OffersView collections={collections} offers={offers} cardsById={cardsById} />
          ) : tab === 'sales' ? (
            <SalesView sales={sales} />
          ) : (
            <SettingsView cards={cards} collections={collections} />
          )}
        </main>
      </div>
      <SelectionBar lines={lines} onOpen={() => setSheetOpen(true)} />
      <nav className="tabs" aria-label="Näkymät" style={{ gridTemplateColumns: `repeat(${tabs.length}, 1fr)` }}>
        {tabs.map((t) => (
          <button type="button" key={t.id} className={tab === t.id ? 'on' : ''} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
            <span className="tab-icon" aria-hidden>
              {t.icon}
            </span>
            <span className="tab-label">{t.label}</span>
            {t.id === 'offers' && openOffers > 0 && <span className="tab-badge">{openOffers}</span>}
          </button>
        ))}
      </nav>
      {sheetOpen && selection && collections && offers && (
        <SelectionSheet lines={lines} selection={selection} collections={collections} offers={offers} offer={offer} setOffer={setOffer} onClose={() => setSheetOpen(false)} />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  );
}
