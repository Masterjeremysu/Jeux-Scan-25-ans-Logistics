import React, { useEffect, useMemo, useState } from 'react';
import { InventoryItem, Mission, Distraction, WarehouseLocation } from '../types';
import {
  Printer,
  Filter,
  X,
  Tag,
  Sliders,
  FileText,
  CheckCircle2,
  Sparkles,
  CheckSquare,
  Square,
  QrCode,
  ScanBarcode,
  AlertTriangle,
  Search
} from 'lucide-react';
import { GtStockLabel, BarcodeSymbology, sanitizeForCode128 } from './GtStockLabel';

export interface ZebraFormat {
  id: string;
  name: string;
  width: string;
  height: string;
  desc: string;
}

export const ZEBRA_FORMATS: ZebraFormat[] = [
  { id: '100x50', name: '100 × 50 mm (4" × 2" - Standard Logistique GT)', width: '100mm', height: '50mm', desc: 'Format standard WMS pour casiers, armoires et cartons' },
  { id: '100x38', name: '100 × 38 mm (4" × 1.5" - Rayonnage & Casier)', width: '100mm', height: '38mm', desc: 'Idéal pour façades de tiroirs et alvéoles étroites' },
  { id: '76x51', name: '76 × 51 mm (3" × 2" - Polyvalent Compact)', width: '76mm', height: '51mm', desc: 'Format intermédiaire rouleau thermique' },
  { id: '50x30', name: '50 × 30 mm (2" × 1.2" - Petit Sachet ESD)', width: '50mm', height: '30mm', desc: 'Idéal pour petites pièces détachées et sachets' },
  { id: '102x152', name: '102 × 152 mm (4" × 6" - Fret & Expédition)', width: '102mm', height: '152mm', desc: 'Grand format transporteur pour palettes et colis' }
];

interface PlancheEtiquettesViewProps {
  inventory?: InventoryItem[];
  locations?: WarehouseLocation[];
  missions?: Mission[];
  distractions?: Distraction[];
  goldenTicketBarcode?: string;
  onOpenGoldenTicket?: () => void;
}

export interface BarcodeItem {
  code: string;
  label: string;
  type: string;
  lrCode?: string;
  crLabel?: string;
}

export const PlancheEtiquettesView: React.FC<PlancheEtiquettesViewProps> = ({
  inventory = [],
  locations = [],
  missions = [],
  distractions = [],
  goldenTicketBarcode = 'ART-GT25-VIP',
  onOpenGoldenTicket
}) => {
  const [filterType, setFilterType] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [printerMode, setPrinterMode] = useState<'a4' | 'zebra'>('zebra');
  const [a4Columns, setA4Columns] = useState<2 | 3>(2); // 2 colonnes par défaut en A4 = codes longs 100% scannables
  const [symbology, setSymbology] = useState<BarcodeSymbology>('qr'); // QR Code 2D par défaut : 100% scannable + étiquette design avec le nom
  const [zebraFormatId, setZebraFormatId] = useState<string>('100x50');
  const [selectedCodes, setSelectedCodes] = useState<Set<string>>(new Set());
  const [singleItemToPrint, setSingleItemToPrint] = useState<BarcodeItem | null>(null);

  const activeZebraFormat = useMemo(() => {
    return ZEBRA_FORMATS.find((f) => f.id === zebraFormatId) || ZEBRA_FORMATS[0];
  }, [zebraFormatId]);

  useEffect(() => {
    document.body.classList.remove('diplome-print-mode');
    document.body.classList.remove('printing-single-label');
    document.body.classList.remove('printing-zebra-roll');
    document.body.classList.remove('printing-single-zebra');
    return () => {
      document.body.classList.remove('printing-single-label');
      document.body.classList.remove('printing-zebra-roll');
      document.body.classList.remove('printing-single-zebra');
    };
  }, []);

  // Dynamically compute all barcodes 100% from Supabase (locations, inventory, missions, distractions)
  const allItems = useMemo<BarcodeItem[]>(() => {
    const map = new Map<string, BarcodeItem>();

    // 1. Emplacements depuis la table wms_locations
    if (locations) {
      locations.forEach((loc) => {
        if (!loc.barcode) return;
        map.set(loc.barcode, {
          code: loc.barcode,
          label: loc.label,
          type: 'location',
          lrCode: loc.lrCode || loc.barcode.replace('LOC-', 'LOC_').replace(/[^A-Za-z0-9_]/g, '_'),
          crLabel: loc.crLabel || loc.label.toUpperCase()
        });
      });
    }

    // 2. Articles & emplacements actifs depuis la table wms_inventory
    if (inventory) {
      inventory.forEach((item) => {
        if (item.location && !map.has(item.location)) {
          map.set(item.location, {
            code: item.location,
            label: `Emplacement ${item.location}`,
            type: 'location',
            lrCode: item.location.replace('LOC-', 'LOC_').replace(/[^A-Za-z0-9_]/g, '_'),
            crLabel: item.location.toUpperCase()
          });
        }
        if (item.sku && !map.has(item.sku)) {
          map.set(item.sku, {
            code: item.sku,
            label: `${item.name} [${item.sku}]`,
            type: item.itemType || 'article',
            lrCode: item.lrCode || item.sku.replace('ART-', 'REF_').replace(/[^A-Za-z0-9_]/g, '_'),
            crLabel: item.crLabel || item.name.toUpperCase()
          });
        }
      });
    }

    // 3. Étapes de missions depuis la table wms_missions
    if (missions) {
      missions.forEach((m) => {
        m.steps.forEach((s) => {
          if (s.expectedBarcode && !map.has(s.expectedBarcode)) {
            map.set(s.expectedBarcode, {
              code: s.expectedBarcode,
              label: s.targetLabel || s.expectedBarcode,
              type: s.barcodeType || 'article',
              lrCode: s.lrCode || s.expectedBarcode.replace(/^(ART|LOC)-/, '').replace(/[^A-Za-z0-9_]/g, '_'),
              crLabel: s.crLabel || (s.targetLabel || s.expectedBarcode).toUpperCase()
            });
          }
        });
      });
    }

    // 4. Aléas & distractions depuis la table distractions
    if (distractions && distractions.length > 0) {
      distractions.forEach((d) => {
        if (d.expected_barcode && !map.has(d.expected_barcode)) {
          map.set(d.expected_barcode, {
            code: d.expected_barcode,
            label: `⚡ ALÉA : ${d.barcode_label || d.title}`,
            type: 'seal',
            lrCode: 'ALEA_URG',
            crLabel: (d.barcode_label || d.title).toUpperCase()
          });
        }
      });
    }

    // 5. Ticket d'Or configurable depuis app_config.golden_ticket_barcode
    if (goldenTicketBarcode && !map.has(goldenTicketBarcode)) {
      map.set(goldenTicketBarcode, {
        code: goldenTicketBarcode,
        label: '🎟️ TICKET D\'OR • Archive Collector 25 Ans',
        type: 'golden_ticket',
        lrCode: 'GT_25ANS',
        crLabel: 'TICKET D OR 25 ANS'
      });
    }

    return Array.from(map.values());
  }, [locations, inventory, missions, distractions, goldenTicketBarcode]);

  const items = useMemo(() => {
    let base = allItems;
    if (filterType === 'package_dock') {
      base = allItems.filter((i) => i.type === 'package' || i.type === 'dock');
    } else if (filterType === 'golden_ticket') {
      base = allItems.filter((i) => i.type === 'golden_ticket' || i.code === 'ART-GT25-VIP');
    } else if (filterType !== 'all') {
      base = allItems.filter((i) => i.type === filterType);
    }

    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (i) =>
        i.code.toLowerCase().includes(q) ||
        i.label.toLowerCase().includes(q) ||
        (i.lrCode && i.lrCode.toLowerCase().includes(q)) ||
        (i.crLabel && i.crLabel.toLowerCase().includes(q))
    );
  }, [allItems, filterType, searchQuery]);

  // Counts by type
  const counts = useMemo(() => {
    return {
      all: allItems.length,
      location: allItems.filter((i) => i.type === 'location').length,
      article: allItems.filter((i) => i.type === 'article').length,
      package_dock: allItems.filter((i) => i.type === 'package' || i.type === 'dock').length,
      seal: allItems.filter((i) => i.type === 'seal').length,
      golden_ticket: allItems.filter((i) => i.type === 'golden_ticket' || i.code === 'ART-GT25-VIP').length
    };
  }, [allItems]);

  // Selection helpers
  const toggleSelectCode = (code: string) => {
    setSelectedCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const selectByCategory = (cat: 'visible' | 'none' | 'location' | 'article' | 'package_dock' | 'seal') => {
    if (cat === 'none') {
      setSelectedCodes(new Set());
      return;
    }
    if (cat === 'visible') {
      setSelectedCodes(new Set(items.map((i) => i.code)));
      return;
    }
    setFilterType('all');
    if (cat === 'package_dock') {
      setSelectedCodes(new Set(allItems.filter((i) => i.type === 'package' || i.type === 'dock').map((i) => i.code)));
    } else {
      setSelectedCodes(new Set(allItems.filter((i) => i.type === cat).map((i) => i.code)));
    }
  };

  // How many visible labels will actually be printed
  const effectivePrintCount = useMemo(() => {
    if (selectedCodes.size === 0) return items.length;
    return items.filter((i) => selectedCodes.has(i.code)).length;
  }, [items, selectedCodes]);

  const longCodesCount = useMemo(
    () => items.filter((i) => sanitizeForCode128(i.code).length > 18).length,
    [items]
  );

  // Impression directe de 4 affiches A4 Paysage corporate (ÉTAGÈRE A, ÉTAGÈRE B, LIVRAISON + QR, COLLECTE + QR)
  const handlePrintShelfPosters = () => {
    const win = window.open('', '_blank', 'width=1150,height=800');
    if (!win) {
      alert('Autorisez les fenêtres pop-up pour imprimer les 4 affiches A4 du stand.');
      return;
    }
    const logoUrl = `${window.location.origin}/logo-gt-25ans.png`;
    const deliveryLoc = locations.find((l) => /livraison/i.test(`${l.barcode} ${l.label}`));
    const collectLoc = locations.find((l) => /collecte/i.test(`${l.barcode} ${l.label}`));
    const deliveryCode = deliveryLoc?.barcode || 'LOC-ETAGERE-LIVRAISON';
    const collectCode = collectLoc?.barcode || 'LOC-ETAGERE-COLLECTE';
    const deliveryQrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=360x360&ecc=M&margin=10&data=${encodeURIComponent(deliveryCode)}`;
    const collectQrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=360x360&ecc=M&margin=10&data=${encodeURIComponent(collectCode)}`;

    const html = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <title>Affiches Stand A4 — Étagères A/B & Tables Livraison/Collecte (GT Logistics 25 Ans)</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; background: #f1f5f9; }
    .toolbar { position: sticky; top: 0; z-index: 10; background: #0c1e3a; color: #fff; padding: 12px 20px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .toolbar button { background: #f59e0b; color: #0f172a; border: none; padding: 10px 18px; border-radius: 10px; font-weight: 900; font-size: 14px; cursor: pointer; }
    .poster {
      width: 277mm; height: 190mm; margin: 16px auto; background: #ffffff;
      border: 4px solid #0c1e3a; border-radius: 18px; overflow: hidden;
      display: flex; flex-direction: column; justify-content: space-between;
      page-break-after: always; break-after: page; position: relative;
      box-shadow: 0 20px 40px rgba(15, 23, 42, 0.15);
    }
    .poster:last-of-type { page-break-after: auto; break-after: auto; }
    .top-bar {
      background: #0c1e3a; color: #ffffff; padding: 18px 28px;
      display: flex; align-items: center; justify-content: space-between;
      border-bottom: 6px solid #e30613;
    }
    .brand { display: flex; align-items: center; gap: 16px; }
    .logo-wrap { width: 72px; height: 72px; border-radius: 50%; background: #fff; padding: 4px; display: flex; align-items: center; justify-content: center; }
    .logo-wrap img { width: 100%; height: 100%; object-fit: contain; border-radius: 50%; }
    .brand-title { font-size: 26px; font-weight: 900; letter-spacing: 1px; }
    .brand-sub { font-size: 13px; color: #cbd5e1; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; margin-top: 2px; }
    .edition-pill { background: #f59e0b; color: #0c1e3a; font-weight: 900; font-size: 15px; padding: 8px 18px; border-radius: 999px; letter-spacing: 1.5px; text-transform: uppercase; }
    .center {
      flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center;
      padding: 20px 32px; text-align: center;
    }
    .center-qr {
      flex: 1; display: flex; align-items: center; justify-content: space-between; gap: 32px;
      padding: 22px 44px;
    }
    .qr-text { flex: 1; text-align: left; }
    .qr-card {
      background: #ffffff; border: 4px solid #0c1e3a; border-radius: 20px; padding: 14px;
      display: flex; flex-direction: column; align-items: center; justify-content: center;
      box-shadow: 0 10px 25px rgba(15, 23, 42, 0.12);
    }
    .qr-card img { width: 220px; height: 220px; display: block; image-rendering: pixelated; }
    .qr-code-text {
      margin-top: 8px; font-family: 'Consolas', 'Courier New', monospace;
      font-size: 15px; font-weight: 900; color: #0c1e3a; letter-spacing: 0.5px;
      background: #f1f5f9; padding: 4px 12px; border-radius: 8px; border: 1px solid #cbd5e1;
    }
    .team-badge {
      display: inline-block; font-size: 24px; font-weight: 900; letter-spacing: 2.5px;
      text-transform: uppercase; padding: 10px 30px; border-radius: 999px; color: #ffffff;
      margin-bottom: 16px;
    }
    .shelf-title {
      font-size: 126px; font-weight: 900; line-height: 1; letter-spacing: -2px;
      color: #0c1e3a; text-transform: uppercase;
    }
    .table-title {
      font-size: 74px; font-weight: 900; line-height: 1.02; letter-spacing: -1.5px;
      color: #0c1e3a; text-transform: uppercase;
    }
    .shelf-sub {
      margin-top: 16px; font-size: 23px; font-weight: 800; color: #334155;
      letter-spacing: 0.5px;
    }
    .footer {
      padding: 14px 28px; display: flex; align-items: center; justify-content: space-between;
      font-size: 14px; font-weight: 800; letter-spacing: 1.5px; text-transform: uppercase;
      color: #ffffff;
    }
    .theme-a .team-badge, .theme-a .footer { background: #0284c7; }
    .theme-a .accent-letter { color: #0284c7; }
    .theme-b .team-badge, .theme-b .footer { background: #ea580c; }
    .theme-b .accent-letter { color: #ea580c; }
    .theme-liv .team-badge, .theme-liv .footer { background: #059669; }
    .theme-liv .accent-letter { color: #059669; }
    .theme-col .team-badge, .theme-col .footer { background: #d97706; }
    .theme-col .accent-letter { color: #d97706; }
    @media print {
      body { background: #ffffff; }
      .toolbar { display: none !important; }
      .poster { margin: 0; box-shadow: none; width: 100%; height: 188mm; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <div><strong>🖨️ Pack 4 Affiches Stand A4 Paysage (Étagère A, Étagère B, Table Livraison + QR, Table Collecte + QR)</strong> — Activez « Graphiques d'arrière-plan ».</div>
    <button onclick="window.print()">🖨️ Imprimer les 4 Affiches A4</button>
  </div>

  <section class="poster theme-a">
    <header class="top-bar">
      <div class="brand">
        <div class="logo-wrap"><img src="${logoUrl}" alt="GT Logistics 25 Ans" /></div>
        <div>
          <div class="brand-title">GT LOGISTICS</div>
          <div class="brand-sub">Le Grand Défi Logistique • Stand Officiel</div>
        </div>
      </div>
      <div class="edition-pill">ÉDITION 25 ANS</div>
    </header>
    <main class="center">
      <div class="team-badge">🔵 POSTE 1 • ÉQUIPE BLEUE</div>
      <div class="shelf-title">ÉTAGÈRE <span class="accent-letter">A</span></div>
      <div class="shelf-sub">Zone dédiée Scannette A (Poste 1 Bleu)</div>
    </main>
    <footer class="footer">
      <span>RAYONNAGE A • PICKING • RANGEMENT • CONTRÔLE</span>
      <span>GT LOGISTICS • 25 ANS</span>
    </footer>
  </section>

  <section class="poster theme-b">
    <header class="top-bar">
      <div class="brand">
        <div class="logo-wrap"><img src="${logoUrl}" alt="GT Logistics 25 Ans" /></div>
        <div>
          <div class="brand-title">GT LOGISTICS</div>
          <div class="brand-sub">Le Grand Défi Logistique • Stand Officiel</div>
        </div>
      </div>
      <div class="edition-pill">ÉDITION 25 ANS</div>
    </header>
    <main class="center">
      <div class="team-badge">🟠 POSTE 2 • ÉQUIPE ORANGE</div>
      <div class="shelf-title">ÉTAGÈRE <span class="accent-letter">B</span></div>
      <div class="shelf-sub">Zone dédiée Scannette B (Poste 2 Orange)</div>
    </main>
    <footer class="footer">
      <span>RAYONNAGE B • PICKING • RANGEMENT • CONTRÔLE</span>
      <span>GT LOGISTICS • 25 ANS</span>
    </footer>
  </section>

  <section class="poster theme-liv">
    <header class="top-bar">
      <div class="brand">
        <div class="logo-wrap"><img src="${logoUrl}" alt="GT Logistics 25 Ans" /></div>
        <div>
          <div class="brand-title">GT LOGISTICS</div>
          <div class="brand-sub">Le Grand Défi Logistique • Zone Quai</div>
        </div>
      </div>
      <div class="edition-pill">ÉDITION 25 ANS</div>
    </header>
    <main class="center-qr">
      <div class="qr-text">
        <div class="team-badge">📤 DÉPÔT COMMANDES</div>
        <div class="table-title">TABLE DE <span class="accent-letter">LIVRAISON</span></div>
        <div class="shelf-sub">Déposez ici les pièces prélevées puis flashez le QR Code ci-contre pour valider la livraison.</div>
      </div>
      <div class="qr-card">
        <img src="${deliveryQrUrl}" alt="QR ${deliveryCode}" />
        <div class="qr-code-text">${deliveryCode}</div>
      </div>
    </main>
    <footer class="footer">
      <span>ZONE EXPÉDITION CLIENT • SCAN OBLIGATOIRE</span>
      <span>GT LOGISTICS • 25 ANS</span>
    </footer>
  </section>

  <section class="poster theme-col">
    <header class="top-bar">
      <div class="brand">
        <div class="logo-wrap"><img src="${logoUrl}" alt="GT Logistics 25 Ans" /></div>
        <div>
          <div class="brand-title">GT LOGISTICS</div>
          <div class="brand-sub">Le Grand Défi Logistique • Zone Retours</div>
        </div>
      </div>
      <div class="edition-pill">ÉDITION 25 ANS</div>
    </header>
    <main class="center-qr">
      <div class="qr-text">
        <div class="team-badge">📥 REPRISE & RANGEMENT</div>
        <div class="table-title">TABLE DE <span class="accent-letter">COLLECTE</span></div>
        <div class="shelf-sub">Flashez le QR Code ci-contre puis récupérez les pièces à ranger dans leur bac.</div>
      </div>
      <div class="qr-card">
        <img src="${collectQrUrl}" alt="QR ${collectCode}" />
        <div class="qr-code-text">${collectCode}</div>
      </div>
    </main>
    <footer class="footer">
      <span>ZONE COLLECTE & RETOURS • SCAN OBLIGATOIRE</span>
      <span>GT LOGISTICS • 25 ANS</span>
    </footer>
  </section>

  <script>
    window.addEventListener('load', () => {
      setTimeout(() => window.print(), 500);
    });
  </script>
</body>
</html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  // Impression directe d'un Guide du Joueur A4 Portrait haut en couleur à poser sur le stand / donner aux invités
  const handlePrintPlayerGuide = () => {
    const win = window.open('', '_blank', 'width=920,height=1050');
    if (!win) {
      alert('Autorisez les fenêtres pop-up pour imprimer le Guide Joueur A4.');
      return;
    }
    const logoUrl = `${window.location.origin}/logo-gt-25ans.png`;
    const html = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <title>Guide du Joueur — Le Grand Défi Logistique (GT Logistics 25 Ans)</title>
  <style>
    @page { size: A4 portrait; margin: 8mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; background: #f1f5f9; color: #0f172a; }
    .toolbar { position: sticky; top: 0; z-index: 10; background: #0c1e3a; color: #fff; padding: 12px 20px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .toolbar button { background: #10b981; color: #052e16; border: none; padding: 10px 18px; border-radius: 10px; font-weight: 900; font-size: 14px; cursor: pointer; }
    .page {
      width: 194mm; min-height: 281mm; margin: 16px auto; background: #ffffff;
      border: 3px solid #0c1e3a; border-radius: 18px; overflow: hidden;
      display: flex; flex-direction: column; justify-content: space-between;
      box-shadow: 0 20px 45px rgba(15, 23, 42, 0.14);
    }
    .hero {
      background: linear-gradient(135deg, #0c1e3a 0%, #163360 65%, #1e3a8a 100%);
      color: #ffffff; padding: 18px 24px 16px; border-bottom: 6px solid #e30613;
      display: flex; align-items: center; justify-content: space-between; gap: 16px;
    }
    .hero-left { display: flex; align-items: center; gap: 14px; }
    .logo-wrap { width: 66px; height: 66px; border-radius: 50%; background: #ffffff; padding: 4px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; }
    .logo-wrap img { width: 100%; height: 100%; object-fit: contain; border-radius: 50%; }
    .kicker { display: inline-block; background: #f59e0b; color: #0c1e3a; font-size: 10px; font-weight: 900; letter-spacing: 1.5px; text-transform: uppercase; padding: 3px 10px; border-radius: 999px; margin-bottom: 4px; }
    .hero h1 { font-size: 24px; font-weight: 900; line-height: 1.08; letter-spacing: -0.3px; }
    .hero p { font-size: 12px; color: #cbd5e1; margin-top: 3px; font-weight: 600; }
    .hero-pill { text-align: center; background: rgba(255,255,255,0.12); border: 1.5px solid rgba(255,255,255,0.28); border-radius: 14px; padding: 9px 14px; flex-shrink: 0; }
    .hero-pill .big { font-size: 22px; font-weight: 900; color: #fbbf24; line-height: 1; }
    .hero-pill .small { font-size: 10px; text-transform: uppercase; letter-spacing: 1px; color: #e2e8f0; margin-top: 3px; font-weight: 700; }

    .body { padding: 15px 20px; display: flex; flex-direction: column; gap: 12px; flex: 1; }

    .teams-bar { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .team-card { border-radius: 12px; padding: 9px 14px; display: flex; align-items: center; gap: 10px; color: #ffffff; font-weight: 800; }
    .team-a { background: linear-gradient(135deg, #0284c7, #0369a1); }
    .team-b { background: linear-gradient(135deg, #ea580c, #c2410c); }
    .team-dot { width: 34px; height: 34px; border-radius: 10px; background: rgba(255,255,255,0.22); display: flex; align-items: center; justify-content: center; font-size: 18px; font-weight: 900; flex-shrink: 0; }
    .team-card .t-title { font-size: 13px; text-transform: uppercase; letter-spacing: 0.6px; }
    .team-card .t-sub { font-size: 11px; opacity: 0.94; font-weight: 600; }

    .section-title { font-size: 11.5px; font-weight: 900; text-transform: uppercase; letter-spacing: 1.5px; color: #0c1e3a; display: flex; align-items: center; gap: 8px; }
    .section-title::after { content: ''; flex: 1; height: 2px; background: #e2e8f0; border-radius: 2px; }

    .missions-stack { display: flex; flex-direction: column; gap: 9px; }
    .m-row { border-radius: 14px; padding: 11px 14px; border: 2px solid #e2e8f0; display: grid; grid-template-columns: 155px 1fr; gap: 14px; align-items: center; }
    .m-row.m1 { border-color: #f59e0b; background: #fffbeb; }
    .m-row.m2 { border-color: #10b981; background: #ecfdf5; }
    .m-row.m3 { border-color: #8b5cf6; background: #f5f3ff; }
    .m-left { display: flex; flex-direction: column; gap: 4px; border-right: 1.5px dashed #cbd5e1; padding-right: 12px; }
    .m-badge { font-size: 9.5px; font-weight: 900; text-transform: uppercase; letter-spacing: 1px; padding: 3px 8px; border-radius: 999px; display: inline-block; width: fit-content; color: #fff; }
    .m1 .m-badge { background: #d97706; }
    .m2 .m-badge { background: #059669; }
    .m3 .m-badge { background: #7c3aed; }
    .m-left h3 { font-size: 15px; font-weight: 900; color: #0f172a; line-height: 1.15; }
    .m-left .m-goal { font-size: 10.5px; font-weight: 700; color: #475569; }

    .m-steps { display: flex; flex-direction: column; gap: 4px; }
    .step-line { display: flex; align-items: center; gap: 8px; font-size: 11.5px; font-weight: 600; color: #1e293b; line-height: 1.3; }
    .step-num { width: 19px; height: 19px; border-radius: 50%; font-size: 10.5px; font-weight: 900; color: #fff; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
    .m1 .step-num { background: #d97706; }
    .m2 .step-num { background: #059669; }
    .m3 .step-num { background: #7c3aed; }

    .gesture-box {
      background: #eff6ff; border: 2px solid #3b82f6; border-radius: 14px; padding: 11px 15px;
      display: grid; grid-template-columns: 1fr 1fr; gap: 14px;
    }
    .g-item { display: flex; align-items: flex-start; gap: 10px; }
    .g-icon { width: 32px; height: 32px; border-radius: 10px; background: #1d4ed8; color: #fff; display: flex; align-items: center; justify-content: center; font-size: 15px; font-weight: 900; flex-shrink: 0; }
    .g-item h4 { font-size: 12.5px; font-weight: 900; color: #0c1e3a; line-height: 1.2; }
    .g-item p { font-size: 11px; color: #334155; line-height: 1.35; margin-top: 2px; font-weight: 600; }

    .tips-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
    .tip { border-radius: 12px; padding: 10px 12px; background: #0c1e3a; color: #ffffff; }
    .tip .tip-h { font-size: 11.5px; font-weight: 900; color: #fbbf24; margin-bottom: 3px; }
    .tip p { font-size: 10.5px; color: #e2e8f0; line-height: 1.35; }

    .diploma-banner {
      background: linear-gradient(90deg, #f8fafc 0%, #fef3c7 50%, #f8fafc 100%);
      border: 2px solid #0c1e3a; border-radius: 14px; padding: 10px 14px;
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
    }
    .diploma-banner strong { font-size: 12.5px; color: #0c1e3a; display: block; }
    .diploma-banner span { font-size: 10.5px; color: #334155; font-weight: 600; }
    .tiers { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .tier { font-size: 10px; font-weight: 900; padding: 5px 9px; border-radius: 8px; text-transform: uppercase; letter-spacing: 0.4px; }
    .t-bronze { background: #e2e8f0; color: #0c1e3a; }
    .t-silver { background: #cbd5e1; color: #0f172a; }
    .t-gold { background: #f59e0b; color: #0c1e3a; }

    .footer {
      background: #0c1e3a; color: #ffffff; padding: 11px 22px;
      display: flex; align-items: center; justify-content: space-between;
      font-size: 11px; font-weight: 800; letter-spacing: 0.8px;
    }
    .footer .cta { color: #fbbf24; font-weight: 900; }
    @media print {
      body { background: #ffffff; }
      .toolbar { display: none !important; }
      .page { margin: 0; box-shadow: none; width: 100%; min-height: 279mm; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <div><strong>📖 Guide du Joueur A4 Couleur (Flyer Invités)</strong> — Imprimez en A4 (ou 2 par page A5) avec « Graphiques d'arrière-plan ».</div>
    <button onclick="window.print()">🖨️ Imprimer le Guide Joueur</button>
  </div>

  <div class="page">
    <header class="hero">
      <div class="hero-left">
        <div class="logo-wrap"><img src="${logoUrl}" alt="GT Logistics 25 Ans" /></div>
        <div>
          <span class="kicker">★ Édition 25 Ans • GT Logistics ★</span>
          <h1>LE GRAND DÉFI LOGISTIQUE</h1>
          <p>Testez notre outil WMS en duo ! Rapidité, précision et zéro erreur.</p>
        </div>
      </div>
      <div class="hero-pill">
        <div class="big">3 MIN</div>
        <div class="small">3 Missions • 1 Duo</div>
      </div>
    </header>

    <main class="body">
      <div class="teams-bar">
        <div class="team-card team-a">
          <div class="team-dot">A</div>
          <div>
            <div class="t-title">🔵 Équipe Bleue • Poste 1</div>
            <div class="t-sub">Votre terrain : l'ÉTAGÈRE A + Tables</div>
          </div>
        </div>
        <div class="team-card team-b">
          <div class="team-dot">B</div>
          <div>
            <div class="t-title">🟠 Équipe Orange • Poste 2</div>
            <div class="t-sub">Votre terrain : l'ÉTAGÈRE B + Tables</div>
          </div>
        </div>
      </div>

      <div class="section-title">🎯 Vos 3 Missions pas-à-pas (très simple !)</div>

      <div class="missions-stack">
        <div class="m-row m1">
          <div class="m-left">
            <span class="m-badge">Mission 1 / 3</span>
            <h3>📥 Collecte & Rangement</h3>
            <span class="m-goal">Ranger 2 pièces de la table dans leur bac</span>
          </div>
          <div class="m-steps">
            <div class="step-line"><span class="step-num">1</span><span>Allez à la <strong>Table de Collecte</strong> et flashez son QR Code.</span></div>
            <div class="step-line"><span class="step-num">2</span><span>Prenez la pièce indiquée sur la table et <strong>flashez la pièce</strong>.</span></div>
            <div class="step-line"><span class="step-num">3</span><span>Posez-la dans son bac en rayon et <strong>flashez le bac</strong> <em>(à faire pour 2 pièces)</em>.</span></div>
          </div>
        </div>

        <div class="m-row m2">
          <div class="m-left">
            <span class="m-badge">Mission 2 / 3</span>
            <h3>📤 Livraison Client</h3>
            <span class="m-goal">Prélever 2 pièces en rayon vers la table</span>
          </div>
          <div class="m-steps">
            <div class="step-line"><span class="step-num">1</span><span>Allez devant le bac affiché sur votre écran et <strong>flashez le bac</strong>.</span></div>
            <div class="step-line"><span class="step-num">2</span><span>Sortez la pièce du bac et <strong>flashez la pièce</strong> <em>(à faire pour 2 pièces)</em>.</span></div>
            <div class="step-line"><span class="step-num">3</span><span>Déposez les 2 pièces sur la <strong>Table de Livraison</strong> et <strong>flashez son QR Code</strong>.</span></div>
          </div>
        </div>

        <div class="m-row m3">
          <div class="m-left">
            <span class="m-badge">Mission 3 / 3</span>
            <h3>🔍 Contrôle Qualité</h3>
            <span class="m-goal">Vérifier 2 pièces sans les déplacer</span>
          </div>
          <div class="m-steps">
            <div class="step-line"><span class="step-num">1</span><span>Allez devant le bac indiqué et <strong>flashez le bac</strong>.</span></div>
            <div class="step-line"><span class="step-num">2</span><span><strong>Flashez la pièce SUR PLACE</strong> et laissez-la dans son bac <em>(pour 2 pièces)</em>.</span></div>
            <div class="step-line"><span class="step-num">3</span><span><strong>Mission accomplie !</strong> Votre score final s'affiche en direct sur le Grand Écran.</span></div>
          </div>
        </div>
      </div>

      <div class="section-title">⚡ Comment scanner avec la scannette Zebra ?</div>

      <div class="gesture-box">
        <div class="g-item">
          <div class="g-icon">📷</div>
          <div>
            <h4>Bouton bleu « Caméra » (Rapide)</h4>
            <p>Appuyez sur <strong>FLASHER AVEC LA CAMÉRA</strong> et visez le QR Code : détection instantanée sur tous les bacs et pièces !</p>
          </div>
        </div>
        <div class="g-item">
          <div class="g-icon">⚡</div>
          <div>
            <h4>Ou gâchette laser Zebra</h4>
            <p>Suivez l'étape en surbrillance à l'écran : le terminal vous indique toujours si vous devez flasher un <strong>Bac</strong>, une <strong>Pièce</strong> ou une <strong>Table</strong>.</p>
          </div>
        </div>
      </div>

      <div class="section-title">🏆 3 Astuces pour viser la 1re place</div>

      <div class="tips-grid">
        <div class="tip">
          <div class="tip-h">⚡ Scan Éclair (+100 pts)</div>
          <p>Validez chaque étape en moins de 6 secondes pour décrocher le bonus vitesse maximal !</p>
        </div>
        <div class="tip">
          <div class="tip-h">🔥 Combo Sans Faute</div>
          <p>Enchaînez les bons scans pour multiplier vos points ! Un mauvais code retire 50 pts.</p>
        </div>
        <div class="tip">
          <div class="tip-h">🤝 Jouez en Binôme !</div>
          <p>L'un repère déjà le « Bac suivant » affiché sur l'écran pendant que l'autre flashe la pièce !</p>
        </div>
      </div>

      <div class="diploma-banner">
        <div>
          <strong>🎓 DIPLÔME OFFICIEL GT LOGISTICS 25 ANS</strong>
          <span>Remis ou envoyé par mail à chaque participant en fin de manche selon votre palier :</span>
        </div>
        <div class="tiers">
          <span class="tier t-bronze">🥉 Bronze</span>
          <span class="tier t-silver">🥈 Argent 1500+</span>
          <span class="tier t-gold">🥇 Or 2500+</span>
        </div>
      </div>
    </main>

    <footer class="footer">
      <span>STAND GT LOGISTICS • ÉDITION 25 ANS • PRÊTS À RELEVER LE DÉFI ?</span>
      <span class="cta">3, 2, 1… FLASHEZ !</span>
    </footer>
  </div>

  <script>
    window.addEventListener('load', () => {
      setTimeout(() => window.print(), 400);
    });
  </script>
</body>
</html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  const handlePrintSheet = (type?: string) => {
    if (type) {
      setFilterType(type);
    }
    document.body.classList.remove('diplome-print-mode');
    document.body.classList.remove('printing-single-label');
    document.body.classList.remove('printing-single-zebra');

    if (printerMode === 'zebra') {
      const selectedFormat = activeZebraFormat;

      let styleTag = document.getElementById('zebra-dynamic-page-size') as HTMLStyleElement | null;
      if (!styleTag) {
        styleTag = document.createElement('style');
        styleTag.id = 'zebra-dynamic-page-size';
        document.head.appendChild(styleTag);
      }
      styleTag.innerHTML = `
        @media print {
          @page {
            size: ${selectedFormat.width} ${selectedFormat.height} !important;
            margin: 0mm !important;
          }
        }
      `;

      document.documentElement.style.setProperty('--zebra-width', selectedFormat.width);
      document.documentElement.style.setProperty('--zebra-height', selectedFormat.height);
      document.body.classList.add('printing-zebra-roll');

      const cleanUp = () => {
        document.body.classList.remove('printing-zebra-roll');
        if (styleTag && styleTag.parentNode) {
          styleTag.parentNode.removeChild(styleTag);
        }
        window.removeEventListener('afterprint', cleanUp);
      };

      window.addEventListener('afterprint', cleanUp);
      setTimeout(() => {
        window.print();
      }, 80);
    } else {
      document.body.classList.remove('printing-zebra-roll');
      setTimeout(() => {
        window.print();
      }, 50);
    }
  };

  const handlePrintSingle = (item: BarcodeItem) => {
    setSingleItemToPrint(item);
  };

  const executeSinglePrintA4 = () => {
    document.body.classList.remove('diplome-print-mode');
    document.body.classList.remove('printing-zebra-roll');
    document.body.classList.remove('printing-single-zebra');
    document.body.classList.add('printing-single-label');
    setTimeout(() => {
      window.print();
    }, 50);
  };

  const executeSinglePrintZebra = () => {
    const selectedFormat = activeZebraFormat;
    let styleTag = document.getElementById('zebra-dynamic-page-size') as HTMLStyleElement | null;
    if (!styleTag) {
      styleTag = document.createElement('style');
      styleTag.id = 'zebra-dynamic-page-size';
      document.head.appendChild(styleTag);
    }
    styleTag.innerHTML = `
      @media print {
        @page {
          size: ${selectedFormat.width} ${selectedFormat.height} !important;
          margin: 0mm !important;
        }
      }
    `;

    document.documentElement.style.setProperty('--zebra-width', selectedFormat.width);
    document.documentElement.style.setProperty('--zebra-height', selectedFormat.height);
    document.body.classList.remove('diplome-print-mode');
    document.body.classList.remove('printing-zebra-roll');
    document.body.classList.remove('printing-single-label');
    document.body.classList.add('printing-single-zebra');

    const cleanUp = () => {
      document.body.classList.remove('printing-single-zebra');
      if (styleTag && styleTag.parentNode) {
        styleTag.parentNode.removeChild(styleTag);
      }
      window.removeEventListener('afterprint', cleanUp);
    };

    window.addEventListener('afterprint', cleanUp);
    setTimeout(() => {
      window.print();
    }, 80);
  };

  const closeSinglePrint = () => {
    document.body.classList.remove('printing-single-label');
    document.body.classList.remove('printing-single-zebra');
    document.body.classList.remove('printing-zebra-roll');
    setSingleItemToPrint(null);
  };

  return (
    <div className="min-h-[calc(100vh-65px)] p-4 flex flex-col gap-4 print:min-h-0 print:p-0 print:m-0 print:block print:w-full">
      {/* Top Controls Banner (hidden on print) */}
      <div className="no-print bg-white rounded-2xl p-5 border border-slate-200 flex flex-col gap-4 shadow-sm shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-black text-slate-900 tracking-tight">
                ÉTIQUETTES DE STOCK OFFICIELLES GT LOGISTICS
              </h2>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                {items.length} affichées
              </span>
              {selectedCodes.size > 0 && (
                <span className="text-[11px] font-black px-2.5 py-0.5 rounded-full bg-blue-600 text-white shadow-xs">
                  ✓ {effectivePrintCount} sélectionnée(s) à imprimer
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Code-128 haute netteté avec <strong>zones blanches de garde (Quiet Zones)</strong>, rendu vectoriel <code>crispEdges</code> anti-flou thermique et option <strong>QR Code hybride</strong> pour les codes longs.
            </p>
          </div>

          {/* Main Print Buttons */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handlePrintPlayerGuide}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black text-xs sm:text-sm shadow-md transition-all flex items-center space-x-2 cursor-pointer"
              title="Imprimer le Guide du Joueur A4 couleur à donner aux invités ou poser sur le stand"
            >
              <FileText className="w-4 h-4 text-emerald-100" />
              <span>Guide Joueur A4 (Flyer Invités)</span>
            </button>

            <button
              type="button"
              onClick={handlePrintShelfPosters}
              className="px-4 py-2.5 rounded-xl bg-[#0c1e3a] hover:bg-[#16325c] text-white font-black text-xs sm:text-sm shadow-md transition-all flex items-center space-x-2 cursor-pointer border border-slate-700"
              title="Imprimer les 4 affiches A4 couleur : Étagère A, Étagère B, Table Livraison (QR) et Table Collecte (QR)"
            >
              <Printer className="w-4 h-4 text-sky-400" />
              <span>Affiches Stand A4 (A, B, Livraison & Collecte)</span>
            </button>

            <button
              onClick={() => handlePrintSheet()}
              disabled={effectivePrintCount === 0}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 disabled:opacity-40 text-slate-950 font-black text-xs sm:text-sm shadow-md shadow-amber-500/20 transition-all flex items-center space-x-2 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>
                {selectedCodes.size > 0
                  ? printerMode === 'zebra'
                    ? `Imprimer la sélection (${effectivePrintCount}) sur Zebra`
                    : `Imprimer la sélection (${effectivePrintCount}) en A4`
                  : printerMode === 'zebra'
                    ? `Imprimer les ${items.length} étiquettes sur Zebra ZD421d`
                    : `Imprimer la planche A4 (${items.length} étiquettes)`}
              </span>
            </button>
          </div>
        </div>

        {/* PRINTER HARDWARE + SCANNABILITY CONFIGURATION PANEL */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col gap-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <span className="text-xs font-mono font-bold uppercase text-slate-700 flex items-center">
                <Sliders className="w-4 h-4 mr-1.5 text-blue-600" />
                Imprimante :
              </span>

              <div className="flex items-center rounded-xl bg-white p-1 border border-slate-300 shadow-xs">
                <button
                  type="button"
                  onClick={() => setPrinterMode('zebra')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center space-x-1.5 transition-all cursor-pointer ${
                    printerMode === 'zebra'
                      ? 'bg-[#0c1e3a] text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  <Printer className="w-3.5 h-3.5 text-amber-400" />
                  <span>Rouleau Zebra ZD421d</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPrinterMode('a4')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center space-x-1.5 transition-all cursor-pointer ${
                    printerMode === 'a4'
                      ? 'bg-[#0c1e3a] text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5 text-blue-400" />
                  <span>Feuille Standard A4</span>
                </button>
              </div>
            </div>

            {/* Format selection (Zebra size OR A4 2-col vs 3-col) */}
            {printerMode === 'zebra' ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-600 font-medium whitespace-nowrap">Format Rouleau :</span>
                <select
                  value={zebraFormatId}
                  onChange={(e) => setZebraFormatId(e.target.value)}
                  className="bg-white border border-slate-300 text-slate-900 text-xs font-bold font-mono px-3 py-1.5 rounded-lg focus:outline-none focus:border-blue-600 cursor-pointer shadow-xs"
                >
                  {ZEBRA_FORMATS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-600 font-bold">Densité A4 :</span>
                <div className="flex items-center rounded-xl bg-white p-1 border border-slate-300 text-xs">
                  <button
                    type="button"
                    onClick={() => setA4Columns(2)}
                    className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                      a4Columns === 2 ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    2 col. Large (Recommandé)
                  </button>
                  <button
                    type="button"
                    onClick={() => setA4Columns(3)}
                    className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                      a4Columns === 3 ? 'bg-[#0c1e3a] text-white' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    3 col. Compact
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Symbology / Scannability Mode Bar */}
          <div className="pt-2.5 border-t border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-mono font-bold uppercase text-slate-700 flex items-center">
                <ScanBarcode className="w-4 h-4 mr-1.5 text-emerald-600" />
                Type de Code Scannable :
              </span>

              <div className="flex flex-wrap items-center rounded-xl bg-white p-1 border border-slate-300 gap-1 text-xs">
                <button
                  type="button"
                  onClick={() => setSymbology('qr')}
                  className={`px-3 py-1 rounded-lg font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                    symbology === 'qr' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>QR Code Design (Recommandé • 100% Scannable)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSymbology('hybrid')}
                  className={`px-3 py-1 rounded-lg font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                    symbology === 'hybrid'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Code-128 + QR</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSymbology('code128')}
                  className={`px-3 py-1 rounded-lg font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                    symbology === 'code128' ? 'bg-[#0c1e3a] text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <ScanBarcode className="w-3.5 h-3.5" />
                  <span>Code-128 Classique</span>
                </button>
              </div>
            </div>

            {/* Recherche rapide d'étiquette (réimpression urgence Jour J en 2 secondes) */}
            <div className="relative w-full lg:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher une étiquette (nom, code, bac)..."
                className="w-full bg-white border border-slate-300 focus:border-blue-600 rounded-xl pl-9 pr-8 py-1.5 text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none shadow-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  title="Effacer la recherche"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {longCodesCount > 0 && symbology === 'code128' && (
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-xl">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>
                  {longCodesCount} code(s) long(s) (&gt;18 car.) : utilisez <strong>A4 2 col.</strong>, <strong>Zebra 100×50</strong> ou <strong>Code-128 + QR</strong>.
                </span>
              </div>
            )}
          </div>
        </div>

        {/* MULTI-SELECTION TOOLBAR (SELECT SPECIFIC LABELS OR CATEGORIES TO PRINT) */}
        <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono font-black uppercase text-[11px] text-blue-900 mr-1 flex items-center gap-1">
              <CheckSquare className="w-3.5 h-3.5 text-blue-600" />
              Sélection rapide à imprimer :
            </span>

            <button
              type="button"
              onClick={() => selectByCategory('location')}
              className="px-2.5 py-1 rounded-lg bg-white hover:bg-blue-600 hover:text-white text-blue-900 border border-blue-300 font-bold cursor-pointer transition-all"
            >
              📍 Uniquement Emplacements ({counts.location})
            </button>

            <button
              type="button"
              onClick={() => selectByCategory('article')}
              className="px-2.5 py-1 rounded-lg bg-white hover:bg-blue-600 hover:text-white text-blue-900 border border-blue-300 font-bold cursor-pointer transition-all"
            >
              📦 Uniquement Articles ({counts.article})
            </button>

            {counts.package_dock > 0 && (
              <button
                type="button"
                onClick={() => selectByCategory('package_dock')}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-blue-600 hover:text-white text-blue-900 border border-blue-300 font-bold cursor-pointer transition-all"
              >
                📫 Colis & Quais ({counts.package_dock})
              </button>
            )}

            {counts.seal > 0 && (
              <button
                type="button"
                onClick={() => selectByCategory('seal')}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-blue-600 hover:text-white text-blue-900 border border-blue-300 font-bold cursor-pointer transition-all"
              >
                ⚡ Aléas ({counts.seal})
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => selectByCategory('visible')}
              className="px-2.5 py-1 rounded-lg bg-blue-100 hover:bg-blue-200 text-blue-900 font-bold cursor-pointer"
            >
              Tout cocher
            </button>
            {selectedCodes.size > 0 && (
              <button
                type="button"
                onClick={() => selectByCategory('none')}
                className="px-2.5 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 font-bold cursor-pointer"
              >
                Tout décocher ({selectedCodes.size})
              </button>
            )}
          </div>
        </div>

        {/* Categories / Type Display Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-slate-600 font-bold uppercase text-[11px] mr-2 flex items-center font-mono">
              <Filter className="w-3.5 h-3.5 mr-1 text-blue-600" />
              Afficher :
            </span>

            <button
              onClick={() => setFilterType('all')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                filterType === 'all'
                  ? 'bg-[#0c1e3a] text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:text-slate-950 hover:bg-slate-200 border border-slate-200'
              }`}
            >
              Tous ({counts.all})
            </button>

            <button
              onClick={() => setFilterType('article')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                filterType === 'article'
                  ? 'bg-[#0c1e3a] text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:text-slate-950 hover:bg-slate-200 border border-slate-200'
              }`}
            >
              📦 Articles & Stock ({counts.article})
            </button>

            <button
              onClick={() => setFilterType('location')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                filterType === 'location'
                  ? 'bg-[#0c1e3a] text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:text-slate-950 hover:bg-slate-200 border border-slate-200'
              }`}
            >
              📍 Emplacements ({counts.location})
            </button>

            <button
              onClick={() => setFilterType('package_dock')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                filterType === 'package_dock'
                  ? 'bg-[#0c1e3a] text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:text-slate-950 hover:bg-slate-200 border border-slate-200'
              }`}
            >
              📫 Colis & Quais ({counts.package_dock})
            </button>

            {counts.seal > 0 && (
              <button
                onClick={() => setFilterType('seal')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                  filterType === 'seal'
                    ? 'bg-[#0c1e3a] text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700 hover:text-slate-950 hover:bg-slate-200 border border-slate-200'
                }`}
              >
                ⚡ Aléas ({counts.seal})
              </button>
            )}

            {counts.golden_ticket > 0 && (
              <button
                onClick={() => setFilterType('golden_ticket')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer flex items-center space-x-1.5 ${
                  filterType === 'golden_ticket'
                    ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 font-black shadow-md ring-2 ring-amber-300'
                    : 'bg-amber-50 text-amber-900 hover:bg-amber-100 border border-amber-300'
                }`}
              >
                <span>🎟️ Ticket d&apos;Or ({counts.golden_ticket})</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-3">
            {onOpenGoldenTicket && (
              <button
                onClick={onOpenGoldenTicket}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-400 via-amber-300 to-yellow-400 hover:from-amber-300 hover:to-yellow-300 text-amber-950 font-black text-xs flex items-center space-x-1.5 border border-amber-500/60 shadow-sm transition-all cursor-pointer"
                title="Prévisualiser le Ticket d'Or des 25 Ans"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-800" />
                <span>Tester Pop-up Ticket d&apos;Or</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Printable Sheet */}
      <div
        id="printable-sheet"
        className="bg-white text-slate-900 p-6 sm:p-8 rounded-2xl shadow-sm border border-slate-200 max-w-5xl mx-auto w-full print:m-0 print:p-0 print:shadow-none print:w-full print:border-none print:block print:visible"
      >
        {/* Header of the sheet (hidden in Zebra roll print mode) */}
        <div className="sheet-header border-b-2 border-gray-900 pb-3 mb-6 flex justify-between items-end">
          <div>
            <div className="flex items-center space-x-2">
              <span className="text-xs font-black uppercase tracking-widest text-amber-700 bg-amber-100 px-2 py-0.5 rounded border border-amber-300 font-mono">
                GT LOGISTICS • ÉDITION 25 ANS
              </span>
              <span className="text-xs font-bold text-gray-500 font-mono">SITE CEA GRENOBLE</span>
            </div>
            <h1 className="text-2xl font-black text-gray-950 tracking-tight mt-1 font-mono">
              PLANCHE D&apos;ÉTIQUETTES DE STOCK OFFICIELLES
            </h1>
            <p className="text-xs text-gray-600 font-mono">
              Modèle haute scannabilité GT Logistics • {symbology === 'qr' ? 'QR Code' : symbology === 'hybrid' ? 'Code-128 + QR Code' : 'Code-128 Haute Netteté'}
            </p>
          </div>
          <div className="text-right font-mono text-xs text-gray-500">
            <span className="block font-bold text-gray-900 text-sm">
              {effectivePrintCount} Étiquette{effectivePrintCount > 1 ? 's' : ''}
            </span>
            <span>
              {printerMode === 'zebra'
                ? `Rouleau Zebra (${activeZebraFormat.name.split(' ')[0]} mm)`
                : `Format A4 (${a4Columns} colonnes)`}
            </span>
          </div>
        </div>

        {/* Labels Grid / Roll Feed */}
        <div
          className={`grid gap-3 ${
            a4Columns === 2
              ? 'a4-cols-2 grid-cols-1 sm:grid-cols-2 print:grid-cols-2'
              : 'grid-cols-2 md:grid-cols-3 print:grid-cols-3'
          }`}
        >
          {items.map((item) => {
            const isSelected = selectedCodes.has(item.code);
            const isExcludedFromPrint = selectedCodes.size > 0 && !isSelected;
            const codeLen = sanitizeForCode128(item.code).length;
            const isLongRisk = codeLen > 18 && symbology === 'code128' && printerMode === 'a4' && a4Columns === 3;

            return (
              <div
                key={item.code}
                className={`zebra-label-item group relative bg-white rounded-xl p-2.5 transition-all flex flex-col justify-between shadow-xs print:border-none print:break-inside-avoid ${
                  isExcludedFromPrint
                    ? 'print-exclude opacity-45 border border-slate-200 hover:opacity-80'
                    : isSelected
                      ? 'border-2 border-blue-600 ring-2 ring-blue-500/20'
                      : 'border border-gray-300 hover:border-amber-500'
                }`}
              >
                {/* Top Selection & Scannability Row (screen only) */}
                <div className="no-print w-full flex items-center justify-between mb-1.5 gap-1">
                  <button
                    type="button"
                    onClick={() => toggleSelectCode(item.code)}
                    className={`flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-[10px] font-bold cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'bg-slate-100 hover:bg-blue-50 text-slate-700 border border-slate-200'
                    }`}
                    title="Cocher pour inclure dans l'impression groupée"
                  >
                    {isSelected ? (
                      <CheckSquare className="w-3 h-3" />
                    ) : (
                      <Square className="w-3 h-3 text-slate-400" />
                    )}
                    <span>{isSelected ? 'Sélectionnée' : 'Sélectionner'}</span>
                  </button>

                  {isLongRisk ? (
                    <span
                      className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300"
                      title="Code long : passez en 2 colonnes A4 ou en mode Code-128 + QR pour une lecture garantie"
                    >
                      ⚠️ {codeLen} car.
                    </span>
                  ) : (
                    <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-0.5">
                      <CheckCircle2 className="w-2.5 h-2.5" />
                      Scannable
                    </span>
                  )}
                </div>

                {/* Authentic GT Stock Label Component */}
                <GtStockLabel
                  barcode={item.code}
                  displayName={item.label}
                  lrCode={item.lrCode}
                  crLabel={item.crLabel}
                  type={item.type}
                  size={printerMode === 'zebra' ? 'zebra' : a4Columns === 2 ? 'large' : 'standard'}
                  symbology={symbology}
                  className="w-full"
                />

                {/* Action: Single print button (screen only) */}
                <div className="no-print w-full flex items-center justify-between mt-2 pt-1 border-t border-gray-100">
                  <span className="text-[9px] font-mono font-bold text-gray-500 uppercase">
                    {item.type === 'location'
                      ? '📍 Emplacement'
                      : item.type === 'package'
                        ? '📫 Colis'
                        : item.type === 'seal'
                          ? '⚡ Aléa'
                          : '📦 Article'}
                  </span>

                  <button
                    onClick={() => handlePrintSingle(item)}
                    className="px-2 py-1 rounded bg-slate-100 hover:bg-[#0c1e3a] text-slate-700 hover:text-white font-bold text-[10px] border border-slate-300 transition-all flex items-center space-x-1 cursor-pointer font-mono"
                    title="Imprimer cette étiquette individuellement"
                  >
                    <Printer className="w-3 h-3 text-amber-500" />
                    <span>Imprimer seule</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer (hidden in Zebra roll print mode) */}
        <div className="sheet-footer mt-8 pt-4 border-t border-gray-300 flex justify-between items-center text-xs text-gray-500 font-mono">
          <span>© GT Logistics • Modèle d&apos;Étiquetage Officiel WMS</span>
          <span>Édition 25 Ans • CEA Grenoble</span>
        </div>
      </div>

      {/* ========================================================
          SINGLE LABEL PRINT MODAL & ISOLATED PRINT CARD
          ======================================================== */}
      {singleItemToPrint && (
        <div className="single-label-modal-wrapper fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 print:static print:inset-auto print:bg-white print:p-0 print:m-0 print:block print:w-full">
          <div className="single-label-modal-box bg-white border border-slate-200 rounded-3xl max-w-lg w-full p-6 shadow-2xl relative text-center print:bg-white print:border-none print:p-0 print:m-0 print:shadow-none print:max-w-none print:w-full print:block">
            <button
              onClick={closeSinglePrint}
              className="no-print absolute top-4 right-4 p-2 rounded-full bg-slate-100 text-slate-500 hover:text-slate-900 hover:bg-slate-200 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="no-print mb-4 text-left">
              <div className="flex items-center space-x-2 text-blue-700">
                <Tag className="w-5 h-5" />
                <h3 className="text-base font-black text-slate-900">Impression d&apos;Étiquette Unitaire GT Logistics</h3>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Choisissez votre matériel pour imprimer cette étiquette seule :
              </p>
            </div>

            <div
              id="single-label-print-card"
              className="bg-white text-slate-950 p-4 rounded-xl border-2 border-dashed border-gray-500 shadow-md my-4 flex flex-col items-center justify-center text-center print:border-none print:m-0 print:p-2 print:w-full print:mx-auto"
            >
              <GtStockLabel
                barcode={singleItemToPrint.code}
                displayName={singleItemToPrint.label}
                lrCode={singleItemToPrint.lrCode}
                crLabel={singleItemToPrint.crLabel}
                type={singleItemToPrint.type}
                size="large"
                symbology={symbology}
                className="w-full"
              />
            </div>

            <div className="no-print mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
              <button
                onClick={closeSinglePrint}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
              >
                Annuler
              </button>

              <button
                onClick={executeSinglePrintZebra}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-black text-xs flex items-center justify-center space-x-2 shadow-md shadow-amber-500/20 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Sortir sur Zebra ({activeZebraFormat.width}×{activeZebraFormat.height})</span>
              </button>

              <button
                onClick={executeSinglePrintA4}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs flex items-center justify-center space-x-2 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Imprimer sur Papier A4</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
