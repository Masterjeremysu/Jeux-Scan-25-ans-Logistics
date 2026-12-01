import React, { useState, useEffect, useRef, Suspense } from 'react';
import { Mission, DuoStation, LiveHazard, InventoryItem } from '../types';
import { 
  CheckCircle2, 
  MapPin, 
  Package, 
  Flame, 
  Users, 
  Clock, 
  ShieldAlert, 
  Sparkles, 
  Zap, 
  Swords,
  ChevronRight,
  Truck,
  AlertTriangle,
  Check,
  Camera,
  Radio,
  ScanBarcode,
  Barcode,
  Award,
  RotateCcw,
  Trophy
} from 'lucide-react';
import { barcodeListener } from '../services/barcodeListener';

// Lazy-load de la caméra (html5-qrcode ~350 Ko) uniquement quand le joueur appuie sur le bouton Caméra
const CameraScannerModal = React.lazy(() =>
  import('./CameraScannerModal').then((m) => ({ default: m.CameraScannerModal }))
);

interface ZebraPlayViewProps {
  stationId: string;
  stationName: string;
  operatorCea: string;
  clientGuest: string;
  score: number;
  combo: number;
  accuracy?: number;
  shiftSecondsRemaining: number;
  missions: Mission[];
  currentMissionIndex: number;
  lastScannedCode: string | null;
  lastScanStatus?: 'valid' | 'invalid' | null;
  lastErrorHint?: string | null;
  flashState: 'green' | 'red' | null;
  activeHazard: LiveHazard | null;
  hazardSecondsRemaining: number;
  otherStations: DuoStation[];
  inventory?: InventoryItem[];
  strictScanOnly?: boolean;
  isWaitingForDuel?: boolean;
  onDeclareAnomaly?: (realQty: number) => void;
  onBarcodeScanned?: (code: string) => void;
  onNextMission?: () => void;
  onRestartShift?: () => void;
  onStartNextDuo?: (cea: string, guest: string, missionIndex: number) => void;
  onSetWaitingForTv?: () => void;
  onOpenDiplome?: () => void;
}

export const ZebraPlayView: React.FC<ZebraPlayViewProps> = ({
  stationId,
  stationName,
  operatorCea,
  clientGuest,
  score,
  combo,
  accuracy = 100,
  shiftSecondsRemaining,
  missions,
  currentMissionIndex,
  lastScannedCode,
  lastScanStatus = null,
  lastErrorHint = null,
  flashState,
  activeHazard,
  hazardSecondsRemaining,
  otherStations,
  inventory = [],
  strictScanOnly = false,
  isWaitingForDuel = false,
  onDeclareAnomaly,
  onBarcodeScanned,
  onNextMission,
  onRestartShift,
  onStartNextDuo,
  onSetWaitingForTv,
  onOpenDiplome
}) => {
  const isPoste1 = stationId === 'poste-1';
  const mission = missions[currentMissionIndex] || missions[0];
  const currentStep = mission ? mission.steps.find((s) => !s.completed) || null : null;
  const [isAnomalyModalOpen, setIsAnomalyModalOpen] = useState(false);
  const [anomalyQty, setAnomalyQty] = useState(0);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isNextDuoModalOpen, setIsNextDuoModalOpen] = useState(false);
  const [nextCea, setNextCea] = useState(operatorCea);
  const [nextGuest, setNextGuest] = useState('');
  const [nextMissionIdx, setNextMissionIdx] = useState(0);
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [allowOvertimeFinish, setAllowOvertimeFinish] = useState(false);

  // Auto-scroll en haut à chaque changement d'étape ou de mission pour que la consigne soit toujours visible sur petit écran Zebra
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [currentStep?.id, currentMissionIndex, isWaitingForDuel]);

  // Réinitialiser le mode dépose hors-chrono dès qu'un nouveau chrono, une veille ou la mission suivante démarre
  useEffect(() => {
    setAllowOvertimeFinish(false);
  }, [currentMissionIndex, isWaitingForDuel]);

  useEffect(() => {
    if (shiftSecondsRemaining > 0) {
      setAllowOvertimeFinish(false);
    }
  }, [shiftSecondsRemaining]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Visible WMS scan input for Zebra hardware Douchette & Keystroke injection
  const scanInputRef = useRef<HTMLInputElement>(null);
  const [scanInputValue, setScanInputValue] = useState('');
  const debounceTimerRef = useRef<any>(null);

  // Dynamic resolution from live inventory
  const matchedItem = currentStep
    ? inventory.find((i) => i.sku.toUpperCase() === currentStep.expectedBarcode.toUpperCase())
    : null;

  const displayTargetLabel = matchedItem ? matchedItem.name : currentStep?.targetLabel;
  const requiredQty = currentStep?.quantity && currentStep.quantity > 1 ? currentStep.quantity : 1;
  const currentScannedQty = currentStep?.scannedCount || 0;
  const completedStepsCount = mission ? mission.steps.filter((s) => s.completed).length : 0;
  const totalStepsCount = mission ? mission.steps.length : 1;
  const progressPercent = Math.round((completedStepsCount / totalStepsCount) * 100);

  const rival = otherStations.find((s) => s.station_id !== stationId);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(Math.max(0, seconds) / 60);
    const secs = Math.max(0, seconds) % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Keep scan input permanently focused for Zebra DataWedge hardware trigger (sauf en mode veille ou modals)
  useEffect(() => {
    if (isWaitingForDuel) return;
    const focusScanInput = () => {
      if (
        scanInputRef.current &&
        !isAnomalyModalOpen &&
        !isCameraOpen &&
        !isNextDuoModalOpen &&
        document.activeElement !== scanInputRef.current
      ) {
        scanInputRef.current.focus({ preventScroll: true });
      }
    };

    focusScanInput();
    const interval = setInterval(focusScanInput, 3500);

    const handleTap = () => {
      focusScanInput();
    };
    window.addEventListener('click', handleTap);
    window.addEventListener('touchstart', handleTap);

    return () => {
      clearInterval(interval);
      window.removeEventListener('click', handleTap);
      window.removeEventListener('touchstart', handleTap);
    };
  }, [isWaitingForDuel, isAnomalyModalOpen, isCameraOpen, isNextDuoModalOpen]);

  // Keyboard shortcut Spacebar for quick test (uniquement si le mode strict Jour J est désactivé)
  useEffect(() => {
    if (strictScanOnly) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && (e.target as HTMLElement)?.tagName !== 'INPUT') {
        e.preventDefault();
        if (activeHazard) {
          triggerScan(activeHazard.expected_barcode);
        } else if (currentStep) {
          triggerScan(currentStep.expectedBarcode);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentStep, activeHazard, strictScanOnly]);

  const triggerScan = (code: string) => {
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) return;

    if (navigator.vibrate) {
      try {
        navigator.vibrate(100);
      } catch {}
    }

    if (onBarcodeScanned) {
      onBarcodeScanned(cleaned);
    } else {
      barcodeListener.simulateScan(cleaned);
    }

    setScanInputValue('');
    if (scanInputRef.current) {
      scanInputRef.current.value = '';
      scanInputRef.current.focus({ preventScroll: true });
    }
  };

  // Handle direct typing / laser stream from Zebra DataWedge
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setScanInputValue(val);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    // Check if DataWedge sent Enter or newline
    if (val.includes('\n') || val.includes('\r')) {
      const clean = val.replace(/[\r\n\t]/g, '').trim().toUpperCase();
      if (clean.length >= 3) {
        triggerScan(clean);
      }
      return;
    }

    // Auto-submit after rapid Zebra scan completion (200ms)
    debounceTimerRef.current = setTimeout(() => {
      const clean = val.replace(/[\r\n\t]/g, '').trim().toUpperCase();
      if (clean.length >= 3) {
        triggerScan(clean);
      }
    }, 220);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      const clean = scanInputValue.replace(/[\r\n\t]/g, '').trim().toUpperCase();
      if (clean.length >= 2) {
        triggerScan(clean);
      }
    }
  };

  return (
    <div 
      className={`min-h-screen bg-slate-100 text-slate-900 flex flex-col p-2 sm:p-5 select-none transition-colors duration-200 ${
        flashState === 'green' ? 'bg-emerald-100' : flashState === 'red' ? 'bg-rose-100' : ''
      }`}
      onClick={() => scanInputRef.current?.focus({ preventScroll: true })}
    >
      {/* 1. TOP LOCKED ZEBRA HUD (STICKY : toujours visible sans jamais scroller vers le haut) */}
      <header className="sticky top-0 z-30 bg-[#0c1e3a] text-white rounded-xl sm:rounded-2xl p-2 sm:p-3 border-b-2 border-red-600 shadow-lg flex items-center justify-between gap-1.5 sm:gap-2 shrink-0">
        {/* Station Badge & Duo Name */}
        <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white p-0.5 ring-1 ring-white/70 shadow-sm overflow-hidden shrink-0 flex items-center justify-center">
            <img
              src="/logo-gt-25ans.png"
              alt="GT Logistics 25 Ans"
              className="w-full h-full object-contain rounded-full"
            />
          </div>
          <span className={`text-[10px] sm:text-[11px] font-black font-mono px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-lg sm:rounded-xl uppercase shrink-0 shadow-sm ${
            isPoste1 ? 'bg-sky-500 text-white' : 'bg-amber-500 text-white'
          }`}>
            {stationName.split(' ')[0]} {isPoste1 ? 'Bleu' : 'Orange'}
          </span>
          <div className="truncate">
            <span className="text-[11px] sm:text-xs font-bold text-white block truncate">
              {operatorCea} 🤝 {clientGuest}
            </span>
            <span className={`text-[9px] sm:text-[10px] font-mono flex items-center gap-1 ${isOnline ? 'text-emerald-300' : 'text-rose-400'}`}>
              <span className={`w-1.5 h-1.5 rounded-full inline-block ${isOnline ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-rose-500'}`} />
              <span>{isOnline ? 'En direct' : 'Hors-ligne'}</span>
            </span>
          </div>
        </div>

        {/* Center: Match Countdown */}
        <div className={`flex items-center space-x-1 sm:space-x-1.5 bg-[#071224] px-2 sm:px-3 py-1 rounded-xl border font-mono text-xs sm:text-sm font-black shrink-0 ${
          shiftSecondsRemaining === 0 ? 'border-rose-500 text-rose-400' : 'border-slate-700 text-amber-300'
        }`}>
          <Clock className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${shiftSecondsRemaining === 0 ? 'text-rose-400' : 'text-amber-400 animate-pulse'}`} />
          <span>{formatTime(shiftSecondsRemaining)}</span>
        </div>

        {/* Right: Score, Combo, Prochain Duo & Diplome Button */}
        <div className="flex items-center space-x-1.5 sm:space-x-2 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setNextCea(operatorCea);
              setNextGuest('');
              setNextMissionIdx(0);
              setIsNextDuoModalOpen(true);
            }}
            className="px-2 sm:px-2.5 py-1 bg-white/10 hover:bg-white/20 text-white border border-white/20 rounded-xl transition-all cursor-pointer flex items-center gap-1 text-xs font-mono font-bold"
            title="Changer de binôme / Prochain Duo"
          >
            <Users className="w-3.5 h-3.5 text-sky-300" />
            <span className="hidden sm:inline">Prochain Duo</span>
          </button>
          {onOpenDiplome && score > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenDiplome();
              }}
              className="px-2 sm:px-2.5 py-1 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded-xl transition-all cursor-pointer flex items-center gap-1 text-xs font-mono font-bold"
              title="Consulter le Diplôme d'Honneur"
            >
              <Award className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">Diplôme</span>
            </button>
          )}

          {combo > 1 && (
            <div className="hidden sm:flex items-center space-x-1 text-xs font-black font-mono px-2 py-0.5 rounded-lg bg-orange-500/20 text-orange-400 border border-orange-500/30 animate-pulse">
              <Flame className="w-3.5 h-3.5 fill-current" />
              <span>x{combo}</span>
            </div>
          )}
          <div className="text-right">
            <span className="text-xs sm:text-base font-black font-mono text-emerald-400">
              {score} <span className="text-[9px] sm:text-[10px] text-slate-300 font-normal">pts</span>
            </span>
          </div>
        </div>
      </header>

      {/* 2. RIVAL RADAR OR SOLO DUO CHALLENGE TARGET (compact sur Zebra) */}
      {rival && rival.status === 'in_progress' && (rival.score > 0 || rival.progress_percent > 0) ? (
        <div className="mt-1.5 sm:mt-2.5 bg-white px-2.5 sm:px-3.5 py-1 sm:py-2 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between text-[11px] sm:text-xs font-mono shrink-0">
          <div className="flex items-center space-x-1.5 text-slate-600 truncate">
            <Swords className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span className="truncate">Adversaire ({rival.station_name.split('(')[0].trim()}) : <strong className="text-slate-900">{rival.team_name}</strong></span>
          </div>
          <div className="flex items-center space-x-2 shrink-0 ml-2">
            <div className="w-14 sm:w-24 bg-slate-100 h-2 rounded-full overflow-hidden border border-slate-300">
              <div className="bg-amber-500 h-full rounded-full transition-all duration-300" style={{ width: `${rival.progress_percent}%` }} />
            </div>
            <span className="text-amber-600 font-bold">{rival.score} pts</span>
          </div>
        </div>
      ) : (
        <div className="mt-1.5 sm:mt-2.5 bg-white px-2.5 sm:px-3.5 py-1 sm:py-2 rounded-xl border border-slate-200 shadow-sm flex items-center justify-between text-[11px] sm:text-xs font-mono shrink-0">
          <div className="flex items-center space-x-1.5 text-slate-700 truncate">
            <Trophy className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span className="truncate">Défi Chrono Duo • <strong className="text-emerald-700">Objectif Record</strong></span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[10px] text-slate-500">Palier Or :</span>
            <span className="text-amber-600 font-black">2 000 pts</span>
          </div>
        </div>
      )}

      {/* 3. EMERGENCY HAZARD TAKE-OVER (If triggered by Admin) */}
      {activeHazard && (
        <div className="mt-3 bg-red-50 border-2 border-red-500 rounded-2xl p-4 shadow-lg flex flex-col sm:flex-row items-center justify-between gap-3 animate-pulse text-slate-900">
          <div className="flex items-center space-x-3">
            <div className="w-12 h-12 rounded-2xl bg-red-100 border border-red-300 flex items-center justify-center text-red-600 shrink-0">
              <ShieldAlert className="w-7 h-7 text-red-600 animate-bounce" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-red-600 text-white">
                  ALÉA FLASH EN DIRECT
                </span>
                <span className="text-xs font-mono font-bold text-red-700">
                  +{activeHazard.points_bonus} PTS BONUS
                </span>
              </div>
              <h2 className="text-base font-black text-slate-900 mt-0.5">
                {activeHazard.title}
              </h2>
              <p className="text-xs text-slate-700 leading-tight">
                {activeHazard.message}
              </p>
              <div className="mt-2 text-xs font-mono text-slate-900 bg-white px-3 py-1 rounded-xl border border-red-300 inline-block">
                ⚡ SCANNEZ : <strong className="text-red-700">{activeHazard.expected_barcode}</strong>
              </div>
            </div>
          </div>

          <div className="bg-white px-4 py-2 rounded-xl border border-red-400 font-mono text-center shrink-0 shadow-sm">
            <span className="text-[10px] text-red-600 block font-bold">COMPTE À REBOURS</span>
            <span className="text-2xl font-black text-red-600">{hazardSecondsRemaining}s</span>
          </div>
        </div>
      )}

      {/* 4. MAIN ACTION CARD : WAITING STANDBY / TIME-UP / ACTIVE MISSION / COMPLETED */}
      <main className="my-1 sm:my-auto py-1 sm:py-3 flex flex-col items-center justify-center max-w-2xl mx-auto w-full">
        {isWaitingForDuel ? (
          /* STANDBY / VEILLE : PRÊT POUR LE PROCHAIN DUO PILOTÉ PAR L'ADMIN OU LA TV */
          <div className="w-full bg-white rounded-3xl p-6 sm:p-8 border-2 border-[#0c1e3a] text-center space-y-5 shadow-xl max-w-lg mx-auto text-slate-900">
            <div className={`w-16 h-16 rounded-full mx-auto flex items-center justify-center shadow-md ${isPoste1 ? 'bg-sky-100 text-sky-600' : 'bg-amber-100 text-amber-600'}`}>
              <Radio className="w-9 h-9 animate-pulse" />
            </div>

            <div className="space-y-1.5">
              <span className={`inline-block text-[11px] font-mono font-black uppercase px-3 py-1 rounded-full ${isPoste1 ? 'bg-sky-500 text-white' : 'bg-amber-500 text-white'}`}>
                {isPoste1 ? 'POSTE 1 BLEU • ÉTAGÈRE A' : 'POSTE 2 ORANGE • ÉTAGÈRE B'}
              </span>
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 pt-1">
                📡 Scannette Prête !
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                En attente du prochain Duo lancé depuis <strong>l'Admin</strong> ou <strong>l'Arène TV</strong>.
                <br />
                L'écran basculera automatiquement au Top Départ.
              </p>
            </div>

            <div className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-mono font-bold border ${isOnline ? 'bg-emerald-50 border-emerald-300 text-emerald-800' : 'bg-rose-50 border-rose-300 text-rose-800'}`}>
              <span className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-rose-500'}`} />
              <span>{isOnline ? 'Synchronisé en direct' : 'Reconnexion Wi-Fi...'}</span>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setNextCea(operatorCea);
                  setNextGuest('');
                  setNextMissionIdx(0);
                  setIsNextDuoModalOpen(true);
                }}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-mono font-bold cursor-pointer transition-colors"
              >
                Lancer un Duo en manuel sur ce Zebra
              </button>
            </div>
          </div>
        ) : shiftSecondsRemaining === 0 && !allowOvertimeFinish ? (
          /* FIN DU TEMPS (00:00) : ÉCRAN DE FIN PROPRE + OPTION FINIR LA DÉPOSE EN COURS */
          <div className="w-full bg-white rounded-3xl p-5 sm:p-7 border-2 border-rose-500 text-center space-y-4 shadow-xl max-w-lg mx-auto text-slate-900">
            <div className="w-16 h-16 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto shadow-md">
              <Clock className="w-9 h-9" />
            </div>

            <div>
              <span className="text-[11px] font-mono font-black uppercase tracking-widest text-rose-600 block mb-1">
                ⏱️ TEMPS ÉCOULÉ (00:00)
              </span>
              <h2 className="text-xl sm:text-2xl font-black text-slate-900">
                Fin de Manche — Bravo au binôme !
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                📺 Score enregistré ! Votre diplôme est disponible sur le <strong>Grand Écran</strong> et pourra être envoyé par mail.
              </p>
            </div>

            {/* Si une dépose / mission était en cours à 00:00 : ne jamais bloquer le duo avec des pièces en main ! */}
            {currentStep && completedStepsCount > 0 && (
              <div className="bg-amber-50 border-2 border-amber-400 rounded-2xl p-3.5 text-left space-y-2.5">
                <div className="flex items-start gap-2">
                  <Package className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="text-xs text-amber-950 leading-snug">
                    <strong className="block font-black">Dépose en cours non terminée ({completedStepsCount}/{totalStepsCount} étapes)</strong>
                    <span>Il reste à valider : <strong>{currentStep.targetLabel}</strong>. Vous pouvez finir la dépose proprement pour garder le stock à jour.</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setAllowOvertimeFinish(true);
                  }}
                  className="w-full py-3 px-4 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs sm:text-sm rounded-xl shadow-md flex items-center justify-center gap-2 cursor-pointer transition-all"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>FINIR LA DÉPOSE EN COURS (HORS CHRONO)</span>
                </button>
              </div>
            )}

            <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 flex items-center justify-around gap-2">
              <div>
                <span className="text-[10px] font-mono uppercase text-slate-500 font-bold block">Score Final</span>
                <span className="text-2xl font-black font-mono text-emerald-700">
                  {score} <span className="text-xs text-slate-400 font-normal">pts</span>
                </span>
              </div>
              <div className="h-8 w-px bg-slate-200" />
              <div>
                <span className="text-[10px] font-mono uppercase text-slate-500 font-bold block">Précision</span>
                <span className="text-2xl font-black font-mono text-blue-700">{accuracy}%</span>
              </div>
            </div>

            <div className="space-y-2.5 pt-1">
              {onSetWaitingForTv && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSetWaitingForTv();
                  }}
                  className="w-full py-4 px-5 bg-gradient-to-r from-[#0c1e3a] to-blue-800 hover:from-blue-900 hover:to-blue-700 text-white font-display font-black text-sm sm:text-base rounded-2xl shadow-lg flex items-center justify-center gap-2 cursor-pointer transition-all"
                >
                  <Radio className="w-5 h-5 text-emerald-400" />
                  <span>TERMINER & ATTENDRE LE PROCHAIN DUO</span>
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setNextCea(operatorCea);
                  setNextGuest('');
                  setNextMissionIdx(0);
                  setIsNextDuoModalOpen(true);
                }}
                className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-mono font-bold text-xs rounded-xl cursor-pointer transition-colors"
              >
                Ou saisir le prochain duo en manuel
              </button>
            </div>
          </div>
        ) : currentStep ? (
          <div className="w-full bg-white rounded-2xl sm:rounded-3xl p-2.5 sm:p-6 border border-slate-200 shadow-xl space-y-2 sm:space-y-3.5">
            {/* Bandeau dépose hors-chrono si le chrono est à 00:00 */}
            {shiftSecondsRemaining === 0 && allowOvertimeFinish && (
              <div className="bg-amber-100 border-2 border-amber-500 rounded-xl sm:rounded-2xl px-3 py-1.5 sm:py-2 flex items-center justify-between gap-2 text-amber-950">
                <span className="text-[11px] sm:text-xs font-black">⏱️ TEMPS ÉCOULÉ — Finissez simplement la dépose en cours</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setAllowOvertimeFinish(false);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-900 text-white text-[10px] font-mono font-bold shrink-0 cursor-pointer"
                >
                  Clôturer
                </button>
              </div>
            )}
            {/* Mission Type Summary Banner (Compact sur Zebra : 1 ligne lisible sans prendre de hauteur) */}
            {(() => {
              const dir = mission.stockDirection || 'out';
              const articleStepsCount = mission.steps.filter((s) => s.barcodeType === 'article').length;
              const isOut = dir === 'out';
              const isIn = dir === 'in';
              const bannerClasses = isOut
                ? 'bg-sky-50 border-sky-300 text-sky-950'
                : isIn
                ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                : 'bg-purple-50 border-purple-300 text-purple-950';
              const badgeClasses = isOut
                ? 'bg-sky-600 text-white'
                : isIn
                ? 'bg-emerald-600 text-white'
                : 'bg-purple-600 text-white';
              const badgeText = isOut
                ? '📤 LIVRAISON'
                : isIn
                ? '📥 RANGEMENT'
                : '🔍 INVENTAIRE';
              const summaryText = isOut
                ? `Sortez ${articleStepsCount} pièce(s) (${isPoste1 ? 'Étag. A' : 'Étag. B'}) → Table Livraison.`
                : isIn
                ? `Prenez ${articleStepsCount} pièce(s) Table Collecte → Bacs.`
                : `Contrôlez ${articleStepsCount} pièce(s) SUR PLACE dans leurs bacs.`;

              return (
                <div className={`rounded-xl sm:rounded-2xl px-2.5 sm:px-3.5 py-1.5 sm:py-2.5 border flex items-center justify-between gap-1.5 sm:gap-2 ${bannerClasses}`}>
                  <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                    <span className={`text-[9px] sm:text-[10px] font-mono font-black px-1.5 sm:px-2 py-0.5 rounded-md sm:rounded-lg shrink-0 ${badgeClasses}`}>
                      {badgeText}
                    </span>
                    <span className="text-[11px] sm:text-xs font-bold leading-tight truncate">{summaryText}</span>
                  </div>
                  <span className="text-[10px] font-mono font-black opacity-80 shrink-0">
                    M{currentMissionIndex + 1}/{missions.length}
                  </span>
                </div>
              );
            })()}

            {/* Visual Step Roadmap (Feuille de route complète en un coup d'œil) */}
            <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto pb-0.5">
              {mission.steps.map((st, idx) => {
                const isCurrent = st.id === currentStep.id;
                const shortLabel =
                  st.barcodeType === 'dock'
                    ? 'Table Livr.'
                    : st.barcodeType === 'article'
                    ? 'Pièce'
                    : st.expectedBarcode.includes('COLLECTE')
                    ? 'Table Coll.'
                    : 'Bac';
                return (
                  <div
                    key={st.id}
                    className={`flex items-center gap-1 px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-lg sm:rounded-xl text-[9px] sm:text-[10px] font-mono font-black border shrink-0 transition-all ${
                      st.completed
                        ? 'bg-emerald-100 border-emerald-400 text-emerald-800'
                        : isCurrent
                        ? isPoste1
                          ? 'bg-sky-600 border-sky-700 text-white shadow-sm'
                          : 'bg-amber-500 border-amber-600 text-slate-950 shadow-sm'
                        : 'bg-slate-100 border-slate-200 text-slate-500'
                    }`}
                  >
                    <span>{st.completed ? '✓' : `${idx + 1}.`}</span>
                    <span>{shortLabel}</span>
                  </div>
                );
              })}
            </div>

            {/* Instruction Prompt */}
            <div className="bg-blue-50/90 p-2.5 sm:p-4 rounded-xl sm:rounded-2xl border-2 border-blue-200 space-y-0.5 sm:space-y-1.5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] sm:text-[11px] font-mono uppercase font-bold text-blue-800 flex items-center space-x-1">
                  <Zap className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  <span>Étape {completedStepsCount + 1}/{totalStepsCount} — À faire :</span>
                </span>
                {(() => {
                  const currentIdx = mission.steps.findIndex((s) => s.id === currentStep.id);
                  const nextUpcomingLocation = mission.steps
                    .slice(currentIdx + 1)
                    .find((s) => !s.completed && s.barcodeType === 'location' && !s.expectedBarcode.includes('COLLECTE'));
                  if (!nextUpcomingLocation) return null;
                  return (
                    <span className="text-[10px] font-mono font-black text-amber-900 bg-amber-200/80 border border-amber-300 px-1.5 py-0.5 rounded-md shrink-0">
                      ⏭️ {nextUpcomingLocation.expectedBarcode}
                    </span>
                  );
                })()}
              </div>
              <p className="text-xs sm:text-xl font-extrabold text-slate-900 leading-snug">
                {currentStep.instruction}
              </p>
            </div>

            {/* Big Physical Target Display (Compact côte à côte sur Zebra pour tenir sur 1 écran) */}
            <div className="bg-slate-50 p-2.5 sm:p-5 rounded-xl sm:rounded-2xl border-2 border-dashed border-slate-300 flex flex-row items-center justify-between gap-2.5 sm:gap-4 text-left shadow-sm">
              <div className="space-y-0.5 sm:space-y-1 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] sm:text-xs uppercase font-mono text-slate-500 block font-bold">
                    {currentStep.barcodeType === 'location' ? '📍 Emplacement :' : currentStep.barcodeType === 'dock' ? '🚚 Quai :' : '📦 Pièce :'}
                  </span>
                  {requiredQty > 1 && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-mono text-[10px] sm:text-xs font-black border border-amber-300">
                      Qté : {currentScannedQty}/{requiredQty}
                    </span>
                  )}
                </div>
                <div className="text-sm sm:text-lg font-black text-slate-900 leading-tight truncate">
                  {displayTargetLabel}
                </div>
                {matchedItem?.lrCode && (
                  <span className="text-[10px] sm:text-xs font-mono text-blue-700 font-bold block truncate">
                    Réf L/R : {matchedItem.lrCode}
                  </span>
                )}
                {currentStep.hint && (
                  <p className="text-[10px] sm:text-xs text-slate-600 italic leading-tight line-clamp-2">
                    💡 {currentStep.hint}
                  </p>
                )}
              </div>

              {/* Expected Barcode High-Vis Badge */}
              <div className="bg-amber-50 px-2.5 sm:px-4 py-1.5 sm:py-3 rounded-xl sm:rounded-2xl border-2 border-amber-400 shadow-sm text-center shrink-0">
                <span className="text-[9px] sm:text-[10px] text-amber-800 font-mono block font-bold">Attendu</span>
                <span className="text-xs sm:text-xl font-black font-mono text-amber-950 tracking-wider">
                  {currentStep.expectedBarcode}
                </span>
              </div>
            </div>

            {/* BOUTON CAMÉRA PRINCIPAL ULTRA-RAPIDE (Fonctionne sur TOUS les Zebra, anciens & récents) */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsCameraOpen(true);
              }}
              className="w-full py-2.5 sm:py-3.5 px-4 sm:px-5 rounded-xl sm:rounded-2xl bg-gradient-to-r from-blue-600 to-sky-600 hover:from-blue-700 hover:to-sky-700 active:scale-[0.99] text-white text-xs sm:text-base font-black flex items-center justify-center gap-2 shadow-lg shadow-blue-600/25 transition-all cursor-pointer"
              title="Scanner instantanément avec l'appareil photo du terminal"
            >
              <Camera className="w-4 h-4 sm:w-5 sm:h-5 text-white shrink-0" />
              <span>📷 FLASHER AVEC LA CAMÉRA (RAPIDE)</span>
            </button>

            {/* DEDICATED VISIBLE WMS SCAN BOX FOR ZEBRA LASER & KEYSTROKES */}
            <div className="bg-slate-50 p-2 sm:p-3.5 rounded-xl sm:rounded-2xl border-2 border-blue-600/50 shadow-sm space-y-1.5 sm:space-y-2">
              <div className="flex items-center justify-between text-[11px] sm:text-xs font-mono">
                <span className="text-slate-800 font-bold flex items-center gap-1.5">
                  <ScanBarcode className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600 animate-pulse" />
                  <span>Ou Scan Laser Zebra (Gâchette)</span>
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    ref={scanInputRef}
                    type="text"
                    inputMode="none"
                    autoCapitalize="off"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={scanInputValue}
                    onChange={handleInputChange}
                    onKeyDown={handleInputKeyDown}
                    onPaste={(e) => {
                      const pasted = e.clipboardData?.getData('text') || '';
                      const clean = pasted.replace(/[\r\n\t]/g, '').trim().toUpperCase();
                      if (clean.length >= 2) {
                        e.preventDefault();
                        triggerScan(clean);
                      }
                    }}
                    placeholder="Visez avec le laser Zebra..."
                    className="zebra-barcode-catcher w-full bg-white border-2 border-slate-300 focus:border-blue-600 rounded-xl px-3 py-2 sm:py-2.5 text-xs sm:text-base text-slate-900 font-mono font-bold tracking-wider placeholder:text-slate-400 focus:outline-none transition-all shadow-inner"
                    autoFocus
                  />
                  {scanInputValue && (
                    <span className="absolute right-3 top-2 text-xs font-mono text-amber-600 animate-pulse font-bold">
                      Lecture...
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (scanInputValue.trim()) {
                      triggerScan(scanInputValue);
                    }
                  }}
                  className="px-3.5 sm:px-4 py-2 sm:py-2.5 bg-[#0c1e3a] hover:bg-[#16325c] text-white font-black text-xs rounded-xl shadow-md transition-all cursor-pointer shrink-0"
                >
                  OK
                </button>
              </div>
            </div>

            {/* Secondary Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div className="flex items-center flex-wrap gap-2 w-full sm:w-auto">
                {currentStep.barcodeType === 'article' && onDeclareAnomaly && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setAnomalyQty(Math.max(0, currentScannedQty));
                      setIsAnomalyModalOpen(true);
                    }}
                    className="flex-1 sm:flex-none px-3 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-sm"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                    <span>Écart Stock ?</span>
                  </button>
                )}

                {/* Dev Simulation Button (affiché uniquement si strictScanOnly est désactivé) */}
                {!strictScanOnly ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerScan(currentStep.expectedBarcode);
                    }}
                    className="px-3 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-mono font-bold border border-slate-300 transition-colors cursor-pointer shadow-sm"
                    title="Simule le scan si la douchette physique n'est pas connectée"
                  >
                    Flasher {requiredQty > 1 ? `(${currentScannedQty + 1}/${requiredQty})` : ''}
                  </button>
                ) : (
                  <div className="px-3 py-2 rounded-xl bg-slate-100 border border-slate-300 text-[11px] font-mono text-slate-700 flex items-center gap-1.5">
                    <ScanBarcode className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Scan réel requis</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* Mission Completed Card */
          <div className="w-full bg-white rounded-3xl p-5 sm:p-8 border-2 border-emerald-500 text-center space-y-5 shadow-xl animate-fade-in max-w-xl mx-auto text-slate-900">
            {/* Celebration Icon */}
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto shadow-md">
              <Sparkles className="w-9 h-9 sm:w-11 sm:h-11 animate-pulse" />
            </div>

            {/* Heading */}
            <div>
              <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-emerald-700 block mb-1">
                {currentMissionIndex + 1 < missions.length
                  ? `COMMANDE ${currentMissionIndex + 1}/${missions.length} EXPÉDIÉE !`
                  : 'CHALLENGE ACCOMPLI • TOUTES LES COMMANDES SONT TRAITÉES !'}
              </span>
              <h2 className="text-xl sm:text-2xl font-black text-slate-900">
                {currentMissionIndex + 1 < missions.length
                  ? 'Super travail d\'équipe !'
                  : '🏆 PERFORMANCE EXCEPTIONNELLE DU BINÔME !'}
              </h2>
            </div>

            {/* Score & Badges Dashboard */}
            <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 flex items-center justify-around gap-2">
              <div>
                <span className="text-[10px] font-mono uppercase text-slate-500 font-bold block">
                  Score Duo
                </span>
                <span className="text-2xl sm:text-3xl font-black font-mono text-emerald-700">
                  {score} <span className="text-xs text-slate-400 font-normal">pts</span>
                </span>
              </div>
              <div className="h-8 w-px bg-slate-200" />
              <div>
                <span className="text-[10px] font-mono uppercase text-slate-500 font-bold block">
                  Temps Restant
                </span>
                <span className="text-xl sm:text-2xl font-black font-mono text-amber-700">
                  {formatTime(shiftSecondsRemaining)}
                </span>
              </div>
              <div className="h-8 w-px bg-slate-200" />
              <div>
                <span className="text-[10px] font-mono uppercase text-slate-500 font-bold block">
                  Précision
                </span>
                <span className="text-xl sm:text-2xl font-black font-mono text-blue-700">
                  {accuracy}%
                </span>
              </div>
            </div>

            {/* Action Buttons based on status */}
            <div className="space-y-3 pt-1">
              {currentMissionIndex + 1 < missions.length ? (
                /* Next Mission Available */
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onNextMission?.();
                    }}
                    className="w-full py-4 px-6 bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-500 hover:from-emerald-500 hover:to-teal-400 text-white font-display font-black text-base sm:text-lg rounded-2xl shadow-lg shadow-emerald-600/20 flex items-center justify-center gap-2 cursor-pointer transition-all hover:scale-[1.02] active:scale-[0.98]"
                  >
                    <span>PASSER À LA COMMANDE SUIVANTE ({currentMissionIndex + 2}/{missions.length})</span>
                    <ChevronRight className="w-5 h-5 stroke-[3]" />
                  </button>
                  <p className="text-xs font-mono text-emerald-800 animate-pulse">
                    ⚡ Passage automatique dans quelques instants, ou cliquez ci-dessus pour enchaîner immédiatement !
                  </p>
                </div>
              ) : (
                /* All Missions Finished in this wave */
                <div className="space-y-3">
                  <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-950 font-medium">
                    📺 <strong>Score enregistré !</strong> Votre diplôme d'honneur s'affiche à la demande sur le <strong>Grand Écran</strong> (et peut être envoyé par mail).
                  </div>

                  {onSetWaitingForTv && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSetWaitingForTv();
                      }}
                      className="w-full py-4 px-5 bg-gradient-to-r from-[#0c1e3a] to-blue-800 hover:from-blue-900 hover:to-blue-700 text-white font-display font-black text-sm sm:text-base rounded-2xl shadow-lg flex items-center justify-center gap-2 cursor-pointer transition-all"
                    >
                      <Radio className="w-5 h-5 text-emerald-400" />
                      <span>TERMINER & ATTENDRE LE PROCHAIN DUO</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setNextCea(operatorCea);
                      setNextGuest('');
                      setNextMissionIdx(0);
                      setIsNextDuoModalOpen(true);
                    }}
                    className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-mono font-bold text-xs rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-all"
                  >
                    <Users className="w-4 h-4" />
                    <span>Ou enchaîner en manuel sur ce Zebra</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* 5. FOOTER FEEDBACK (Last scan log + diagnostic intelligent en cas d'erreur) */}
      <footer className="mt-auto pt-2 shrink-0 text-center font-mono text-xs text-slate-500">
        {lastScannedCode ? (
          <div className={`inline-flex flex-col items-center gap-0.5 bg-white px-3.5 py-1.5 rounded-xl border shadow-sm max-w-full ${
            lastScanStatus === 'invalid' ? 'border-rose-400 bg-rose-50/70' : 'border-slate-200'
          }`}>
            <div className="flex items-center gap-2">
              <span className="text-slate-600">Dernier code :</span>
              <strong className={`font-bold ${
                lastScanStatus === 'invalid' ? 'text-rose-600' : 'text-emerald-700'
              }`}>
                {lastScanStatus === 'invalid' ? '✗ ' : '✓ '}
                {lastScannedCode}
              </strong>
            </div>
            {lastScanStatus === 'invalid' && lastErrorHint && (
              <span className="text-[11px] font-sans font-bold text-rose-700 leading-tight">
                💡 {lastErrorHint}
              </span>
            )}
          </div>
        ) : (
          <span>Visez les étiquettes avec le laser de la douchette ou le scanner caméra.</span>
        )}
      </footer>

      {/* CAMERA SCANNER MODAL (Lazy-loaded uniquement à l'ouverture) */}
      {isCameraOpen && (
        <Suspense fallback={null}>
          <CameraScannerModal
            isOpen={isCameraOpen}
            onClose={() => setIsCameraOpen(false)}
            onScan={(code) => triggerScan(code)}
            expectedCodeHint={activeHazard ? activeHazard.expected_barcode : currentStep?.expectedBarcode}
            expectedLabelHint={activeHazard ? activeHazard.title : displayTargetLabel}
          />
        </Suspense>
      )}

      {/* PROCHAIN DUO / ENCHAÎNEMENT RAPIDE MODAL (ZEBRA STANDALONE) */}
      {isNextDuoModalOpen && (
        <div
          className="fixed inset-0 z-[9999] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="bg-white border-2 border-[#0c1e3a] rounded-3xl p-5 max-w-md w-full shadow-2xl space-y-4 text-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2.5">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-white font-black ${isPoste1 ? 'bg-sky-600' : 'bg-amber-500'}`}>
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] font-mono font-bold uppercase text-slate-500 block">
                    {stationName} • Enchaînement Rapide
                  </span>
                  <h3 className="text-base font-black text-slate-900">Préparer le Prochain Duo</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsNextDuoModalOpen(false)}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-bold cursor-pointer"
              >
                Fermer
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-[11px] font-mono font-bold uppercase text-slate-600 block mb-1">
                  Collaborateur GT :
                </label>
                <input
                  type="text"
                  value={nextCea}
                  onChange={(e) => setNextCea(e.target.value)}
                  placeholder="Prénom du collaborateur"
                  className="w-full bg-slate-50 border-2 border-slate-300 focus:border-blue-600 rounded-xl px-3 py-2.5 text-sm font-bold text-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="text-[11px] font-mono font-bold uppercase text-slate-600 block mb-1">
                  Prénom de l'Invité (Prochain Joueur) :
                </label>
                <input
                  type="text"
                  value={nextGuest}
                  onChange={(e) => setNextGuest(e.target.value)}
                  placeholder="Ex: Camille, Lucas..."
                  autoFocus
                  className="w-full bg-slate-50 border-2 border-slate-300 focus:border-blue-600 rounded-xl px-3 py-2.5 text-sm font-black text-slate-900 focus:outline-none"
                />
              </div>

              {missions.length > 0 && (
                <div>
                  <label className="text-[11px] font-mono font-bold uppercase text-slate-600 block mb-1">
                    Mission de départ :
                  </label>
                  <select
                    value={nextMissionIdx}
                    onChange={(e) => setNextMissionIdx(Number(e.target.value))}
                    className="w-full bg-slate-50 border-2 border-slate-300 focus:border-blue-600 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-900 focus:outline-none"
                  >
                    {missions.map((m, idx) => (
                      <option key={m.id || idx} value={idx}>
                        #{idx + 1} • {m.title} ({m.steps.length} étapes)
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  const cea = nextCea.trim() || operatorCea || 'Collaborateur GT';
                  const guest = nextGuest.trim() || 'Invité';
                  if (onStartNextDuo) {
                    onStartNextDuo(cea, guest, nextMissionIdx);
                  } else if (onRestartShift) {
                    onRestartShift();
                  }
                  setIsNextDuoModalOpen(false);
                }}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black text-sm shadow-md flex items-center justify-center gap-2 cursor-pointer"
              >
                <Zap className="w-4 h-4" />
                <span>Lancer ce Duo immédiatement</span>
              </button>

              {onSetWaitingForTv && (
                <button
                  type="button"
                  onClick={() => {
                    onSetWaitingForTv();
                    setIsNextDuoModalOpen(false);
                  }}
                  className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Radio className="w-3.5 h-3.5 text-blue-600" />
                  <span>Mettre ce poste en attente du Top Départ TV</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ANOMALIE DE STOCK MODAL (ZEBRA COMPACT) */}
      {isAnomalyModalOpen && currentStep && (
        <div className="fixed inset-0 z-[9999] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border-2 border-amber-500 rounded-3xl p-5 max-w-sm w-full shadow-2xl space-y-4 text-slate-900">
            <div className="flex items-center space-x-2.5 text-amber-700">
              <AlertTriangle className="w-5 h-5 text-amber-600 animate-pulse shrink-0" />
              <div>
                <span className="text-[10px] font-mono font-bold uppercase text-amber-700 block">
                  Écart de Stock Réel
                </span>
                <h3 className="text-base font-black text-slate-900">{displayTargetLabel}</h3>
              </div>
            </div>

            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs space-y-1">
              <div className="text-slate-700">
                <span className="text-slate-500 font-mono">Attendu commande : </span>
                <strong className="text-amber-800">{requiredQty} pcs</strong>
              </div>
              <div className="text-slate-900 font-bold pt-1">
                Combien de pièces sont réellement présentes en rayon ?
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[0, 1, 2].filter(n => n < requiredQty).map((qty) => (
                <button
                  key={qty}
                  type="button"
                  onClick={() => setAnomalyQty(qty)}
                  className={`py-2.5 rounded-xl font-mono font-black text-xs border transition-all ${
                    anomalyQty === qty 
                      ? 'bg-amber-500 text-white border-amber-600 shadow-md shadow-amber-500/30'
                      : 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                  }`}
                >
                  {qty === 0 ? '0 (Rupture)' : `${qty} pc`}
                </button>
              ))}
            </div>

            <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[10px] text-amber-900">
              🛡️ <strong>Bonus Vigilance : +400 pts</strong> (Ajuste le stock WMS sans bloquer la livraison)
            </div>

            <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setIsAnomalyModalOpen(false)}
                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onDeclareAnomaly) {
                    onDeclareAnomaly(anomalyQty);
                  }
                  setIsAnomalyModalOpen(false);
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black text-xs shadow-md shadow-amber-600/20 flex items-center space-x-1 transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Valider (+400 pts)</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
