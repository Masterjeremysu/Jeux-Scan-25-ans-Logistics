import React, { useState, useRef, useEffect } from 'react';
import { 
  Settings, 
  Save, 
  RotateCcw, 
  Trash2, 
  Plus, 
  Check, 
  Cloud, 
  Download, 
  Upload, 
  AlertTriangle,
  Layers,
  Boxes,
  FileText,
  Clock,
  Award,
  Copy,
  ArrowUp,
  ArrowDown,
  Monitor,
  Flame,
  Globe,
  Radio,
  FileSpreadsheet,
  Zap,
  Bell,
  Play,
  Sparkles,
  Send,
  Building,
  ShieldAlert,
  CheckCircle2,
  Swords,
  QrCode,
  ExternalLink,
  Smartphone,
  MapPin,
  ShieldCheck
} from 'lucide-react';
import { 
  saveAppConfig,
  syncLocations,
  syncInventory,
  syncMissions,
  fetchInventory,
  fetchLocations,
  moveStockLoop,
  resetInventoryToNominal,
  resetAllScores, 
  resetLiveActivity,
  resetAllLiveStations,
  fetchDistractions,
  saveDistraction,
  deleteDistraction,
  triggerLiveHazard,
  updateStationLive,
  getRemoteLeaderboard,
  deleteScoreById,
  RemoteScore
} from '../services/supabaseClient';
import { ConfirmModal } from './ConfirmModal';
import { SmartImportModal } from './SmartImportModal';
import { showToast } from './ToastNotification';
import { detectItemShelfLane, filterMissionsForStation, generateAutoBalancedMissions } from '../services/autoLoopMissionGenerator';
import { Mission, MissionStep, InventoryItem, AppConfig, Distraction, LiveHazard, WarehouseLocation } from '../types';

interface AdminConfigViewProps {
  appConfig: AppConfig;
  onUpdateAppConfig: (config: AppConfig) => void;
  locations: WarehouseLocation[];
  onUpdateLocations: (locations: WarehouseLocation[]) => void;
  missions: Mission[];
  onUpdateMissions: (missions: Mission[]) => void;
  inventory: InventoryItem[];
  onUpdateInventory: (inventory: InventoryItem[]) => void;
}

export const AdminConfigView: React.FC<AdminConfigViewProps> = ({
  appConfig,
  onUpdateAppConfig,
  locations,
  onUpdateLocations,
  missions,
  onUpdateMissions,
  inventory,
  onUpdateInventory
}) => {
  const [activeTab, setActiveTab] = useState<'branding' | 'rules' | 'stations' | 'missions' | 'inventory' | 'locations' | 'hazards' | 'database'>('branding');
  const [localConfig, setLocalConfig] = useState<AppConfig>(appConfig);
  const [localMissions, setLocalMissions] = useState<Mission[]>(missions);
  const [localInventory, setLocalInventory] = useState<InventoryItem[]>(inventory);
  const [localLocations, setLocalLocations] = useState<WarehouseLocation[]>(locations);
  const [selectedMissionIndex, setSelectedMissionIndex] = useState<number>(0);
  const [manualBarcodeSteps, setManualBarcodeSteps] = useState<Record<number, boolean>>({});
  const [isSmartImportOpen, setIsSmartImportOpen] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isLocalEditingMissionsRef = useRef(false);
  const isLocalEditingLocationsRef = useRef(false);
  const isLocalEditingInventoryRef = useRef(false);

  // Snapshots JSON pour garantir ZÉRO boucle infinie Auto-Save <-> Supabase Realtime (fix CPU 100%)
  const serializeConfigOnly = (cfg: AppConfig) => {
    const { locations: _ignored, ...rest } = cfg;
    return JSON.stringify(rest);
  };
  const lastSyncedConfigRef = useRef<string>(serializeConfigOnly(appConfig));
  const lastSyncedLocationsRef = useRef<string>(JSON.stringify(locations));
  const lastSyncedMissionsRef = useRef<string>(JSON.stringify(missions));
  const lastSyncedInventoryRef = useRef<string>(JSON.stringify(inventory));

  // Synchronisation temps réel avec les props Supabase (sans déclencher d'auto-save inutile)
  useEffect(() => {
    if (!isLocalEditingInventoryRef.current) {
      lastSyncedInventoryRef.current = JSON.stringify(inventory);
      setLocalInventory(inventory);
    }
  }, [inventory]);

  useEffect(() => {
    if (!isLocalEditingLocationsRef.current) {
      lastSyncedLocationsRef.current = JSON.stringify(locations);
      setLocalLocations(locations);
    }
  }, [locations]);

  useEffect(() => {
    if (!isLocalEditingMissionsRef.current) {
      lastSyncedMissionsRef.current = JSON.stringify(missions);
      setLocalMissions(missions);
    }
  }, [missions]);

  useEffect(() => {
    lastSyncedConfigRef.current = serializeConfigOnly(appConfig);
    setLocalConfig(appConfig);
  }, [appConfig]);

  // Auto-Save debounced strict : ne sauvegarde QUE les tranches réellement modifiées par l'utilisateur
  const isInitialMount = useRef(true);
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }

    const timer = setTimeout(() => {
      const cfgJson = serializeConfigOnly(localConfig);
      if (cfgJson !== lastSyncedConfigRef.current) {
        lastSyncedConfigRef.current = cfgJson;
        onUpdateAppConfig(localConfig);
      }

      const locJson = JSON.stringify(localLocations);
      if (locJson !== lastSyncedLocationsRef.current) {
        lastSyncedLocationsRef.current = locJson;
        onUpdateLocations(localLocations);
      }

      const misJson = JSON.stringify(localMissions);
      if (misJson !== lastSyncedMissionsRef.current) {
        lastSyncedMissionsRef.current = misJson;
        onUpdateMissions(localMissions);
      }

      const invJson = JSON.stringify(localInventory);
      if (invJson !== lastSyncedInventoryRef.current) {
        lastSyncedInventoryRef.current = invJson;
        onUpdateInventory(localInventory);
      }

      setTimeout(() => {
        isLocalEditingMissionsRef.current = false;
        isLocalEditingLocationsRef.current = false;
        isLocalEditingInventoryRef.current = false;
      }, 500);
    }, 900);

    return () => clearTimeout(timer);
  }, [localConfig, localMissions, localInventory, localLocations]);

  // Hazards & Distractions States
  const [distractions, setDistractions] = useState<Distraction[]>([]);
  const [targetStationForHazard, setTargetStationForHazard] = useState<string>('all');
  const [hazardFeedback, setHazardFeedback] = useState<string | null>(null);
  const [newClientName, setNewClientName] = useState<string>('');
  const [newDistraction, setNewDistraction] = useState<Partial<Distraction>>({
    title: '',
    description: '',
    severity: 'critical',
    expected_barcode: '',
    barcode_label: '',
    time_limit_seconds: 45,
    points_bonus: 600,
    is_active: true
  });

  // Match & Zebra QR Launch States
  const [duo1Cea, setDuo1Cea] = useState('Collaborateur GT 1');
  const [duo1Client, setDuo1Client] = useState('Invité 1');
  const [duo2Cea, setDuo2Cea] = useState('Collaborateur GT 2');
  const [duo2Client, setDuo2Client] = useState('Invité 2');
  const [showMatchQRs, setShowMatchQRs] = useState(false);
  const [matchSeed, setMatchSeed] = useState<number>(Date.now());

  // In-app stylish confirmation modal
  const [confirmConfig, setConfirmConfig] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    variant?: 'danger' | 'warning' | 'info' | 'success';
    singleAction?: boolean;
    action?: () => Promise<void> | void;
  }>({
    isOpen: false,
    title: '',
    message: ''
  });
  const [adminScores, setAdminScores] = useState<RemoteScore[]>([]);

  const loadAdminScores = async () => {
    const list = await getRemoteLeaderboard();
    setAdminScores(list);
  };

  useEffect(() => {
    loadAdminScores();
  }, [activeTab]);

  const baseUrl = (localConfig.publicUrl || 'https://jeux-scan-25-ans-logistics.vercel.app').replace(/\/$/, '');

  const handleLaunchMatch = async () => {
    const seed = Date.now();
    setMatchSeed(seed);

    // 1. Génère automatiquement les missions 0-collision (Étagère A / Étagère B) + rattrapage table
    let missionsPool = localMissions;
    try {
      const [freshInv, freshLocs] = await Promise.all([fetchInventory(), fetchLocations()]);
      const invToUse = freshInv.length > 0 ? freshInv : localInventory;
      const locsToUse = freshLocs.length > 0 ? freshLocs : localLocations;
      if (freshInv.length > 0) {
        setLocalInventory(freshInv);
        onUpdateInventory(freshInv);
      }
      const generated = generateAutoBalancedMissions(invToUse, locsToUse, localConfig, 2);
      if (generated.length > 0) {
        missionsPool = generated;
        isLocalEditingMissionsRef.current = false;
        lastSyncedMissionsRef.current = JSON.stringify(generated);
        setLocalMissions(generated);
        onUpdateMissions(generated);
      }
    } catch (err) {
      console.warn('[Admin] Fallback sur les missions actuelles:', err);
    }

    const p1Missions = filterMissionsForStation(missionsPool, 'poste-1');
    const p2Missions = filterMissionsForStation(missionsPool, 'poste-2');
    const m1 = p1Missions[0];
    const m2 = p2Missions[0];

    // 2. Réveille immédiatement les 2 Zebras en direct (status: 'in_progress', score: 0, step: 0)
    await Promise.all([
      updateStationLive({
        station_id: 'poste-1',
        station_name: 'Poste 1 (Scannette A)',
        operator_cea: duo1Cea.trim() || 'Collaborateur GT 1',
        client_guest: duo1Client.trim() || 'Invité 1',
        team_name: `Duo ${duo1Client.trim() || 'Invité 1'}`,
        current_mission_title: m1?.title || 'Livraison Étagère A',
        total_steps: m1?.steps?.length || 5,
        score: 0,
        combo: 0,
        progress_percent: 0,
        current_step_index: 0,
        status: 'in_progress',
        last_scan_code: null,
        last_scan_status: null
      }),
      updateStationLive({
        station_id: 'poste-2',
        station_name: 'Poste 2 (Scannette B)',
        operator_cea: duo2Cea.trim() || 'Collaborateur GT 2',
        client_guest: duo2Client.trim() || 'Invité 2',
        team_name: `Duo ${duo2Client.trim() || 'Invité 2'}`,
        current_mission_title: m2?.title || 'Livraison Étagère B',
        total_steps: m2?.steps?.length || 5,
        score: 0,
        combo: 0,
        progress_percent: 0,
        current_step_index: 0,
        status: 'in_progress',
        last_scan_code: null,
        last_scan_status: null
      })
    ]);

    showToast({
      title: '🚀 DUEL LANCÉ EN DIRECT SUR LES 2 ZEBRAS !',
      message: `Poste 1 (Étagère A) : ${duo1Client} | Poste 2 (Étagère B) : ${duo2Client}`,
      type: 'success',
      duration: 5000
    });
  };

  const handleSetZebrasStandby = async () => {
    await resetAllLiveStations();
    showToast({
      title: '📡 Les 2 Zebras sont en veille',
      message: 'Elles attendent le prochain Top Départ depuis l\'Admin ou l\'Arène TV.',
      type: 'info'
    });
  };

  // Remise à zéro complète "PRÊT POUR LE JOUR J" en 1 clic (Stock nominal + Table à 0 + Scores/Logs vidés + Missions A/B neuves + Mode Jour J)
  const handleFullJourJReset = () => {
    setConfirmConfig({
      isOpen: true,
      title: '🚀 Préparer le Stand pour le JOUR J (Reset Propre) ?',
      message:
        'Cette action va tout remettre à zéro proprement pour démarrer l\'événement :\n• Remet tous les bacs au stock nominal et vide la table (0 pièce sur table)\n• Efface les scores et logs de test\n• Met les 2 Zebras en veille prêtes au départ\n• Génère 6 missions neuves 0-collision (Étagère A + Étagère B)\n• Active le Mode Jour J (bouton virtuel « FLASHER » masqué)',
      confirmLabel: '🚀 Tout remettre à zéro (Jour J)',
      variant: 'warning',
      action: async () => {
        // 1. Remise au nominal du stock + table à 0
        await resetInventoryToNominal();
        const freshInv = await fetchInventory();
        const invToUse = freshInv.length > 0 ? freshInv : localInventory.map((it) => ({
          ...it,
          quantity: it.nominalQuantity ?? it.quantity,
          onTableQty: 0
        }));
        isLocalEditingInventoryRef.current = false;
        lastSyncedInventoryRef.current = JSON.stringify(invToUse);
        setLocalInventory(invToUse);
        onUpdateInventory(invToUse);

        // 2. Nettoyage scores de test, logs et mise en veille des 2 Zebras
        await Promise.all([
          resetAllScores(),
          resetLiveActivity(),
          resetAllLiveStations()
        ]);
        setAdminScores([]);

        // 3. Activation Mode Jour J (strictScanOnly = true)
        const nextConfig: AppConfig = { ...localConfig, strictScanOnly: true, autoLoopEnabled: true };
        lastSyncedConfigRef.current = serializeConfigOnly(nextConfig);
        setLocalConfig(nextConfig);
        onUpdateAppConfig(nextConfig);

        // 4. Génération d'un pack tout neuf de 6 missions 0-collision (Étagère A + Étagère B)
        const freshMissions = generateAutoBalancedMissions(invToUse, localLocations, nextConfig, 2);
        if (freshMissions.length > 0) {
          isLocalEditingMissionsRef.current = false;
          lastSyncedMissionsRef.current = JSON.stringify(freshMissions);
          setLocalMissions(freshMissions);
          setSelectedMissionIndex(0);
          onUpdateMissions(freshMissions);
        }

        showToast({
          title: '🎉 STAND 100 % PRÊT POUR LE JOUR J !',
          message: 'Stock nominal restauré, scores de test vidés, missions Étagère A/B générées et Mode Jour J activé !',
          type: 'success',
          duration: 7000
        });
      }
    });
  };

  // Load distractions on mount
  useEffect(() => {
    fetchDistractions().then((data) => {
      if (data && data.length > 0) {
        setDistractions(data);
      }
    });
  }, []);

  // Save all tables to Supabase in parallel
  const handleSaveAll = async () => {
    onUpdateAppConfig(localConfig);
    onUpdateLocations(localLocations);
    onUpdateMissions(localMissions);
    onUpdateInventory(localInventory);

    const { locations: _ignored, ...storedCfg } = localConfig;
    const [okCfg, okLoc, okMis, okInv] = await Promise.all([
      saveAppConfig(storedCfg),
      syncLocations(localLocations),
      syncMissions(localMissions),
      syncInventory(localInventory)
    ]);

    if (okCfg && okLoc && okMis && okInv) {
      showToast({
        title: 'Base Supabase Synchronisée',
        message: 'Config, emplacements, stock et missions enregistrés en temps réel',
        type: 'success'
      });
    } else {
      showToast({
        title: 'Synchronisation partielle',
        message: 'Vérifiez la connexion Supabase pour certains éléments',
        type: 'warning'
      });
    }
  };

  // Enregistrement dédié des articles du Stock (table wms_inventory)
  const handleSaveInventory = async () => {
    isLocalEditingInventoryRef.current = false;
    onUpdateInventory(localInventory);
    const success = await syncInventory(localInventory);

    if (success) {
      showToast({
        title: 'Stock Enregistré',
        message: `${localInventory.length} articles sauvegardés dans wms_inventory`,
        type: 'success'
      });
    } else {
      showToast({
        title: 'Erreur Sauvegarde Stock',
        message: 'Impossible de synchroniser wms_inventory avec Supabase',
        type: 'warning'
      });
    }
  };

  // Générer automatiquement une boucle Livraison (-1 bac/+1 table) + Collecte (+1 bac/-1 table) depuis le stock réel Supabase
  const handleGenerateAutoLoopMissions = () => {
    const autoMissions = generateAutoBalancedMissions(localInventory, localLocations, localConfig, 2);
    if (autoMissions.length === 0) {
      showToast({
        title: 'Stock insuffisant',
        message: 'Ajoutez au moins un article avec quantité > 0 et un emplacement pour générer la boucle automatique.',
        type: 'warning'
      });
      return;
    }
    setConfirmConfig({
      isOpen: true,
      title: 'Générer la Boucle 2 Étagères (0 Collision) ?',
      message: `Cette action crée ${autoMissions.length} missions strictement séparées : Poste 1 (Étagère A) et Poste 2 (Étagère B), avec rotation anti-redondance et rattrapage automatique des ${localInventory.filter((i) => (i.onTableQty || 0) > 0).length} pièce(s) sur table. Voulez-vous remplacer les missions actuelles ?`,
      confirmLabel: '⚡ Générer Étagère A + B',
      variant: 'info',
      action: async () => {
        isLocalEditingMissionsRef.current = false;
        setLocalMissions(autoMissions);
        setSelectedMissionIndex(0);
        onUpdateMissions(autoMissions);
        await syncMissions(autoMissions);
        showToast({
          title: '⚡ Pack 2 Étagères Généré (0 Collision) !',
          message: `${autoMissions.length} missions synchronisées : Couloir Bleu = Étagère A | Couloir Orange = Étagère B`,
          type: 'success'
        });
      }
    });
  };

  // Clear all missions
  const handleClearAllMissions = () => {
    setConfirmConfig({
      isOpen: true,
      title: 'Supprimer toutes les missions ?',
      message: 'Attention : Voulez-vous supprimer l\'ensemble des missions pour repartir d\'une feuille blanche ?',
      confirmLabel: 'Oui, tout supprimer',
      variant: 'danger',
      action: () => {
        setLocalMissions([]);
        setSelectedMissionIndex(0);
      }
    });
  };

  // Clear all inventory
  const handleClearAllInventory = () => {
    setConfirmConfig({
      isOpen: true,
      title: 'Vider le catalogue de stock ?',
      message: 'Attention : Voulez-vous supprimer l\'ensemble des articles en stock ?',
      confirmLabel: 'Oui, vider le stock',
      variant: 'danger',
      action: () => {
        setLocalInventory([]);
      }
    });
  };

  // Reset scores on podium and TV arena stations
  const handleClearScores = () => {
    setConfirmConfig({
      isOpen: true,
      title: 'Purger le classement et l\'Arène TV ?',
      message: 'Attention : Voulez-vous vraiment effacer tous les scores du classement ET réinitialiser les 2 postes TV à zéro pour le prochain match ?',
      confirmLabel: 'Purger le classement & TV',
      variant: 'danger',
      action: async () => {
        const ok = await resetAllScores();
        await resetAllLiveStations(localConfig.availableStations);
        if (ok) {
          setAdminScores([]);
        }
      }
    });
  };

  // Delete individual score by admin
  const handleDeleteAdminScore = (id: string, name: string) => {
    setConfirmConfig({
      isOpen: true,
      title: 'Supprimer ce score ?',
      message: `Voulez-vous supprimer définitivement le score de "${name}" du classement ?`,
      confirmLabel: 'Supprimer définitivement',
      variant: 'danger',
      action: async () => {
        const ok = await deleteScoreById(id);
        if (ok) {
          setAdminScores((prev) => prev.filter((s) => s.id !== id));
        }
      }
    });
  };

  // Reset live scans
  const handleClearLiveScans = () => {
    setConfirmConfig({
      isOpen: true,
      title: 'Effacer l\'historique des scans ?',
      message: 'Voulez-vous réinitialiser le journal des scans en direct affiché sur l\'arène ?',
      confirmLabel: 'Effacer l\'historique',
      variant: 'warning',
      action: async () => {
        await resetLiveActivity();
      }
    });
  };

  // Export JSON configuration file (complet avec emplacements)
  const handleExportJson = () => {
    const payload = {
      exportDate: new Date().toISOString(),
      config: localConfig,
      locations: localLocations,
      missions: localMissions,
      inventory: localInventory
    };
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(payload, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `wms_scenario_${Date.now()}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  // Import JSON configuration file
  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        if (parsed.config) setLocalConfig(parsed.config);
        if (Array.isArray(parsed.locations)) setLocalLocations(parsed.locations);
        if (Array.isArray(parsed.missions)) setLocalMissions(parsed.missions);
        if (Array.isArray(parsed.inventory)) setLocalInventory(parsed.inventory);
        setSelectedMissionIndex(0);
        showToast({
          title: 'Import Réussi',
          message: 'Fichier JSON importé avec succès dans l\'éditeur (sauvegarde auto en cours)',
          type: 'success'
        });
      } catch {
        setConfirmConfig({
          isOpen: true,
          title: 'Format Invalide',
          message: 'Le fichier sélectionné n\'est pas un fichier JSON valide ou est corrompu.',
          confirmLabel: 'Compris',
          singleAction: true,
          variant: 'danger'
        });
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Dedicated Save Missions Handler (table wms_missions)
  const handleSaveMissions = async () => {
    isLocalEditingMissionsRef.current = false;
    onUpdateMissions(localMissions);
    const success = await syncMissions(localMissions);
    if (success) {
      showToast({
        title: 'Missions Sauvegardées !',
        message: `${localMissions.length} scénario(s) synchronisé(s) dans wms_missions`,
        type: 'success'
      });
    } else {
      showToast({
        title: 'Erreur Sauvegarde Missions',
        message: 'Impossible de synchroniser wms_missions avec Supabase',
        type: 'warning'
      });
    }
  };

  // Immutable mission field updater
  const updateMissionField = (field: keyof Mission, value: any) => {
    isLocalEditingMissionsRef.current = true;
    setLocalMissions((prev) =>
      prev.map((m, idx) => (idx === selectedMissionIndex ? { ...m, [field]: value } : m))
    );
  };

  // Immutable step field updater
  const updateStepField = (stepIdx: number, field: keyof MissionStep, value: any) => {
    isLocalEditingMissionsRef.current = true;
    setLocalMissions((prev) =>
      prev.map((m, mIdx) => {
        if (mIdx !== selectedMissionIndex) return m;
        const newSteps = m.steps.map((st, sIdx) =>
          sIdx === stepIdx ? { ...st, [field]: value } : st
        );
        return { ...m, steps: newSteps };
      })
    );
  };

  // Duplicate a mission
  const handleDuplicateMission = (idx: number) => {
    isLocalEditingMissionsRef.current = true;
    const src = localMissions[idx];
    if (!src) return;
    const copy: Mission = {
      ...src,
      id: `mission-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: `${src.title} (Copie)`,
      code: `${src.code}-BIS`,
      steps: src.steps.map((s, i) => ({
        ...s,
        id: `step-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        completed: false,
        scannedCount: 0
      }))
    };
    const updated = [...localMissions, copy];
    setLocalMissions(updated);
    setSelectedMissionIndex(updated.length - 1);
    showToast({
      title: 'Mission Dupliquée',
      message: `"${copy.title}" créée avec ses ${copy.steps.length} étapes`,
      type: 'success'
    });
  };

  // Add step to mission (with optional template item from inventory)
  const handleAddStep = (missionIdx: number, templateItem?: InventoryItem) => {
    isLocalEditingMissionsRef.current = true;
    const newStep: MissionStep = templateItem ? {
      id: `step-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      instruction: `Prélevez et scannez ${templateItem.name} (${templateItem.sku}).`,
      expectedBarcode: templateItem.sku,
      barcodeType: templateItem.category?.toLowerCase().includes('emplacement') ? 'location' : 'article',
      targetLabel: templateItem.name,
      lrCode: templateItem.lrCode || '',
      crLabel: templateItem.crLabel || templateItem.name,
      quantity: 1,
      scannedCount: 0,
      completed: false,
      hint: `Scannez l'étiquette code-barres ${templateItem.sku}.`
    } : {
      id: `step-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      instruction: 'Scannez la pièce / l\'emplacement requis.',
      expectedBarcode: 'ART-NOUVEAU',
      barcodeType: 'article',
      targetLabel: 'Nouvelle Pièce',
      lrCode: '',
      crLabel: '',
      quantity: 1,
      scannedCount: 0,
      completed: false,
      hint: 'Scannez le code affiché.'
    };

    const updated = localMissions.map((m, idx) => {
      if (idx !== missionIdx) return m;
      return {
        ...m,
        steps: [...m.steps, newStep]
      };
    });

    setLocalMissions(updated);
    showToast({
      title: 'Étape Ajoutée',
      message: `Nouvelle étape ajoutée (${updated[missionIdx].steps.length} étapes au total)`,
      type: 'info'
    });
  };

  // Duplicate a step within a mission
  const handleDuplicateStep = (missionIdx: number, stepIdx: number) => {
    isLocalEditingMissionsRef.current = true;
    const targetMission = localMissions[missionIdx];
    if (!targetMission || !targetMission.steps[stepIdx]) return;
    const srcStep = targetMission.steps[stepIdx];
    const copyStep: MissionStep = {
      ...srcStep,
      id: `step-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      instruction: `${srcStep.instruction} (Contrôle supplémentaire)`,
      completed: false,
      scannedCount: 0
    };
    const newSteps = [...targetMission.steps];
    newSteps.splice(stepIdx + 1, 0, copyStep);
    const updated = localMissions.map((m, idx) => idx === missionIdx ? { ...m, steps: newSteps } : m);
    setLocalMissions(updated);
    showToast({
      title: 'Étape Dupliquée',
      message: `Étape insérée en position #${stepIdx + 2}`,
      type: 'info'
    });
  };

  // Move step up/down
  const handleMoveStep = (missionIdx: number, stepIdx: number, direction: 'up' | 'down') => {
    isLocalEditingMissionsRef.current = true;
    const targetMission = localMissions[missionIdx];
    if (!targetMission) return;
    const targetIdx = direction === 'up' ? stepIdx - 1 : stepIdx + 1;
    if (targetIdx < 0 || targetIdx >= targetMission.steps.length) return;

    const newSteps = [...targetMission.steps];
    const temp = newSteps[stepIdx];
    newSteps[stepIdx] = newSteps[targetIdx];
    newSteps[targetIdx] = temp;

    const updated = localMissions.map((m, idx) => idx === missionIdx ? { ...m, steps: newSteps } : m);
    setLocalMissions(updated);
  };

  // Remove step from mission
  const handleRemoveStep = (missionIdx: number, stepIdx: number) => {
    isLocalEditingMissionsRef.current = true;
    const targetMission = localMissions[missionIdx];
    if (!targetMission) return;
    if (targetMission.steps.length <= 1) {
      showToast({
        title: 'Action impossible',
        message: 'Une mission doit contenir au minimum 1 étape de scan.',
        type: 'warning'
      });
      return;
    }
    const newSteps = targetMission.steps.filter((_, i) => i !== stepIdx);
    const updated = localMissions.map((m, idx) => idx === missionIdx ? { ...m, steps: newSteps } : m);
    setLocalMissions(updated);
  };

  // Sélecteur Intelligent d'Étape : remplit automatiquement code, désignation, type et consignes
  const handleSelectStepPreset = (missionIdx: number, stepIdx: number, rawCode: string) => {
    isLocalEditingMissionsRef.current = true;
    if (!rawCode) return;

    if (rawCode === '__custom__') {
      setManualBarcodeSteps(prev => ({ ...prev, [stepIdx]: true }));
      return;
    }

    // 1. Emplacement d'entrepôt
    const loc = localLocations.find(l => l.barcode === rawCode);
    if (loc) {
      setLocalMissions(prev => prev.map((m, mIdx) => {
        if (mIdx !== missionIdx) return m;
        const isDelivery = loc.barcode.includes('LIVRAISON') || loc.barcode.includes('RECEPTION') || loc.barcode.includes('DOCK');
        const cleanName = loc.label.split('(')[0].trim();
        const newSteps = m.steps.map((st, i) => i === stepIdx ? {
          ...st,
          expectedBarcode: loc.barcode,
          targetLabel: loc.label,
          lrCode: loc.lrCode || loc.barcode.replace(/^(ART|LOC)-/, '').replace(/-/g, '_'),
          crLabel: loc.crLabel || loc.label.toUpperCase(),
          barcodeType: isDelivery ? ('dock' as const) : ('location' as const),
          instruction: isDelivery
            ? `Acheminez la commande vers ${cleanName} et validez le scan final.`
            : `Rendez-vous à l'emplacement ${cleanName} et scannez l'étiquette.`,
          hint: `Visez l'étiquette code-barres ${loc.barcode}.`
        } : st);
        return { ...m, steps: newSteps };
      }));
      setManualBarcodeSteps(prev => ({ ...prev, [stepIdx]: false }));
      return;
    }

    // 2. Article du stock ERP
    const item = localInventory.find(i => i.sku === rawCode);
    if (item) {
      setLocalMissions(prev => prev.map((m, mIdx) => {
        if (mIdx !== missionIdx) return m;
        const currentQty = m.steps[stepIdx]?.quantity || 1;
        const newSteps = m.steps.map((st, i) => i === stepIdx ? {
          ...st,
          expectedBarcode: item.sku,
          targetLabel: item.name,
          lrCode: item.lrCode || item.sku.replace('ART-', 'REF_').replace(/-/g, '_'),
          crLabel: item.crLabel || item.name,
          barcodeType: 'article' as const,
          instruction: `Prélevez et scannez ${currentQty > 1 ? `les ${currentQty} ` : ''}${item.name} (${item.sku}).`,
          hint: currentQty > 1 ? `Scannez chaque pièce prélevée (${currentQty} pcs attendues).` : `Scannez le code-barres ${item.sku}.`
        } : st);
        return { ...m, steps: newSteps };
      }));
      setManualBarcodeSteps(prev => ({ ...prev, [stepIdx]: false }));
      return;
    }

    // Fallback valeur personnalisée
    updateStepField(stepIdx, 'expectedBarcode', rawCode);
  };

  // Add new mission from scratch (100 % basé sur les vrais emplacements & articles de la BDD)
  const handleAddMission = () => {
    isLocalEditingMissionsRef.current = true;
    const num = localMissions.length + 1;
    const firstLoc = localLocations[0];
    const lastLoc = localLocations[localLocations.length - 1] || firstLoc;
    const firstItem = localInventory[0];

    const newMission: Mission = {
      id: `mission-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: `Mission ${num} • Préparation Expédition`,
      code: `ORD-${Date.now().toString().slice(-4)}`,
      client: (localConfig.clientsCatalog && localConfig.clientsCatalog[0]) || localConfig.eventTitle || 'Client',
      priority: 'STANDARD',
      description: 'Préparez les articles demandés dans les emplacements configurés et validez l\'expédition.',
      timeLimitSeconds: 120,
      basePoints: 1200,
      steps: [
        {
          id: `step-${Date.now()}-1`,
          instruction: firstLoc
            ? `Rendez-vous à l'emplacement ${firstLoc.label} et scannez l'étiquette.`
            : 'Rendez-vous à l\'emplacement de stockage et scannez l\'étiquette.',
          expectedBarcode: firstLoc?.barcode || 'LOC-01',
          barcodeType: 'location',
          targetLabel: firstLoc?.label || 'Emplacement 01',
          lrCode: firstLoc?.lrCode || '',
          crLabel: firstLoc?.crLabel || (firstLoc?.label || 'EMPLACEMENT 01').toUpperCase(),
          quantity: 1,
          scannedCount: 0,
          completed: false,
          hint: 'Scannez l\'étiquette d\'emplacement.'
        },
        {
          id: `step-${Date.now()}-2`,
          instruction: firstItem
            ? `Prélevez et scannez ${firstItem.name} (${firstItem.sku}).`
            : 'Prélevez et scannez l\'article demandé.',
          expectedBarcode: firstItem?.sku || 'ART-01',
          barcodeType: 'article',
          targetLabel: firstItem?.name || 'Article 01',
          lrCode: firstItem?.lrCode || '',
          crLabel: firstItem?.crLabel || (firstItem?.name || 'ARTICLE 01').toUpperCase(),
          quantity: 1,
          scannedCount: 0,
          completed: false,
          hint: 'Scannez le code-barres de l\'article.'
        },
        {
          id: `step-${Date.now()}-3`,
          instruction: lastLoc
            ? `Déposez la commande à ${lastLoc.label} et validez.`
            : 'Déposez la commande en zone de livraison et validez.',
          expectedBarcode: lastLoc?.barcode || 'LOC-LIVRAISON',
          barcodeType: 'dock',
          targetLabel: lastLoc?.label || 'Zone Livraison',
          lrCode: lastLoc?.lrCode || '',
          crLabel: lastLoc?.crLabel || (lastLoc?.label || 'ZONE LIVRAISON').toUpperCase(),
          quantity: 1,
          scannedCount: 0,
          completed: false,
          hint: 'Scannez l\'emplacement final pour clôturer la mission.'
        }
      ]
    };
    const updated = [...localMissions, newMission];
    setLocalMissions(updated);
    setSelectedMissionIndex(updated.length - 1);
    showToast({
      title: 'Nouvelle Mission Créée',
      message: `Mission #${num} initialisée depuis votre catalogue Supabase`,
      type: 'success'
    });
  };

  // Add station
  const handleAddStation = () => {
    const num = (localConfig.availableStations?.length || 0) + 1;
    const newStation = {
      id: `poste-${num}`,
      name: `Poste ${num} (Scannette ${String.fromCharCode(64 + num)})`
    };
    setLocalConfig({
      ...localConfig,
      availableStations: [...(localConfig.availableStations || []), newStation]
    });
  };

  // Remove station
  const handleRemoveStation = (id: string) => {
    setLocalConfig({
      ...localConfig,
      availableStations: (localConfig.availableStations || []).filter((s) => s.id !== id)
    });
  };

  // Trigger Live Hazard across stations via Supabase
  const handleTriggerLiveHazard = async (d: Distraction) => {
    setHazardFeedback(`Envoi de l'aléa "${d.title}"...`);
    const hazardId = await triggerLiveHazard({
      target_station_id: targetStationForHazard,
      title: d.title,
      message: d.description,
      expected_barcode: d.expected_barcode,
      time_limit_seconds: d.time_limit_seconds,
      points_bonus: d.points_bonus,
      status: 'active'
    });

    if (hazardId) {
      setHazardFeedback(`⚡ Aléa envoyé avec succès à la station (${targetStationForHazard === 'all' ? 'Tous les postes' : targetStationForHazard}) !`);
      showToast({
        title: 'Aléa Déclenché en Direct',
        message: `${d.title} → Cible : ${targetStationForHazard === 'all' ? 'Tous les postes' : targetStationForHazard}`,
        type: 'hazard'
      });
    } else {
      setHazardFeedback('Erreur lors de l\'envoi de l\'aléa.');
    }
    setTimeout(() => setHazardFeedback(null), 3500);
  };

  // Trigger Surprise Client Rush Order
  const handleTriggerSurpriseOrder = async () => {
    const clients = localConfig.clientsCatalog && localConfig.clientsCatalog.length > 0
      ? localConfig.clientsCatalog
      : [localConfig.eventTitle || 'Client Urgent'];
    const randomClient = clients[Math.floor(Math.random() * clients.length)];
    if (localInventory.length === 0) {
      showToast({
        title: 'Stock vide',
        message: 'Ajoutez au moins un article dans le stock avant de déclencher une commande urgente.',
        type: 'warning'
      });
      return;
    }
    const randomItem = localInventory[Math.floor(Math.random() * localInventory.length)];

    setHazardFeedback(`Génération d'une commande imprévue pour "${randomClient}"...`);

    const hazardId = await triggerLiveHazard({
      target_station_id: targetStationForHazard,
      title: `🚨 COMMANDE CLIENT IMPRÉVUE : ${randomClient}`,
      message: `URGENCE EXPÉDITION : Le demandeur exige le prélèvement immédiat de ${randomItem.name} (${randomItem.sku}) !`,
      expected_barcode: randomItem.sku,
      time_limit_seconds: 60,
      points_bonus: 750,
      status: 'active'
    });

    if (hazardId) {
      setHazardFeedback(`📦 Commande client surprise envoyée en direct à (${targetStationForHazard === 'all' ? 'Tous les postes' : targetStationForHazard}) !`);
      showToast({
        title: 'Commande Surprise Déclenchée',
        message: `${randomClient} → Cible : ${targetStationForHazard === 'all' ? 'Tous les postes' : targetStationForHazard}`,
        type: 'hazard'
      });
    } else {
      setHazardFeedback('Erreur lors de l\'envoi de la commande imprévue.');
    }
    setTimeout(() => setHazardFeedback(null), 3500);
  };

  // Save new distraction template
  const handleSaveDistractionTemplate = async () => {
    if (!newDistraction.title || !newDistraction.expected_barcode) {
      setConfirmConfig({
        isOpen: true,
        title: 'Champs Obligatoires Manquants',
        message: 'Veuillez renseigner un titre et un code-barres attendu pour créer ce modèle d\'aléa.',
        confirmLabel: 'Compris',
        singleAction: true,
        variant: 'warning'
      });
      return;
    }

    const payload: Partial<Distraction> = {
      ...newDistraction,
      id: newDistraction.id || undefined,
      is_active: true
    };

    const ok = await saveDistraction(payload);
    if (ok) {
      const refreshed = await fetchDistractions();
      setDistractions(refreshed);
      setNewDistraction({
        title: '',
        description: '',
        severity: 'critical',
        expected_barcode: 'ART-KF40-INOX',
        barcode_label: 'Bride KF40 Inox',
        time_limit_seconds: 45,
        points_bonus: 600,
        is_active: true
      });
      showToast({
        title: 'Aléa Enregistré',
        message: 'Modèle d\'aléa enregistré avec succès dans Supabase',
        type: 'success'
      });
    }
  };

  // Delete distraction template
  const handleDeleteDistractionTemplate = (id: string) => {
    setConfirmConfig({
      isOpen: true,
      title: 'Supprimer ce modèle d\'aléa ?',
      message: 'Cet aléa sera retiré définitivement de la bibliothèque.',
      confirmLabel: 'Supprimer',
      variant: 'danger',
      action: async () => {
        await deleteDistraction(id);
        setDistractions((prev) => prev.filter((d) => d.id !== id));
        showToast({
          title: 'Aléa Retiré',
          message: 'Le modèle d\'aléa a été supprimé',
          type: 'info'
        });
      }
    });
  };

  // Add client to catalog
  const handleAddClientToCatalog = () => {
    if (!newClientName.trim()) return;
    const currentList = localConfig.clientsCatalog || [];
    setLocalConfig({
      ...localConfig,
      clientsCatalog: [...currentList, newClientName.trim()]
    });
    setNewClientName('');
  };

  // Remove client from catalog
  const handleRemoveClientFromCatalog = (idx: number) => {
    const currentList = [...(localConfig.clientsCatalog || [])];
    currentList.splice(idx, 1);
    setLocalConfig({
      ...localConfig,
      clientsCatalog: currentList
    });
  };

  // Add Location
  const handleAddNewLocation = () => {
    const num = localLocations.length + 1;
    const newLoc: WarehouseLocation = {
      id: `loc-${Date.now()}`,
      barcode: `LOC-ZONE-${num.toString().padStart(2, '0')}`,
      label: `Zone / Étagère #${num}`,
      lrCode: `LOC_Z${num}`,
      crLabel: `ZONE ETAGERE ${num}`,
      zone: 'Magasin Central'
    };
    setLocalLocations(prev => [...prev, newLoc]);
    showToast({
      title: 'Emplacement Ajouté',
      message: `"${newLoc.label}" créé (${newLoc.barcode})`,
      type: 'info'
    });
  };

  // Duplicate Location
  const handleDuplicateLocation = (loc: WarehouseLocation) => {
    const copy: WarehouseLocation = {
      ...loc,
      id: `loc-${Date.now()}`,
      barcode: `${loc.barcode}-BIS`,
      label: `${loc.label} (Copie)`,
      lrCode: `${loc.lrCode || 'LOC'}_BIS`
    };
    setLocalLocations(prev => [...prev, copy]);
    showToast({
      title: 'Emplacement Dupliqué',
      message: `${copy.label} créé`,
      type: 'info'
    });
  };

  // Update Location Field
  const handleUpdateLocationField = (id: string, field: keyof WarehouseLocation, value: any) => {
    setLocalLocations(prev => prev.map(loc => {
      if (loc.id !== id) return loc;
      const updated = { ...loc, [field]: value };
      if (field === 'label' && !loc.crLabel) {
        updated.crLabel = String(value).toUpperCase();
      }
      return updated;
    }));
  };

  // Delete Location
  const handleDeleteLocation = (id: string, label: string) => {
    setConfirmConfig({
      isOpen: true,
      title: 'Supprimer cet emplacement ?',
      message: `Voulez-vous supprimer l'emplacement "${label}" ? Les articles ou missions pointant vers lui devront être réassignés.`,
      confirmLabel: 'Supprimer',
      variant: 'danger',
      action: () => {
        setLocalLocations(prev => prev.filter(l => l.id !== id));
        showToast({
          title: 'Emplacement Supprimé',
          message: label,
          type: 'warning'
        });
      }
    });
  };

  // Auto-détecter les emplacements présents dans le Stock & les Missions et les ajouter à wms_locations
  const handleSyncLocationsFromStock = () => {
    const existingCodes = new Set(localLocations.map((l) => l.barcode.trim().toUpperCase()));
    const discovered: WarehouseLocation[] = [];

    localInventory.forEach((it) => {
      const code = (it.location || '').trim();
      if (code && !existingCodes.has(code.toUpperCase())) {
        existingCodes.add(code.toUpperCase());
        discovered.push({
          id: `loc-${Date.now()}-${discovered.length}`,
          barcode: code,
          label: code,
          lrCode: code.toUpperCase().replace(/[^A-Z0-9]+/g, '_'),
          crLabel: code.toUpperCase(),
          zone: 'Magasin Central'
        });
      }
    });

    localMissions.forEach((m) => {
      m.steps.forEach((s) => {
        if ((s.barcodeType === 'location' || s.barcodeType === 'dock') && s.expectedBarcode) {
          const code = s.expectedBarcode.trim();
          if (code && !existingCodes.has(code.toUpperCase())) {
            existingCodes.add(code.toUpperCase());
            discovered.push({
              id: `loc-${Date.now()}-${discovered.length}`,
              barcode: code,
              label: s.targetLabel || code,
              lrCode: s.lrCode || code.toUpperCase().replace(/[^A-Z0-9]+/g, '_'),
              crLabel: s.crLabel || (s.targetLabel || code).toUpperCase(),
              zone: s.barcodeType === 'dock' ? 'Expédition / Quais' : 'Zone Missions'
            });
          }
        }
      });
    });

    if (discovered.length === 0) {
      showToast({
        title: 'Tout est déjà synchronisé',
        message: 'Tous les emplacements du stock et des missions existent déjà dans wms_locations.',
        type: 'info'
      });
      return;
    }

    isLocalEditingLocationsRef.current = true;
    setLocalLocations((prev) => [...prev, ...discovered]);
    showToast({
      title: `${discovered.length} emplacement(s) détecté(s)`,
      message: 'Ajoutés automatiquement depuis votre stock et vos missions.',
      type: 'success'
    });
  };

  // Dedicated Save Locations (table wms_locations)
  const handleSaveLocations = async () => {
    isLocalEditingLocationsRef.current = false;
    onUpdateLocations(localLocations);
    const ok = await syncLocations(localLocations);
    if (ok) {
      showToast({
        title: 'Emplacements Enregistrés',
        message: `${localLocations.length} emplacements physiques synchronisés dans wms_locations`,
        type: 'success'
      });
    } else {
      showToast({
        title: 'Erreur Emplacements',
        message: 'Impossible de synchroniser wms_locations avec Supabase',
        type: 'warning'
      });
    }
  };

  return (
    <div className="min-h-[calc(100vh-65px)] p-3 sm:p-5 flex flex-col gap-4 max-w-7xl mx-auto w-full select-none text-slate-900">
      {/* Top Banner */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-md flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center space-x-3.5">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 shrink-0">
            <Settings className="w-6 h-6 animate-spin-slow" />
          </div>
          <div>
            <h2 className="text-xl sm:text-2xl font-black text-slate-900 flex items-center space-x-2">
              <span>AXE DE PARAMÉTRAGE INTÉGRAL (CMS DE JEU)</span>
            </h2>
            <p className="text-xs text-slate-600">
              Construisez vos scénarios, missions, codes-barres et règles sans aucune contrainte de code en dur.
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2 shrink-0">
          <button
            onClick={handleSaveAll}
            className="px-6 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs flex items-center space-x-2 shadow-md transition-all cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>Enregistrer & Synchroniser Tout</span>
          </button>
        </div>
      </div>

      {/* 🎯 ASSISTANT RÉGIE : COACH ANIMATEUR JOUR J (GUIDE PAS-À-PAS + ACTIONS 1-CLIC) */}
      {(() => {
        const knownCodes = new Set<string>();
        localLocations.forEach((l) => {
          if (l.barcode) knownCodes.add(l.barcode.trim().toUpperCase());
          if (l.lrCode) knownCodes.add(l.lrCode.trim().toUpperCase());
          (l.aliases || []).forEach((a) => knownCodes.add(a.trim().toUpperCase()));
        });
        localInventory.forEach((it) => {
          if (it.sku) knownCodes.add(it.sku.trim().toUpperCase());
          if (it.lrCode) knownCodes.add(it.lrCode.trim().toUpperCase());
          (it.aliases || []).forEach((a) => knownCodes.add(a.trim().toUpperCase()));
        });

        const missionWarnings: string[] = [];
        localMissions.forEach((m) => {
          m.steps.forEach((s, idx) => {
            const code = (s.expectedBarcode || '').trim().toUpperCase();
            if (code && !knownCodes.has(code)) {
              missionWarnings.push(`Mission « ${m.title} » (étape ${idx + 1}) : code « ${s.expectedBarcode} » introuvable dans le stock/emplacements.`);
            }
          });
        });

        const distractionWarnings: string[] = [];
        distractions.forEach((d) => {
          const code = (d.expected_barcode || '').trim().toUpperCase();
          if (d.is_active && code && !knownCodes.has(code)) {
            distractionWarnings.push(`Aléa « ${d.title} » : code « ${d.expected_barcode} » absent du stock/emplacements.`);
          }
        });

        const itemsOnTable = localInventory.filter((it) => (it.onTableQty || 0) > 0);
        const totalOnTable = itemsOnTable.reduce((acc, it) => acc + (it.onTableQty || 0), 0);
        const itemsInBins = localInventory.filter((it) => it.quantity > 0 && it.location);
        const zeroStockItems = localInventory.filter((it) => it.quantity <= 0);
        const deliveryCode = localConfig.deliveryTableBarcode || 'LOC-ETAGERE-LIVRAISON';
        const collectCode = localConfig.collectTableBarcode || 'LOC-ETAGERE-COLLECTE';

        // Suggestions d'amorçage Relais : 2 pièces Étagère A + 2 pièces Étagère B (pour que les 2 duos commencent par une Collecte !)
        const itemsInBinsA = itemsInBins.filter((it) => detectItemShelfLane(it, localLocations).station === 'poste-1');
        const itemsInBinsB = itemsInBins.filter((it) => detectItemShelfLane(it, localLocations).station === 'poste-2');
        const seedCandidates = [...itemsInBinsA.slice(0, 2), ...itemsInBinsB.slice(0, 2)];

        const handleSeedTable = async () => {
          if (seedCandidates.length === 0) return;
          isLocalEditingInventoryRef.current = true;
          isLocalEditingMissionsRef.current = true;
          const seededIds = new Set(seedCandidates.map((c) => c.id));
          const updatedInv = localInventory.map((it) =>
            seededIds.has(it.id)
              ? { ...it, quantity: Math.max(0, it.quantity - 1), onTableQty: (it.onTableQty || 0) + 1 }
              : it
          );
          lastSyncedInventoryRef.current = JSON.stringify(updatedInv);
          setLocalInventory(updatedInv);
          onUpdateInventory(updatedInv);
          await Promise.all(seedCandidates.map((c) => moveStockLoop(c.id, 'out')));

          // Régénérer immédiatement les 6 missions en Mode Relais (Collecte -> Livraison -> Inventaire)
          const relayMissions = generateAutoBalancedMissions(updatedInv, localLocations, localConfig, 2);
          if (relayMissions.length > 0) {
            lastSyncedMissionsRef.current = JSON.stringify(relayMissions);
            setLocalMissions(relayMissions);
            onUpdateMissions(relayMissions);
          }

          showToast({
            title: '📦 Relais Amorcé (2× A + 2× B) + 6 Missions Prêtes !',
            message: `Posez ces ${seedCandidates.length} pièces sur la table ${collectCode} — les 2 duos démarreront par une Collecte !`,
            type: 'success',
            duration: 1600
          });
          setTimeout(() => {
            isLocalEditingInventoryRef.current = false;
            isLocalEditingMissionsRef.current = false;
          }, 600);
        };

        const handleAutoFixDistractions = async () => {
          const invalidDistractions = distractions.filter((d) => {
            const code = (d.expected_barcode || '').trim().toUpperCase();
            return d.is_active && code && !knownCodes.has(code);
          });
          if (invalidDistractions.length === 0) return;

          const fallbackBarcodes = [
            itemsInBinsA[0]?.sku,
            itemsInBinsB[0]?.sku,
            deliveryCode,
            collectCode
          ].filter(Boolean) as string[];

          const updatedList = [...distractions];
          for (let i = 0; i < invalidDistractions.length; i++) {
            const d = invalidDistractions[i];
            const isDockLike = /camion|quai|transport|dock|livr/i.test(`${d.title} ${d.expected_barcode}`);
            const newCode = isDockLike
              ? deliveryCode
              : fallbackBarcodes[i % Math.max(1, fallbackBarcodes.length)] || deliveryCode;
            const matchedInv = localInventory.find((it) => it.sku === newCode);
            const patched: Distraction = {
              ...d,
              expected_barcode: newCode,
              barcode_label: matchedInv ? `${matchedInv.name} (${newCode})` : `Table Livraison (${newCode})`
            };
            await saveDistraction(patched);
            const idx = updatedList.findIndex((x) => x.id === d.id);
            if (idx !== -1) updatedList[idx] = patched;
          }
          setDistractions(updatedList);
          showToast({
            title: `✅ ${invalidDistractions.length} aléa(s) aligné(s) sur votre vrai stock !`,
            message: 'Toutes les incohérences ont été corrigées automatiquement.',
            type: 'success',
            duration: 1600
          });
        };

        const allWarnings = [...missionWarnings, ...distractionWarnings];
        const hasLaneA = localMissions.some((m) => m.assignedStation === 'poste-1');
        const hasLaneB = localMissions.some((m) => m.assignedStation === 'poste-2');
        const isStockClean = zeroStockItems.length === 0 && itemsInBins.length > 0;
        const isMissionsReady = allWarnings.length === 0 && hasLaneA && hasLaneB;
        const isScoresClean = adminScores.length === 0;
        const isStrictModeOn = Boolean(localConfig.strictScanOnly);

        const checklistItems = [
          {
            id: 'stock',
            done: isStockClean,
            title: totalOnTable > 0 ? 'Stock & Relais Table prêts' : 'Stock & Tables propres',
            detail: isStockClean
              ? totalOnTable > 0
                ? `${itemsInBins.length} bacs OK • Relais actif (${totalOnTable} pcs sur table)`
                : `${itemsInBins.length} bacs prêts • Table vide (amorçage Relais ci-dessous)`
              : `${zeroStockItems.length} bac(s) à 0 • ${totalOnTable} pièce(s) sur table`,
            actionLabel: '🔄 Stock à 0',
            onAction: async () => {
              await resetInventoryToNominal();
              const fresh = await fetchInventory();
              if (fresh.length > 0) {
                setLocalInventory(fresh);
                onUpdateInventory(fresh);
              }
              showToast({ title: 'Stock remis au nominal', message: 'Tous les bacs sont pleins et la table est vide.', type: 'success' });
            }
          },
          {
            id: 'missions',
            done: isMissionsReady,
            title: 'Missions 0-Collision (Étagère A + B)',
            detail: isMissionsReady
              ? `${localMissions.length} missions isolées (Poste 1 = A, Poste 2 = B)`
              : 'Cliquez pour générer les 6 missions isolées Étagère A / B',
            actionLabel: '⚡ Générer A + B',
            onAction: handleGenerateAutoLoopMissions
          },
          {
            id: 'scores',
            done: isScoresClean,
            title: 'Scores & logs de test nettoyés',
            detail: isScoresClean
              ? 'Classement vierge prêt pour les vrais invités'
              : `${adminScores.length} score(s) actuellement dans le classement`,
            actionLabel: '🧹 Vider tests',
            onAction: () => {
              setConfirmConfig({
                isOpen: true,
                title: 'Vider les scores et logs de test ?',
                message: `Effacer les ${adminScores.length} score(s) et le flux d'activité pour repartir d'un podium vierge ?`,
                confirmLabel: '🧹 Vider le classement',
                variant: 'danger',
                action: async () => {
                  await Promise.all([resetAllScores(), resetLiveActivity()]);
                  setAdminScores([]);
                  showToast({ title: 'Classement nettoyé', message: 'Podium et logs remis à zéro.', type: 'success' });
                }
              });
            }
          },
          {
            id: 'strict',
            done: isStrictModeOn,
            title: 'Mode Jour J (Scan réel obligatoire)',
            detail: isStrictModeOn
              ? 'Bouton virtuel « FLASHER » masqué sur les Zebras'
              : 'Mode Test actif — pensez à verrouiller avant l\'ouverture',
            actionLabel: '🔒 Activer Jour J',
            onAction: () => {
              const updated = { ...localConfig, strictScanOnly: true };
              setLocalConfig(updated);
              onUpdateAppConfig(updated);
              showToast({ title: '🔒 Mode Jour J activé', message: 'Seuls les vrais scans Zebra/Caméra sont acceptés.', type: 'success' });
            }
          }
        ];

        const doneCount = checklistItems.filter((c) => c.done).length;
        const allChecklistReady = doneCount === checklistItems.length;

        const toneStyles = allChecklistReady
          ? 'bg-emerald-50/90 border-emerald-400 text-emerald-950'
          : 'bg-amber-50/90 border-amber-300 text-amber-950';

        return (
          <div className={`rounded-3xl p-5 border-2 shadow-sm space-y-4 ${toneStyles}`}>
            {/* En-tête Checklist Interactive Jour J + Bouton Master Reset */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {allChecklistReady ? (
                  <CheckCircle2 className="w-7 h-7 text-emerald-600 shrink-0" />
                ) : (
                  <Sparkles className="w-7 h-7 text-amber-600 shrink-0" />
                )}
                <div>
                  <span className="text-[10px] font-mono font-black uppercase tracking-widest opacity-75 block">
                    CHECKLIST INTERACTIVE JOUR J • {doneCount}/{checklistItems.length} VALIDÉES
                  </span>
                  <p className="text-xs sm:text-sm font-black">
                    {allChecklistReady
                      ? '🎉 Stand 100 % prêt pour le Jour J ! Vous pouvez accueillir le premier Duo.'
                      : `⚡ ${checklistItems.length - doneCount} étape(s) restante(s) avant l'ouverture — corrigez-les ci-dessous ou lancez le Reset Propre en 1 clic.`}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleFullJourJReset}
                className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-[#0c1e3a] via-blue-900 to-indigo-900 hover:from-blue-900 hover:to-indigo-800 text-white font-black text-xs shadow-md flex items-center gap-2 cursor-pointer transition-all shrink-0"
                title="Remet stock nominal, vide table/scores/logs, génère les missions A/B et active le Mode Jour J"
              >
                <RotateCcw className="w-4 h-4 text-emerald-400" />
                <span>🚀 TOUT PRÉPARER JOUR J (RESET 1 CLIC)</span>
              </button>
            </div>

            {/* Grille interactive des 4 vérifications Jour J */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {checklistItems.map((step) => (
                <div
                  key={step.id}
                  className={`rounded-2xl p-3 border flex flex-col justify-between gap-2 bg-white/95 ${
                    step.done ? 'border-emerald-300' : 'border-amber-400 shadow-sm'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <span className="text-sm shrink-0 mt-0.5">{step.done ? '✅' : '⚠️'}</span>
                    <div className="min-w-0">
                      <span className={`text-xs font-black block leading-tight ${step.done ? 'text-emerald-900' : 'text-amber-950'}`}>
                        {step.title}
                      </span>
                      <span className="text-[10px] text-slate-600 leading-snug block mt-0.5">
                        {step.detail}
                      </span>
                    </div>
                  </div>
                  {!step.done && (
                    <button
                      type="button"
                      onClick={step.onAction}
                      className="w-full py-1.5 px-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[11px] cursor-pointer transition-colors"
                    >
                      {step.actionLabel}
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Guide physique : Quoi positionner sur le stand */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              {/* Carte 1 : Étagères / Bacs */}
              <div className="bg-white/90 rounded-2xl p-3.5 border border-slate-200/80 space-y-1.5 text-slate-800">
                <div className="font-black text-[11px] uppercase font-mono text-blue-800 flex items-center justify-between">
                  <span>1. Étagères & Bacs</span>
                  <span className="text-emerald-700">{itemsInBins.length}/{localInventory.length} OK</span>
                </div>
                <p className="text-[11px] text-slate-600">
                  Collez les <strong>{localLocations.length} étiquettes d'emplacements</strong> sur vos 2 étagères et vérifiez que chaque pièce est dans son bac.
                </p>
                {zeroStockItems.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      await resetInventoryToNominal();
                      showToast({ title: 'Stock remis au nominal', message: 'Toutes les quantités en bac sont restaurées', type: 'success' });
                    }}
                    className="mt-1 w-full py-1.5 px-2.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold text-[11px] cursor-pointer"
                  >
                    🔄 Remettre les {zeroStockItems.length} bac(s) à 0 au nominal
                  </button>
                )}
              </div>

              {/* Carte 2 : Table Collecte & Table Livraison */}
              <div className="bg-white/90 rounded-2xl p-3.5 border border-slate-200/80 space-y-1.5 text-slate-800">
                <div className="font-black text-[11px] uppercase font-mono text-amber-800 flex items-center justify-between">
                  <span>2. Tables Livraison & Collecte</span>
                  <span className="text-amber-700">{totalOnTable} pièce(s)</span>
                </div>
                {totalOnTable === 0 ? (
                  <>
                    <p className="text-[11px] text-slate-600">
                      Pour démarrer en <strong>Mode Relais (Collecte → Livraison → Inventaire)</strong>, posez ces 4 pièces (2× Étagère A + 2× Étagère B) sur la table :
                    </p>
                    {seedCandidates.length > 0 && (
                      <div className="text-[11px] font-mono bg-amber-50 border border-amber-200 rounded-lg p-2 space-y-1.5 text-amber-950">
                        {seedCandidates.map((c) => {
                          const lane = detectItemShelfLane(c, localLocations);
                          return (
                            <div key={c.id} className="space-y-0.5 border-b border-amber-200/60 last:border-b-0 pb-1 last:pb-0">
                              <div className="flex items-center gap-1 min-w-0">
                                <span className={`inline-block px-1 rounded text-[9px] font-black shrink-0 ${lane.station === 'poste-1' ? 'bg-sky-200 text-sky-900' : 'bg-orange-200 text-orange-900'}`}>
                                  {lane.station === 'poste-1' ? 'A' : 'B'}
                                </span>
                                <strong className="truncate">{c.name}</strong>
                              </div>
                              <div className="text-[10px] font-black text-amber-900 pl-4 break-all">
                                📍 Bac : <span className="bg-white px-1.5 py-0.5 rounded border border-amber-300 select-all">{c.location || 'Non assigné'}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {seedCandidates.length > 0 && (
                      <button
                        type="button"
                        onClick={handleSeedTable}
                        className="w-full py-2 px-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[11px] cursor-pointer shadow-sm"
                      >
                        📦 Amorcer le Relais (Sync Table + 6 Missions)
                      </button>
                    )}
                  </>
                ) : (
                  <div className="space-y-1.5">
                    <p className="text-[11px] text-emerald-700 font-bold">
                      Pièces sur la table (rattrapage Collecte auto au prochain duel) :
                    </p>
                    <div className="text-[11px] font-mono bg-emerald-50 border border-emerald-200 rounded-lg p-2 space-y-1.5 max-h-36 overflow-y-auto text-emerald-950">
                      {itemsOnTable.map((it) => {
                        const lane = detectItemShelfLane(it, localLocations);
                        return (
                          <div key={it.id} className="flex items-center justify-between gap-1.5">
                            <div className="min-w-0 flex-1">
                              <div className="truncate">
                                <span className={`inline-block px-1 rounded text-[9px] font-black mr-1 ${lane.station === 'poste-1' ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800'}`}>
                                  {lane.station === 'poste-1' ? 'A' : 'B'}
                                </span>
                                <strong>{it.onTableQty}×</strong> {it.name}
                              </div>
                              <div className="text-[10px] text-emerald-800/90 font-bold pl-4 break-all">
                                📍 Bac : <span className="bg-white/90 px-1.5 py-0.5 rounded border border-emerald-200 select-all">{it.location || 'Non assigné'}</span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                const updated = localInventory.map((row) =>
                                  row.id === it.id
                                    ? { ...row, quantity: row.quantity + 1, onTableQty: Math.max(0, (row.onTableQty || 0) - 1) }
                                    : row
                                );
                                setLocalInventory(updated);
                                onUpdateInventory(updated);
                                await moveStockLoop(it.id, 'in');
                                showToast({
                                  title: '↩️ Pièce remise en bac',
                                  message: `${it.name} → ${it.location}`,
                                  type: 'success'
                                });
                              }}
                              className="px-1.5 py-0.5 rounded bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-800 font-bold text-[10px] shrink-0 cursor-pointer"
                              title="Marquer comme remise manuellement dans son bac"
                            >
                              ↩️ Bac
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Carte 3 : Actions rapides Animateur */}
              <div className="bg-white/90 rounded-2xl p-3.5 border border-slate-200/80 space-y-2 text-slate-800">
                <div className="font-black text-[11px] uppercase font-mono text-emerald-800 flex items-center justify-between">
                  <span>3. Pilotage Rapide</span>
                  <span className={localConfig.strictScanOnly ? 'text-emerald-700' : 'text-slate-500'}>
                    {localConfig.strictScanOnly ? '🔒 Jour J' : '🔓 Test'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setIsSmartImportOpen(true)}
                  className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-blue-600 to-sky-500 hover:from-blue-500 hover:to-sky-400 text-white font-black text-[11px] cursor-pointer shadow-sm transition-all"
                >
                  📊 Modèle & Import Excel / CSV
                </button>

                <button
                  type="button"
                  onClick={handleGenerateAutoLoopMissions}
                  className="w-full py-2 px-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-black text-[11px] cursor-pointer shadow-sm"
                >
                  ⚡ Générer / Actualiser Boucle Auto
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const nextStrict = !localConfig.strictScanOnly;
                    const updated = { ...localConfig, strictScanOnly: nextStrict };
                    setLocalConfig(updated);
                    onUpdateAppConfig(updated);
                    showToast({
                      title: nextStrict ? '🔒 Mode Jour J ACTIVÉ' : '🔓 Mode Test / Virtuel ACTIVÉ',
                      message: nextStrict
                        ? 'Bouton « FLASHER » masqué partout — seuls les vrais scans Zebra/Caméra valident !'
                        : 'Bouton virtuel « FLASHER » réaffiché sur les postes et Zebra.',
                      type: nextStrict ? 'success' : 'info'
                    });
                  }}
                  className={`w-full py-2 px-3 rounded-xl font-bold text-[11px] cursor-pointer transition-all shadow-sm ${
                    localConfig.strictScanOnly
                      ? 'bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  }`}
                >
                  {localConfig.strictScanOnly
                    ? '🔓 Repasser en Mode Test (Afficher « FLASHER »)'
                    : '🔒 Activer Mode Jour J (Masquer « FLASHER »)'}
                </button>
              </div>
            </div>

            {/* Alertes détaillées s'il reste des incohérences + correction auto en 1 clic */}
            {allWarnings.length > 0 && (
              <div className="bg-white/90 rounded-2xl p-3 border border-amber-300 text-xs text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="font-black text-[11px] uppercase font-mono block mb-1">
                    ⚠️ {allWarnings.length} incohérence(s) détectée(s) :
                  </span>
                  <ul className="space-y-0.5 pl-5 list-disc text-[11px]">
                    {allWarnings.slice(0, 5).map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                    {allWarnings.length > 5 && (
                      <li className="font-bold">… et {allWarnings.length - 5} autre(s).</li>
                    )}
                  </ul>
                </div>
                {distractionWarnings.length > 0 && (
                  <button
                    type="button"
                    onClick={handleAutoFixDistractions}
                    className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[11px] shrink-0 cursor-pointer shadow-sm"
                  >
                    🔧 Aligner les {distractionWarnings.length} aléa(s) sur mon stock
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* MATCH & ZEBRA QR DISPATCHER */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-md space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600">
              <Swords className="w-5 h-5 text-blue-600" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900 flex items-center space-x-2">
                <span>RÉGIE MATCH : DÉPART DUEL & GÉNÉRATEUR QR CODES ZEBRA</span>
              </h3>
              <p className="text-xs text-slate-600">
                Saisissez les prénoms des joueurs, validez, et faites scanner les QR Codes générés par chaque terminal Zebra.
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2 shrink-0">
            <button
              onClick={() => window.open(`${baseUrl}/#tv`, '_blank')}
              className="px-4 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-blue-700 border border-blue-300 text-xs font-mono font-bold flex items-center space-x-1.5 transition-colors cursor-pointer shadow-sm"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Ouvrir Arène TV 55"</span>
            </button>
          </div>
        </div>

        {/* Duo Inputs Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Duo 1 (Poste 1 - Bleu) */}
          <div className="bg-sky-50/80 p-4 rounded-2xl border-2 border-sky-300 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black font-mono text-blue-900 uppercase flex items-center space-x-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-600 inline-block"></span>
                <span>Duo 1 • Poste 1 (Scannette A - Bleu)</span>
              </span>
              <span className="text-[10px] font-mono text-slate-600 font-bold">Étagère 1 / Quai A</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] uppercase font-mono text-slate-700 block mb-1 font-bold">Collaborateur GT :</label>
                <input
                  type="text"
                  value={duo1Cea}
                  onChange={(e) => setDuo1Cea(e.target.value)}
                  className="w-full bg-white border border-slate-300 focus:border-blue-600 px-3 py-2 rounded-xl text-xs text-slate-900 font-semibold shadow-sm focus:outline-none"
                  placeholder="Ex: Jeremy (GT)"
                />
              </div>
              <div>
                <label className="text-[10px] uppercase font-mono text-slate-700 block mb-1 font-bold">Invité :</label>
                <input
                  type="text"
                  value={duo1Client}
                  onChange={(e) => setDuo1Client(e.target.value)}
                  className="w-full bg-white border border-slate-300 focus:border-blue-600 px-3 py-2 rounded-xl text-xs text-blue-950 font-black shadow-sm focus:outline-none"
                  placeholder="Ex: Thomas"
                />
              </div>
            </div>
          </div>

          {/* Duo 2 (Poste 2 - Orange) */}
          <div className="bg-amber-50/80 p-4 rounded-2xl border-2 border-amber-300 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black font-mono text-amber-950 uppercase flex items-center space-x-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block"></span>
                <span>Duo 2 • Poste 2 (Scannette B - Orange)</span>
              </span>
              <span className="text-[10px] font-mono text-slate-600 font-bold">Étagère 2 / Quai B</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] uppercase font-mono text-slate-700 block mb-1 font-bold">Collaborateur GT :</label>
                <input
                  type="text"
                  value={duo2Cea}
                  onChange={(e) => setDuo2Cea(e.target.value)}
                  className="w-full bg-white border border-slate-300 focus:border-amber-600 px-3 py-2 rounded-xl text-xs text-slate-900 font-semibold shadow-sm focus:outline-none"
                  placeholder="Ex: Sarah (GT)"
                />
              </div>
              <div>
                <label className="text-[10px] uppercase font-mono text-slate-700 block mb-1 font-bold">Invité :</label>
                <input
                  type="text"
                  value={duo2Client}
                  onChange={(e) => setDuo2Client(e.target.value)}
                  className="w-full bg-white border border-slate-300 focus:border-amber-600 px-3 py-2 rounded-xl text-xs text-amber-950 font-black shadow-sm focus:outline-none"
                  placeholder="Ex: Alexandre"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Action Buttons: Direct Live Launch + Standby + QR toggle */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={handleLaunchMatch}
            className="flex-1 py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-500 hover:from-emerald-500 hover:to-teal-500 text-white font-black text-sm flex items-center justify-center space-x-2 shadow-lg shadow-emerald-600/20 transition-transform active:scale-[0.99] cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>🚀 LANCER LE DUEL EN DIRECT SUR LES 2 ZEBRAS (0 COLLISION)</span>
          </button>

          <button
            type="button"
            onClick={handleSetZebrasStandby}
            className="px-4 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors shrink-0"
            title="Remet les 2 Zebras sur l'écran d'attente entre deux duos"
          >
            <span>📡 Veille Zebras</span>
          </button>

          <button
            type="button"
            onClick={() => setShowMatchQRs((prev) => !prev)}
            className="px-4 py-3 rounded-2xl bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors shrink-0"
            title="Afficher les QR Codes pour la première connexion des Zebras"
          >
            <span>📱 {showMatchQRs ? 'Masquer QR' : 'QR Codes'}</span>
          </button>
        </div>

        {/* Generated QR Codes Display */}
        {showMatchQRs && (
          <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3 animate-fadeIn">
            <div className="text-center">
              <span className="text-xs font-mono font-bold text-emerald-700 uppercase tracking-wider block">
                ✓ ACCÈS ZEBRA ACTIVÉS • FAITES SCANNER CHAQUE TERMINAL :
              </span>
              <p className="text-[11px] text-slate-600">
                Ces QR Codes ouvrent directement l'écran de jeu pur (sans barre d'outils ni paramètres) avec les missions assignées.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg mx-auto">
              {/* QR Duo 1 */}
              <div className="bg-white p-4 rounded-2xl border-2 border-sky-400 shadow-md flex flex-col items-center text-center space-y-2">
                <span className="text-xs font-black font-mono text-blue-900 uppercase">
                  📱 ZEBRA 1 (BLEU)
                </span>
                <span className="text-[11px] font-bold text-slate-900">
                  Duo {duo1Client}
                </span>
                <div className="bg-white p-2.5 rounded-2xl border border-slate-200 shadow-sm">
                  <img
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${encodeURIComponent(`${baseUrl}/#play?station=poste-1&seed=${matchSeed}`)}`}
                    alt="QR Zebra 1"
                    className="w-32 h-32"
                  />
                </div>
                <span className="text-[9px] text-slate-500 font-mono font-bold">
                  Mission : Étagère 1 • Quai A
                </span>
              </div>

              {/* QR Duo 2 */}
              <div className="bg-white p-4 rounded-2xl border-2 border-amber-400 shadow-md flex flex-col items-center text-center space-y-2">
                <span className="text-xs font-black font-mono text-amber-900 uppercase">
                  📱 ZEBRA 2 (ORANGE)
                </span>
                <span className="text-[11px] font-bold text-slate-900">
                  Duo {duo2Client}
                </span>
                <div className="bg-white p-2.5 rounded-2xl border border-slate-200 shadow-sm">
                  <img
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${encodeURIComponent(`${baseUrl}/#play?station=poste-2&seed=${matchSeed}`)}`}
                    alt="QR Zebra 2"
                    className="w-32 h-32"
                  />
                </div>
                <span className="text-[9px] text-slate-500 font-mono font-bold">
                  Mission : Étagère 2 • Quai B
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Navigation Tabs (Fully Responsive) */}
      <div className="flex space-x-1.5 bg-slate-200/80 p-1.5 rounded-2xl border border-slate-300 shadow-inner overflow-x-auto scrollbar-none shrink-0">
        <button
          onClick={() => setActiveTab('branding')}
          className={`flex items-center space-x-1.5 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
            activeTab === 'branding' ? 'bg-white text-[#0c1e3a] font-black shadow-sm' : 'text-slate-700 hover:text-slate-950 hover:bg-white/60'
          }`}
        >
          <Globe className="w-3.5 h-3.5" />
          <span>1. Événement & Titres</span>
        </button>

        <button
          onClick={() => setActiveTab('missions')}
          className={`flex items-center space-x-1.5 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
            activeTab === 'missions' ? 'bg-white text-[#0c1e3a] font-black shadow-sm' : 'text-slate-700 hover:text-slate-950 hover:bg-white/60'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>2. Missions ({localMissions.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('inventory')}
          className={`flex items-center space-x-1.5 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
            activeTab === 'inventory' ? 'bg-white text-[#0c1e3a] font-black shadow-sm' : 'text-slate-700 hover:text-slate-950 hover:bg-white/60'
          }`}
        >
          <Boxes className="w-3.5 h-3.5" />
          <span>3. Articles & Stocks ({localInventory.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('locations')}
          className={`flex items-center space-x-1.5 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
            activeTab === 'locations' ? 'bg-white text-[#0c1e3a] font-black shadow-sm' : 'text-slate-700 hover:text-slate-950 hover:bg-white/60'
          }`}
        >
          <MapPin className="w-3.5 h-3.5 text-amber-500" />
          <span>4. Emplacements & Entrepôt ({localLocations.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('stations')}
          className={`flex items-center space-x-1.5 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
            activeTab === 'stations' ? 'bg-white text-[#0c1e3a] font-black shadow-sm' : 'text-slate-700 hover:text-slate-950 hover:bg-white/60'
          }`}
        >
          <Monitor className="w-3.5 h-3.5" />
          <span>5. Postes & Scannettes ({localConfig.availableStations?.length || 0})</span>
        </button>

        <button
          onClick={() => setActiveTab('rules')}
          className={`flex items-center space-x-1.5 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
            activeTab === 'rules' ? 'bg-white text-[#0c1e3a] font-black shadow-sm' : 'text-slate-700 hover:text-slate-950 hover:bg-white/60'
          }`}
        >
          <Award className="w-3.5 h-3.5" />
          <span>6. Règles & Diplômes</span>
        </button>

        <button
          onClick={() => setActiveTab('hazards')}
          className={`flex items-center space-x-1.5 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
            activeTab === 'hazards' ? 'bg-amber-400 text-amber-950 font-black shadow-sm' : 'text-amber-800 hover:text-amber-950 hover:bg-white/60'
          }`}
        >
          <Zap className="w-3.5 h-3.5" />
          <span>7. Aléas & Distractions ({distractions.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('database')}
          className={`flex items-center space-x-1.5 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
            activeTab === 'database' ? 'bg-rose-600 text-white font-black shadow-sm' : 'text-rose-700 hover:text-rose-950 hover:bg-white/60'
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>8. Données & Sauvegardes</span>
        </button>
      </div>

      {/* TAB 1: BRANDING & TITLES */}
      {activeTab === 'branding' && (
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-5 text-slate-900">
          <div className="border-b border-slate-200 pb-3">
            <h3 className="text-sm font-bold font-mono text-slate-800 uppercase">
              Identité Visuelle & Textes de l'Événement :
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">Personnalisez le titre, les badges et l'URL de votre événement GT Logistics.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="text-xs font-bold text-slate-700 uppercase font-mono block mb-1.5">Titre de l'Événement (Haut Gauche) :</label>
              <input
                type="text"
                value={localConfig.eventTitle}
                onChange={(e) => setLocalConfig({ ...localConfig, eventTitle: e.target.value })}
                placeholder="Ex: CEA GRENOBLE"
                className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-100 px-3.5 py-2.5 rounded-xl text-sm text-slate-900 font-bold transition-all shadow-sm focus:outline-none"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 uppercase font-mono block mb-1.5">Badge Thématique (Pastille Dorée) :</label>
              <input
                type="text"
                value={localConfig.badgeLabel}
                onChange={(e) => setLocalConfig({ ...localConfig, badgeLabel: e.target.value })}
                placeholder="Ex: ÉDITION 25 ANS"
                className="w-full bg-amber-50/50 border border-amber-300 focus:bg-white focus:border-amber-600 focus:ring-2 focus:ring-amber-100 px-3.5 py-2.5 rounded-xl text-sm text-amber-950 font-black transition-all shadow-sm focus:outline-none"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 uppercase font-mono block mb-1.5">Sous-titre / Thème de l'Animation :</label>
              <input
                type="text"
                value={localConfig.eventSubtitle}
                onChange={(e) => setLocalConfig({ ...localConfig, eventSubtitle: e.target.value })}
                placeholder="Ex: WMS Industrial Terminal • Shift Challenge"
                className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-100 px-3.5 py-2.5 rounded-xl text-sm text-slate-900 font-mono transition-all shadow-sm focus:outline-none"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 uppercase font-mono block mb-1.5">URL Publique de l'Application (pour le QR Code TV) :</label>
              <input
                type="text"
                value={localConfig.publicUrl || 'https://jeux-scan-25-ans-logistics.vercel.app'}
                onChange={(e) => setLocalConfig({ ...localConfig, publicUrl: e.target.value })}
                placeholder="https://..."
                className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-100 px-3.5 py-2.5 rounded-xl text-sm text-blue-700 font-mono font-bold transition-all shadow-sm focus:outline-none"
              />
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: MISSIONS BUILDER (THE CORE SCENARIO BUILDER) */}
      {activeTab === 'missions' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-slate-900">
          {/* Mission List Sidebar */}
          <div className="bg-white rounded-3xl p-4 border border-slate-200 shadow-sm space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200">
              <span className="text-xs font-bold font-mono text-slate-700 uppercase">Missions ({localMissions.length})</span>
              <button
                onClick={handleAddMission}
                className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center space-x-1 shadow-sm transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Créer</span>
              </button>
            </div>

            {localMissions.length === 0 ? (
              <div className="text-center py-8 text-xs text-slate-500 space-y-3">
                <p>Aucune mission configurée.</p>
                <div className="flex flex-col gap-2">
                  <button
                    onClick={handleAddMission}
                    className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold cursor-pointer"
                  >
                    + Créer une Mission
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
                {localMissions.map((m, idx) => (
                  <div
                    key={m.id || idx}
                    onClick={() => setSelectedMissionIndex(idx)}
                    className={`p-3 rounded-2xl cursor-pointer border transition-all text-left ${
                      selectedMissionIndex === idx
                        ? 'bg-blue-50 border-2 border-blue-500 text-blue-950 font-bold shadow-sm'
                        : 'bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-white border border-slate-300 text-slate-700 font-bold">
                        {m.code || `M-${idx + 1}`}
                      </span>
                      <span className="text-[10px] text-emerald-700 font-mono font-black">
                        +{m.basePoints} pts
                      </span>
                    </div>
                    <h4 className="text-xs font-bold line-clamp-1">{m.title}</h4>
                    <span className="text-[10px] text-slate-500 font-mono block">
                      {m.steps.length} étape(s) • {m.timeLimitSeconds}s
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Quick Actions */}
            <div className="pt-2 border-t border-slate-200 flex flex-col gap-2">
              <button
                onClick={handleGenerateAutoLoopMissions}
                className="w-full py-2 px-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 text-[11px] font-black shadow-sm cursor-pointer transition-all"
                title="Génère automatiquement des missions Livraison (-1 bac/+1 table) et Collecte (+1 bac/-1 table) depuis vos vrais bacs Supabase"
              >
                ⚡ Auto-Boucle (Livraison + Collecte)
              </button>
              <div className="flex gap-2">
                <button
                  onClick={handleAddMission}
                  className="flex-1 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold border border-blue-200 cursor-pointer transition-colors"
                >
                  + Nouvelle Mission
                </button>
                <button
                  onClick={handleClearAllMissions}
                  className="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] cursor-pointer transition-colors"
                  title="Tout vider"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Mission Details & Step Sequence Editor */}
          {localMissions[selectedMissionIndex] ? (
            <div className="md:col-span-2 bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center space-x-2">
                    <span>Mission #{selectedMissionIndex + 1} :</span>
                    <span className="text-blue-700 font-black">{localMissions[selectedMissionIndex].title}</span>
                  </h3>
                  <span className="text-[11px] font-mono text-slate-500 font-bold">
                    ID : {localMissions[selectedMissionIndex].id} • {localMissions[selectedMissionIndex].steps.length} étape(s)
                  </span>
                </div>

                <div className="flex items-center space-x-2">
                  <button
                    onClick={handleSaveMissions}
                    className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black flex items-center space-x-1.5 shadow-md shadow-emerald-600/20 cursor-pointer transition-all hover:scale-105 active:scale-95"
                    title="Enregistrer toutes les modifications de missions dans le Cloud"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Sauvegarder</span>
                  </button>
                  <button
                    onClick={() => handleDuplicateMission(selectedMissionIndex)}
                    className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs flex items-center space-x-1 cursor-pointer border border-slate-300"
                    title="Dupliquer cette mission"
                  >
                    <Copy className="w-3.5 h-3.5 text-blue-600" />
                    <span className="hidden sm:inline font-bold">Dupliquer</span>
                  </button>
                  <button
                    onClick={() => {
                      setConfirmConfig({
                        isOpen: true,
                        title: 'Supprimer cette mission ?',
                        message: `Voulez-vous supprimer définitivement la mission "${localMissions[selectedMissionIndex]?.title || 'en cours'}" ?`,
                        confirmLabel: 'Supprimer',
                        variant: 'danger',
                        action: () => {
                          isLocalEditingMissionsRef.current = true;
                          const updated = localMissions.filter((_, i) => i !== selectedMissionIndex);
                          setLocalMissions(updated);
                          setSelectedMissionIndex(Math.max(0, selectedMissionIndex - 1));
                          showToast({
                            title: 'Mission Supprimée',
                            message: 'La mission a été retirée',
                            type: 'info'
                          });
                        }
                      });
                    }}
                    className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-300 text-rose-700 text-xs flex items-center space-x-1 cursor-pointer"
                    title="Supprimer cette mission"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* General Mission Info */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-700 block mb-1 font-bold">Titre de la Mission :</label>
                  <input
                    type="text"
                    value={localMissions[selectedMissionIndex].title}
                    onChange={(e) => updateMissionField('title', e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-100 px-3 py-2 rounded-xl text-xs text-slate-900 font-bold focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs text-slate-700 block mb-1 font-bold">Code Référence :</label>
                  <input
                    type="text"
                    value={localMissions[selectedMissionIndex].code}
                    onChange={(e) => updateMissionField('code', e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-100 px-3 py-2 rounded-xl text-xs text-slate-900 font-mono font-bold focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs text-slate-700 block mb-1 font-bold">Client / Destinataire :</label>
                  <input
                    type="text"
                    value={localMissions[selectedMissionIndex].client}
                    onChange={(e) => updateMissionField('client', e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-100 px-3 py-2 rounded-xl text-xs text-slate-900 font-semibold focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <div className="flex-1 min-w-[140px]">
                    <label className="text-xs text-slate-700 block mb-1 font-bold">Couloir / Étagère :</label>
                    <select
                      value={localMissions[selectedMissionIndex].assignedStation || 'any'}
                      onChange={(e) => updateMissionField('assignedStation', e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-3 py-2 rounded-xl text-xs text-slate-900 font-bold focus:outline-none"
                    >
                      <option value="poste-1">🔵 Poste 1 • Étagère A</option>
                      <option value="poste-2">🟠 Poste 2 • Étagère B</option>
                      <option value="any">⚪ Libre (Tous les postes)</option>
                    </select>
                  </div>
                  <div className="flex-1 min-w-[160px]">
                    <label className="text-xs text-slate-700 block mb-1 font-bold">Sens de Stock (Boucle Auto) :</label>
                    <select
                      value={localMissions[selectedMissionIndex].stockDirection || 'out'}
                      onChange={(e) => updateMissionField('stockDirection', e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-3 py-2 rounded-xl text-xs text-slate-900 font-bold focus:outline-none"
                    >
                      <option value="out">📤 Livraison (Bac -1 → Table +1)</option>
                      <option value="in">📥 Collecte (Table -1 → Bac +1)</option>
                      <option value="none">🔄 Manutention (Stock neutre 0)</option>
                    </select>
                  </div>
                  <div className="flex-1">
                    <label className="text-xs text-slate-700 block mb-1 font-bold">Priorité :</label>
                    <select
                      value={localMissions[selectedMissionIndex].priority}
                      onChange={(e) => updateMissionField('priority', e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-3 py-2 rounded-xl text-xs text-slate-900 font-semibold focus:outline-none"
                    >
                      <option value="STANDARD">STANDARD</option>
                      <option value="URGENCE CRITIQUE">URGENCE CRITIQUE</option>
                      <option value="EXPÉDITION INTERNATIONALE">EXPÉDITION INTERNATIONALE</option>
                    </select>
                  </div>
                  <div className="w-24">
                    <label className="text-xs text-slate-700 block mb-1 font-bold">Points :</label>
                    <input
                      type="number"
                      value={localMissions[selectedMissionIndex].basePoints}
                      onChange={(e) => updateMissionField('basePoints', parseInt(e.target.value) || 0)}
                      className="w-full bg-slate-50 border border-slate-300 px-2 py-2 rounded-xl text-xs text-emerald-700 font-mono font-black focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="w-24">
                    <label className="text-xs text-slate-700 block mb-1 font-bold">Temps (s) :</label>
                    <input
                      type="number"
                      value={localMissions[selectedMissionIndex].timeLimitSeconds}
                      onChange={(e) => updateMissionField('timeLimitSeconds', parseInt(e.target.value) || 0)}
                      className="w-full bg-slate-50 border border-slate-300 px-2 py-2 rounded-xl text-xs text-amber-800 font-mono font-black focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div className="md:col-span-2">
                  <label className="text-xs text-slate-700 block mb-1 font-bold">Description du scénario :</label>
                  <textarea
                    rows={2}
                    value={localMissions[selectedMissionIndex].description}
                    onChange={(e) => updateMissionField('description', e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-3 py-1.5 rounded-xl text-xs text-slate-800 font-medium focus:outline-none"
                  />
                </div>
              </div>

              {/* Steps Sequence List */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold font-mono text-slate-800 uppercase flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-blue-600" />
                      <span>Étapes de Scan ({localMissions[selectedMissionIndex].steps.length})</span>
                    </h4>
                    <span className="text-[11px] text-slate-500 font-medium">
                      Les codes-barres doivent être scannés dans cet ordre par les scannettes Zebra.
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const firstLoc = localLocations[0];
                        handleAddStep(selectedMissionIndex);
                        if (firstLoc) {
                          setTimeout(() => {
                            const newSteps = localMissions[selectedMissionIndex]?.steps || [];
                            handleSelectStepPreset(selectedMissionIndex, newSteps.length, firstLoc.barcode);
                          }, 50);
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-blue-700 text-xs font-bold flex items-center space-x-1 cursor-pointer border border-slate-300 transition-colors"
                      title="Ajouter une étape ciblant un emplacement d'entrepôt"
                    >
                      <MapPin className="w-3.5 h-3.5 text-blue-600" />
                      <span>+ Emplacement</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const firstArt = localInventory[0];
                        if (firstArt) {
                          handleAddStep(selectedMissionIndex, firstArt);
                        } else {
                          handleAddStep(selectedMissionIndex);
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-amber-800 text-xs font-bold flex items-center space-x-1 cursor-pointer border border-slate-300 transition-colors"
                      title="Ajouter une étape ciblant un article du stock ERP"
                    >
                      <Boxes className="w-3.5 h-3.5 text-amber-600" />
                      <span>+ Article</span>
                    </button>

                    <button
                      onClick={() => handleAddStep(selectedMissionIndex)}
                      className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center space-x-1 cursor-pointer shadow-sm transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Ajouter une Étape</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  {localMissions[selectedMissionIndex].steps.map((step, sIdx) => (
                    <div key={step.id || sIdx} className="bg-slate-50 p-4 rounded-2xl border border-slate-200 hover:border-blue-300 transition-all space-y-3 shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                        <div className="flex items-center space-x-2">
                          <span className="w-6 h-6 rounded-lg bg-blue-100 text-blue-800 font-bold text-xs flex items-center justify-center font-mono border border-blue-300">
                            {sIdx + 1}
                          </span>
                          <span className="text-xs font-black text-slate-900">Étape #{sIdx + 1}</span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-white border border-slate-300 text-slate-700 font-bold">
                            {step.barcodeType === 'location' ? '📍 Emplacement' : step.barcodeType === 'dock' ? '⚓ Quai' : '📦 Article'}
                          </span>
                        </div>

                        {/* Quick Article / Location Auto-Filler */}
                        <div className="flex items-center gap-1.5">
                          <select
                            value={step.expectedBarcode}
                            onChange={(e) => handleSelectStepPreset(selectedMissionIndex, sIdx, e.target.value)}
                            className="bg-white border border-slate-300 text-[11px] text-blue-800 font-mono px-2 py-1 rounded-lg focus:outline-none cursor-pointer max-w-[220px] truncate shadow-sm font-bold"
                          >
                            <option value="">⚡ Remplir depuis Stock / Emplacements...</option>
                            <optgroup label="📍 Emplacements de l'Entrepôt">
                              {localLocations.map(l => (
                                <option key={l.barcode} value={l.barcode}>📍 {l.label} ({l.barcode})</option>
                              ))}
                            </optgroup>
                            <optgroup label="📦 Articles du Stock ERP">
                              {localInventory.map(item => (
                                <option key={item.id || item.sku} value={item.sku}>📦 {item.name} ({item.sku})</option>
                              ))}
                            </optgroup>
                          </select>

                          {/* Step Actions: Duplicate, Move Up, Move Down, Delete */}
                          <button
                            onClick={() => handleDuplicateStep(selectedMissionIndex, sIdx)}
                            className="p-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 hover:text-blue-700 shadow-sm cursor-pointer"
                            title="Dupliquer cette étape"
                          >
                            <Copy className="w-3.5 h-3.5 text-blue-600" />
                          </button>
                          <button
                            onClick={() => handleMoveStep(selectedMissionIndex, sIdx, 'up')}
                            disabled={sIdx === 0}
                            className="p-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 hover:text-slate-900 disabled:opacity-30 shadow-sm cursor-pointer"
                            title="Monter"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleMoveStep(selectedMissionIndex, sIdx, 'down')}
                            disabled={sIdx === localMissions[selectedMissionIndex].steps.length - 1}
                            className="p-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 hover:text-slate-900 disabled:opacity-30 shadow-sm cursor-pointer"
                            title="Descendre"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleRemoveStep(selectedMissionIndex, sIdx)}
                            className="p-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 shadow-sm cursor-pointer"
                            title="Supprimer cette étape"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
                        <div className="md:col-span-3">
                          <label className="text-[10px] text-slate-700 block font-bold">Consigne / Instruction affichée au joueur :</label>
                          <input
                            type="text"
                            value={step.instruction}
                            onChange={(e) => updateStepField(sIdx, 'instruction', e.target.value)}
                            className="w-full bg-white border border-slate-300 focus:border-blue-600 px-3 py-2 rounded-xl text-xs text-slate-900 font-semibold focus:outline-none"
                          />
                        </div>

                        <div>
                          <label className="text-[10px] text-amber-800 font-bold block">Quantité requise :</label>
                          <input
                            type="number"
                            min="1"
                            max="99"
                            value={step.quantity || 1}
                            onChange={(e) => {
                              const qty = Math.max(1, parseInt(e.target.value) || 1);
                              updateStepField(sIdx, 'quantity', qty);
                              if (step.barcodeType === 'article') {
                                const name = step.targetLabel || step.expectedBarcode;
                                updateStepField(sIdx, 'instruction', `Prélevez et scannez ${qty > 1 ? `les ${qty} ` : ''}${name} (${step.expectedBarcode}).`);
                                updateStepField(sIdx, 'hint', qty > 1 ? `Scannez chaque pièce prélevée (${qty} pcs attendues).` : `Scannez le code-barres ${step.expectedBarcode}.`);
                              }
                            }}
                            className="w-full bg-white border border-slate-300 focus:border-amber-600 px-3 py-2 rounded-xl text-xs text-amber-950 font-mono font-black focus:outline-none"
                          />
                        </div>

                        {/* Sélecteur de Code-Barres Attendu (Liste Déroulante avec Option Saisie Libre) */}
                        <div className="md:col-span-2">
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[10px] text-amber-900 font-bold flex items-center gap-1.5">
                              <span>Code-Barres Attendu :</span>
                            </label>
                            <button
                              type="button"
                              onClick={() => setManualBarcodeSteps(prev => ({ ...prev, [sIdx]: !prev[sIdx] }))}
                              className="text-[9px] text-blue-700 hover:text-blue-900 hover:underline flex items-center gap-1 cursor-pointer font-sans font-bold"
                            >
                              {manualBarcodeSteps[sIdx] ? '📋 Choisir dans la liste déroulante' : '✏️ Taper manuellement'}
                            </button>
                          </div>

                          {!manualBarcodeSteps[sIdx] ? (
                            <select
                              value={step.expectedBarcode}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === '__custom__') {
                                  setManualBarcodeSteps(prev => ({ ...prev, [sIdx]: true }));
                                } else {
                                  handleSelectStepPreset(selectedMissionIndex, sIdx, val);
                                }
                              }}
                              className="w-full bg-white border-2 border-amber-400 focus:border-amber-600 px-3 py-2 rounded-xl text-xs text-amber-950 font-mono font-black focus:outline-none transition-all cursor-pointer shadow-sm"
                            >
                              <option value="">-- Sélectionnez l'emplacement ou l'article à scanner --</option>
                              <optgroup label="📍 Emplacements & Casiers de l'Entrepôt">
                                {localLocations.map((l) => (
                                  <option key={l.barcode} value={l.barcode}>
                                    📍 {l.barcode} — {l.label}
                                  </option>
                                ))}
                              </optgroup>
                              <optgroup label="📦 Articles & Pièces du Stock ERP">
                                {localInventory.map((item) => (
                                  <option key={item.id || item.sku} value={item.sku}>
                                    📦 {item.sku} — {item.name} ({item.quantity} {item.unit || 'pcs'} en stock)
                                  </option>
                                ))}
                              </optgroup>
                              {step.expectedBarcode &&
                               !localLocations.some(l => l.barcode === step.expectedBarcode) &&
                               !localInventory.some(i => i.sku === step.expectedBarcode) && (
                                <optgroup label="🏷️ Code actuel (hors catalogue)">
                                  <option value={step.expectedBarcode}>⚠️ {step.expectedBarcode} (Personnalisé)</option>
                                </optgroup>
                              )}
                              <option value="__custom__">✏️ + Saisie manuelle d'un autre code...</option>
                            </select>
                          ) : (
                            <div className="flex gap-2">
                              <input
                                type="text"
                                list={`step-datalist-${sIdx}`}
                                value={step.expectedBarcode}
                                onChange={(e) => updateStepField(sIdx, 'expectedBarcode', e.target.value.trim().toUpperCase())}
                                placeholder="Tapez le code (ex: LOC-B01-T03 ou REF...)"
                                className="flex-1 bg-white border-2 border-amber-400 focus:border-amber-600 px-3 py-2 rounded-xl text-xs text-amber-950 font-mono font-black focus:outline-none shadow-sm"
                                autoFocus
                              />
                              <datalist id={`step-datalist-${sIdx}`}>
                                {localLocations.map(l => <option key={l.barcode} value={l.barcode}>{l.label}</option>)}
                                {localInventory.map(i => <option key={i.id || i.sku} value={i.sku}>{i.name}</option>)}
                              </datalist>
                            </div>
                          )}
                        </div>

                        <div>
                          <label className="text-[10px] text-slate-700 block font-bold">Désignation Cible :</label>
                          <input
                            type="text"
                            value={step.targetLabel}
                            onChange={(e) => updateStepField(sIdx, 'targetLabel', e.target.value)}
                            className="w-full bg-white border border-slate-300 focus:border-blue-600 px-3 py-2 rounded-xl text-xs text-slate-900 font-semibold focus:outline-none"
                          />
                        </div>

                        <div>
                          <label className="text-[10px] text-slate-700 block font-bold">Type d'Élément :</label>
                          <select
                            value={step.barcodeType}
                            onChange={(e) => updateStepField(sIdx, 'barcodeType', e.target.value)}
                            className="w-full bg-white border border-slate-300 focus:border-blue-600 px-2 py-2 rounded-xl text-xs text-slate-900 font-semibold focus:outline-none"
                          >
                            <option value="article">📦 Article / Pièce</option>
                            <option value="location">📍 Emplacement / Casier</option>
                            <option value="package">📫 Colis / Carton</option>
                            <option value="seal">🔒 Scellé de Sécurité</option>
                            <option value="dock">⚓ Quai d'Expédition</option>
                          </select>
                        </div>

                        <div>
                          <label className="text-[10px] text-slate-700 block font-bold">Astuce / Conseil :</label>
                          <input
                            type="text"
                            value={step.hint}
                            onChange={(e) => updateStepField(sIdx, 'hint', e.target.value)}
                            className="w-full bg-white border border-slate-300 focus:border-blue-600 px-3 py-2 rounded-xl text-xs text-slate-700 font-medium focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="md:col-span-2 bg-white rounded-3xl p-8 border border-slate-200 text-center text-slate-500 shadow-sm font-medium">
              Sélectionnez ou créez une mission pour commencer à l'éditer.
            </div>
          )}
        </div>
      )}

      {/* TAB 3: INVENTORY BUILDER (ERP ITEMS & STOCK) */}
      {activeTab === 'inventory' && (
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div>
              <h3 className="text-base font-black font-mono text-slate-900 uppercase tracking-wide">
                Catalogue Matériel & Stocks ERP ({localInventory.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Définissez les pièces, cartons et emplacements physiques. La planche d'impression s'adaptera automatiquement.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleSaveInventory}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-black flex items-center space-x-1.5 shadow-md shadow-emerald-600/20 cursor-pointer transition-all"
              >
                <Save className="w-4 h-4" />
                <span>Enregistrer le Stock</span>
              </button>
              <button
                onClick={handleClearAllInventory}
                className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs transition-colors cursor-pointer"
                title="Vider le stock"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  const newItem: InventoryItem = {
                    id: `item-${Date.now()}`,
                    sku: `REF${Date.now().toString().slice(-12)}`,
                    lrCode: 'REF_NEW',
                    crLabel: 'NOUVEL ARTICLE INDUSTRIEL',
                    name: 'NOUVEL ARTICLE INDUSTRIEL',
                    category: 'Consommables',
                    location: localLocations[0]?.barcode || '',
                    quantity: 10,
                    nominalQuantity: 10,
                    unit: 'pcs',
                    critical: false,
                    batch: 'LOT-2026',
                    description: 'Pièce industrielle de stock...',
                    gestionnaire: 'GT Logistics',
                    machinePdt: 'Poste 1',
                    refEquipementier: 'OEM-REF-01'
                  };
                  setLocalInventory([...localInventory, newItem]);
                }}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center space-x-1.5 shadow-md shadow-blue-600/20 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Ajouter un Article</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full text-left text-xs text-slate-800">
              <thead className="bg-slate-100 text-slate-700 font-mono font-bold uppercase text-[11px] border-b border-slate-200">
                <tr>
                  <th className="p-3">Réf</th>
                  <th className="p-3">Code SKU (Code-Barres)</th>
                  <th className="p-3">Désignation</th>
                  <th className="p-3">Qté en stock</th>
                  <th className="p-3">Emplacement</th>
                  <th className="p-3">Gestionnaire</th>
                  <th className="p-3">Machine PDT</th>
                  <th className="p-3">Réf Équipementier</th>
                  <th className="p-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-sans bg-white">
                {localInventory.map((item, idx) => (
                  <tr key={item.id || idx} className="hover:bg-slate-50/80 transition-colors">
                    {/* 1. Réf */}
                    <td className="p-2.5">
                      <input
                        type="text"
                        value={item.lrCode || ''}
                        placeholder="Réf"
                        onChange={(e) => {
                          const val = e.target.value;
                          setLocalInventory(prev => prev.map((it, i) => i === idx ? { ...it, lrCode: val } : it));
                        }}
                        className="bg-slate-50 border border-slate-300 focus:bg-white focus:border-amber-500 px-2.5 py-1.5 rounded-lg text-amber-700 font-mono font-bold w-28 text-xs focus:outline-none"
                      />
                    </td>

                    {/* 2. Code SKU (Code-Barres) */}
                    <td className="p-2.5">
                      <input
                        type="text"
                        value={item.sku}
                        placeholder="REF191000..."
                        onChange={(e) => {
                          const val = e.target.value;
                          setLocalInventory(prev => prev.map((it, i) => i === idx ? { ...it, sku: val } : it));
                        }}
                        className="bg-slate-50 border border-slate-300 focus:bg-white focus:border-sky-600 px-2.5 py-1.5 rounded-lg text-sky-700 font-mono font-bold w-36 text-xs focus:outline-none"
                      />
                    </td>

                    {/* 3. Désignation */}
                    <td className="p-2.5">
                      <input
                        type="text"
                        value={item.name}
                        onChange={(e) => {
                          const val = e.target.value;
                          setLocalInventory(prev => prev.map((it, i) => i === idx ? { ...it, name: val, crLabel: val.toUpperCase() } : it));
                        }}
                        className="bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-2.5 py-1.5 rounded-lg text-slate-900 font-semibold w-full min-w-[200px] text-xs focus:outline-none"
                      />
                    </td>

                    {/* 4. Qté en stock */}
                    <td className="p-2.5 whitespace-nowrap">
                      <div className="flex items-center space-x-1.5">
                        <input
                          type="number"
                          value={item.quantity}
                          onChange={(e) => {
                            const val = parseInt(e.target.value) || 0;
                            setLocalInventory(prev => prev.map((it, i) => i === idx ? { ...it, quantity: val } : it));
                          }}
                          className="bg-slate-50 border border-slate-300 focus:bg-white focus:border-emerald-600 px-2 py-1.5 rounded-lg text-emerald-700 font-mono font-bold w-16 text-xs text-center focus:outline-none"
                        />
                        <input
                          type="text"
                          value={item.unit}
                          onChange={(e) => {
                            const val = e.target.value;
                            setLocalInventory(prev => prev.map((it, i) => i === idx ? { ...it, unit: val } : it));
                          }}
                          className="bg-slate-50 border border-slate-300 focus:bg-white px-1.5 py-1.5 rounded-lg text-slate-600 font-mono w-14 text-center text-xs focus:outline-none"
                        />
                      </div>
                    </td>

                    {/* 5. Emplacement */}
                    <td className="p-2.5">
                      <input
                        type="text"
                        value={item.location}
                        placeholder="ZONE_... ou LOC-..."
                        onChange={(e) => {
                          const val = e.target.value;
                          setLocalInventory(prev => prev.map((it, i) => i === idx ? { ...it, location: val } : it));
                        }}
                        className="bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-2.5 py-1.5 rounded-lg text-blue-800 font-mono font-semibold w-36 text-xs focus:outline-none"
                      />
                    </td>

                    {/* 6. Gestionnaire */}
                    <td className="p-2.5">
                      <input
                        type="text"
                        value={item.gestionnaire || ''}
                        placeholder="GT Logistics"
                        onChange={(e) => {
                          const updated = [...localInventory];
                          updated[idx].gestionnaire = e.target.value;
                          setLocalInventory(updated);
                        }}
                        className="bg-slate-50 border border-slate-300 focus:bg-white px-2.5 py-1.5 rounded-lg text-slate-800 text-xs w-28 focus:outline-none"
                      />
                    </td>

                    {/* 7. Machine PDT */}
                    <td className="p-2.5">
                      <input
                        type="text"
                        value={item.machinePdt || ''}
                        placeholder="Poste / Machine"
                        onChange={(e) => {
                          const updated = [...localInventory];
                          updated[idx].machinePdt = e.target.value;
                          setLocalInventory(updated);
                        }}
                        className="bg-slate-50 border border-slate-300 focus:bg-white px-2.5 py-1.5 rounded-lg text-slate-800 font-mono text-xs w-32 focus:outline-none"
                      />
                    </td>

                    {/* 8. Réf Équipementier */}
                    <td className="p-2.5">
                      <input
                        type="text"
                        value={item.refEquipementier || ''}
                        placeholder="Réf Fournisseur"
                        onChange={(e) => {
                          const updated = [...localInventory];
                          updated[idx].refEquipementier = e.target.value;
                          setLocalInventory(updated);
                        }}
                        className="bg-slate-50 border border-slate-300 focus:bg-white px-2.5 py-1.5 rounded-lg text-slate-600 font-mono text-xs w-32 focus:outline-none"
                      />
                    </td>

                    {/* 9. Actions */}
                    <td className="p-2.5 text-center">
                      <button
                        onClick={() => {
                          const updated = localInventory.filter((_, i) => i !== idx);
                          setLocalInventory(updated);
                        }}
                        className="text-rose-600 hover:text-rose-800 p-1.5 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                        title="Supprimer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Bottom Action Bar for Stock Save */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
            <span className="text-xs text-slate-600 font-mono">
              Total : <strong className="text-slate-900 font-bold">{localInventory.length}</strong> articles enregistrés dans le catalogue
            </span>
            <button
              onClick={handleSaveInventory}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-black flex items-center space-x-2 shadow-md shadow-emerald-600/20 cursor-pointer transition-all"
            >
              <Save className="w-4 h-4" />
              <span>Enregistrer & Synchroniser le Stock dans Supabase</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 4: WAREHOUSE LOCATIONS BUILDER (ALL PHYSICAL STAND & DOCK LOCATIONS) */}
      {activeTab === 'locations' && (
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div>
              <div className="flex items-center gap-2">
                <MapPin className="w-5 h-5 text-amber-500" />
                <h3 className="text-base font-black text-slate-900 uppercase tracking-wide">
                  Emplacements & Zones de l'Entrepôt ({localLocations.length})
                </h3>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Créez et personnalisez toutes les armoires, tiroirs, étagères, zones de pompe et quais de votre stand physique.
                Ces emplacements alimentent automatiquement le stock, les missions et la planche d'étiquettes à imprimer.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAddNewLocation}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center space-x-1.5 shadow-md shadow-blue-600/20 cursor-pointer"
              >
                <Plus className="w-4 h-4 text-white" />
                <span>+ Nouvel Emplacement</span>
              </button>

              <button
                type="button"
                onClick={handleSyncLocationsFromStock}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs border border-slate-300 transition-colors cursor-pointer"
                title="Détecter automatiquement les emplacements utilisés dans le stock et les missions"
              >
                🔍 Détecter depuis le Stock
              </button>

              <button
                type="button"
                onClick={handleSaveLocations}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black text-xs flex items-center space-x-1.5 shadow-md shadow-emerald-600/20 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>Enregistrer les Emplacements</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full text-left text-xs text-slate-800">
              <thead className="bg-slate-100 text-slate-700 font-mono font-bold uppercase text-[11px] border-b border-slate-200">
                <tr>
                  <th className="p-3">Code-barres Emplacement</th>
                  <th className="p-3">Libellé Emplacement</th>
                  <th className="p-3">Réf Courte (Ticket L/R)</th>
                  <th className="p-3">Désignation (Ticket C/R)</th>
                  <th className="p-3">Zone / Secteur</th>
                  <th className="p-3">Aliases Scan (séparés par ,)</th>
                  <th className="p-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-sans bg-white">
                {localLocations.map((loc) => (
                  <tr key={loc.id} className="hover:bg-slate-50/80 transition-colors">
                    {/* 1. Code-barres */}
                    <td className="p-2.5 whitespace-nowrap">
                      <input
                        type="text"
                        value={loc.barcode}
                        onChange={(e) => handleUpdateLocationField(loc.id, 'barcode', e.target.value)}
                        placeholder="LOC-B01-T03"
                        className="bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-2.5 py-1.5 rounded-lg text-blue-700 font-mono font-bold w-44 text-xs focus:outline-none"
                      />
                    </td>

                    {/* 2. Libellé Emplacement */}
                    <td className="p-2.5 min-w-[200px]">
                      <input
                        type="text"
                        value={loc.label}
                        onChange={(e) => handleUpdateLocationField(loc.id, 'label', e.target.value)}
                        placeholder="Nom de l'étagère ou du tiroir..."
                        className="bg-slate-50 border border-slate-300 focus:bg-white focus:border-slate-500 px-2.5 py-1.5 rounded-lg text-slate-900 font-bold w-full text-xs focus:outline-none"
                      />
                    </td>

                    {/* 3. Réf Courte L/R */}
                    <td className="p-2.5 whitespace-nowrap">
                      <input
                        type="text"
                        value={loc.lrCode || ''}
                        onChange={(e) => handleUpdateLocationField(loc.id, 'lrCode', e.target.value)}
                        placeholder="LOC_B01"
                        className="bg-slate-50 border border-slate-300 focus:bg-white focus:border-amber-500 px-2.5 py-1.5 rounded-lg text-amber-700 font-mono font-bold w-32 text-xs focus:outline-none"
                      />
                    </td>

                    {/* 4. Désignation C/R */}
                    <td className="p-2.5 min-w-[180px]">
                      <input
                        type="text"
                        value={loc.crLabel || ''}
                        onChange={(e) => handleUpdateLocationField(loc.id, 'crLabel', e.target.value)}
                        placeholder="ARMOIRE B01 TIROIR T03"
                        className="bg-slate-50 border border-slate-300 focus:bg-white focus:border-slate-500 px-2.5 py-1.5 rounded-lg text-slate-700 font-mono text-xs w-full focus:outline-none"
                      />
                    </td>

                    {/* 5. Zone / Secteur */}
                    <td className="p-2.5 whitespace-nowrap">
                      <input
                        type="text"
                        value={loc.zone || ''}
                        onChange={(e) => handleUpdateLocationField(loc.id, 'zone', e.target.value)}
                        placeholder="Magasin Central"
                        className="bg-slate-50 border border-slate-300 focus:bg-white focus:border-slate-500 px-2.5 py-1.5 rounded-lg text-slate-700 text-xs w-36 focus:outline-none"
                      />
                    </td>

                    {/* 5b. Aliases de scan tolérés */}
                    <td className="p-2.5 min-w-[160px]">
                      <input
                        type="text"
                        value={(loc.aliases || []).join(', ')}
                        onChange={(e) =>
                          handleUpdateLocationField(
                            loc.id,
                            'aliases',
                            e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean)
                          )
                        }
                        placeholder="ex: CODE_ALT1, CODE_ALT2"
                        className="bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-500 px-2.5 py-1.5 rounded-lg text-slate-700 font-mono text-[11px] w-full focus:outline-none"
                      />
                    </td>

                    {/* 6. Actions */}
                    <td className="p-2.5 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center space-x-1.5">
                        <button
                          type="button"
                          onClick={() => handleDuplicateLocation(loc)}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-blue-50 text-slate-600 hover:text-blue-700 border border-slate-200 transition-colors cursor-pointer"
                          title="Dupliquer cet emplacement"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteLocation(loc.id, loc.label)}
                          className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 transition-colors cursor-pointer"
                          title="Supprimer cet emplacement"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between text-xs font-mono text-slate-600">
            <span>{localLocations.length} emplacement(s) configuré(s)</span>
            <button
              type="button"
              onClick={handleSaveLocations}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-black flex items-center space-x-2 shadow-md shadow-emerald-600/20 cursor-pointer transition-all"
            >
              <Save className="w-4 h-4" />
              <span>Enregistrer & Synchroniser les Emplacements</span>
            </button>
          </div>
        </div>
      )}
      {/* TAB 5: STATIONS & SCANNERS CONFIG */}
      {activeTab === 'stations' && (
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div>
              <h3 className="text-base font-black font-mono text-slate-900 uppercase tracking-wide">
                Postes de Jeu & Scannettes Connectées
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Chaque poste physique (PC / Scannette USB ou Zebra) sélectionne son identifiant pour participer au duel.
              </p>
            </div>
            <button
              onClick={handleAddStation}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center space-x-1.5 shadow-md shadow-blue-600/20 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Ajouter un Poste</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {(localConfig.availableStations || []).map((st, idx) => (
              <div key={st.id || idx} className="bg-slate-50 p-4 rounded-2xl border border-slate-200 hover:border-blue-300 transition-colors space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-bold text-blue-700 uppercase bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
                    ID : {st.id}
                  </span>
                  {(localConfig.availableStations || []).length > 1 && (
                    <button
                      onClick={() => handleRemoveStation(st.id)}
                      className="text-rose-500 hover:text-rose-700 p-1 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 block mb-1">Nom affiché sur l'écran et la TV :</label>
                  <input
                    type="text"
                    value={st.name}
                    onChange={(e) => {
                      const updated = (localConfig.availableStations || []).map((item) =>
                        item.id === st.id ? { ...item, name: e.target.value } : item
                      );
                      setLocalConfig({ ...localConfig, availableStations: updated });
                    }}
                    className="w-full bg-white border border-slate-300 focus:border-blue-500 px-3 py-2 rounded-xl text-xs text-slate-900 font-bold focus:outline-none"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 6: RULES & DIPLOMA CONFIG */}
      {activeTab === 'rules' && (
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
          <div className="pb-3 border-b border-slate-200">
            <h3 className="text-base font-black font-mono text-slate-900 uppercase tracking-wide">
              Règles du Shift & Diplôme Souvenir
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Définissez le rythme du jeu, les pénalités et les textes du diplôme remis aux participants.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 uppercase font-mono block mb-1">Durée du Chrono de Shift (secondes) :</label>
              <input
                type="number"
                value={localConfig.shiftDurationSeconds}
                onChange={(e) => setLocalConfig({ ...localConfig, shiftDurationSeconds: parseInt(e.target.value) || 300 })}
                className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-3.5 py-2.5 rounded-xl text-sm text-slate-900 font-mono font-bold focus:outline-none"
              />
              <span className="text-[11px] text-slate-500 mt-1 block">300s = 5 min • 180s = 3 min • 120s = 2 min</span>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 uppercase font-mono block mb-1">Points Bonus par Niveau de Combo (+pts) :</label>
              <input
                type="number"
                value={localConfig.comboBonusPoints ?? 50}
                onChange={(e) => setLocalConfig({ ...localConfig, comboBonusPoints: parseInt(e.target.value) || 50 })}
                className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-orange-500 px-3.5 py-2.5 rounded-xl text-sm text-orange-600 font-mono font-bold focus:outline-none"
              />
              <span className="text-[11px] text-slate-500 mt-1 block">Bonus ajouté à chaque étape réussie sans faute</span>
            </div>

            <div className="md:col-span-2 p-4 rounded-2xl bg-blue-50/70 border-2 border-blue-200 flex items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-emerald-600" />
                  <span className="text-sm font-black text-slate-900 uppercase tracking-wider">
                    Mode Compétition Jour J (Verrouillage des Scans Réels)
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  Masque instantanément le bouton virtuel <strong>« FLASHER »</strong> (et bloque la touche Espace) sur tous les Zebra et Postes Opérateurs. Seuls les vrais scans au laser Zebra ou à la caméra valident les étapes.
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={localConfig.strictScanOnly ?? false}
                  onChange={(e) => {
                    const nextStrict = e.target.checked;
                    const updated = { ...localConfig, strictScanOnly: nextStrict };
                    setLocalConfig(updated);
                    onUpdateAppConfig(updated);
                    showToast({
                      title: nextStrict ? '🔒 Mode Jour J ACTIVÉ' : '🔓 Mode Test / Virtuel ACTIVÉ',
                      message: nextStrict
                        ? 'Bouton « FLASHER » masqué en temps réel sur tous les terminaux !'
                        : 'Bouton virtuel « FLASHER » réactivé sur tous les terminaux.',
                      type: nextStrict ? 'success' : 'info'
                    });
                  }}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
              </label>
            </div>

            <div className="md:col-span-2">
              <label className="text-xs font-bold text-amber-700 uppercase font-mono block mb-1">
                🎟️ Code-Barres du Ticket d'Or (+2 500 pts Easter Egg) :
              </label>
              <input
                type="text"
                value={localConfig.goldenTicketBarcode || 'ART-GT25-VIP'}
                onChange={(e) => setLocalConfig({ ...localConfig, goldenTicketBarcode: e.target.value.trim().toUpperCase() })}
                placeholder="ART-GT25-VIP"
                className="w-full bg-amber-50/70 border border-amber-300 focus:bg-white focus:border-amber-500 px-3.5 py-2.5 rounded-xl text-sm text-amber-900 font-mono font-bold focus:outline-none"
              />
              <span className="text-[11px] text-slate-500 mt-1 block">Synchronisé automatiquement avec la Planche d'Étiquettes et les scannettes Zebra</span>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 uppercase font-mono block mb-1">
                📤 Code-Barres Table de Livraison (Boucle Auto) :
              </label>
              <select
                value={localConfig.deliveryTableBarcode || 'LOC-ETAGERE-LIVRAISON'}
                onChange={(e) => setLocalConfig({ ...localConfig, deliveryTableBarcode: e.target.value })}
                className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-3 py-2.5 rounded-xl text-xs text-slate-900 font-mono font-bold focus:outline-none"
              >
                {localLocations.map((l) => (
                  <option key={l.id} value={l.barcode}>{l.barcode} — {l.label}</option>
                ))}
                {!localLocations.some((l) => l.barcode === (localConfig.deliveryTableBarcode || 'LOC-ETAGERE-LIVRAISON')) && (
                  <option value={localConfig.deliveryTableBarcode || 'LOC-ETAGERE-LIVRAISON'}>
                    {localConfig.deliveryTableBarcode || 'LOC-ETAGERE-LIVRAISON'}
                  </option>
                )}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 uppercase font-mono block mb-1">
                📥 Code-Barres Table de Collecte (Boucle Auto) :
              </label>
              <select
                value={localConfig.collectTableBarcode || 'LOC-ETAGERE-COLLECTE'}
                onChange={(e) => setLocalConfig({ ...localConfig, collectTableBarcode: e.target.value })}
                className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-3 py-2.5 rounded-xl text-xs text-slate-900 font-mono font-bold focus:outline-none"
              >
                {localLocations.map((l) => (
                  <option key={l.id} value={l.barcode}>{l.barcode} — {l.label}</option>
                ))}
                {!localLocations.some((l) => l.barcode === (localConfig.collectTableBarcode || 'LOC-ETAGERE-COLLECTE')) && (
                  <option value={localConfig.collectTableBarcode || 'LOC-ETAGERE-COLLECTE'}>
                    {localConfig.collectTableBarcode || 'LOC-ETAGERE-COLLECTE'}
                  </option>
                )}
              </select>
            </div>

            <div className="md:col-span-2 pt-3 border-t border-slate-200">
              <h4 className="text-xs font-bold text-amber-700 uppercase font-mono mb-3">
                Personnalisation du Diplôme Imprimable :
              </h4>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Titre du Diplôme :</label>
              <input
                type="text"
                value={localConfig.diplomaTitle || 'DIPLÔME D\'HONNEUR'}
                onChange={(e) => setLocalConfig({ ...localConfig, diplomaTitle: e.target.value })}
                className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-3.5 py-2.5 rounded-xl text-xs text-slate-900 font-bold focus:outline-none"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">Signature Officielle (Bas Droite) :</label>
              <input
                type="text"
                value={localConfig.diplomaSignatory || 'La Direction Logistique & Supply Chain'}
                onChange={(e) => setLocalConfig({ ...localConfig, diplomaSignatory: e.target.value })}
                className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-3.5 py-2.5 rounded-xl text-xs text-slate-900 font-medium focus:outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <label className="text-xs font-bold text-slate-700 block mb-1">Texte d'Honneur :</label>
              <textarea
                rows={2}
                value={localConfig.diplomaDescription || 'Attribué pour l\'excellence opérationnelle lors du shift de picking logistique.'}
                onChange={(e) => setLocalConfig({ ...localConfig, diplomaDescription: e.target.value })}
                className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-3.5 py-2.5 rounded-xl text-xs text-slate-900 font-medium focus:outline-none"
              />
            </div>
          </div>
        </div>
      )}

      {/* TAB 7: HAZARDS & DISTRACTIONS */}
      {activeTab === 'hazards' && (
        <div className="space-y-6">
          {/* Notification feedback */}
          {hazardFeedback && (
            <div className="bg-amber-50 border-2 border-amber-400 text-amber-900 px-4 py-3 rounded-2xl text-xs font-bold flex items-center space-x-2 shadow-sm animate-pulse">
              <Zap className="w-4 h-4 text-amber-600 shrink-0" />
              <span>{hazardFeedback}</span>
            </div>
          )}

          {/* Section 1: Live Control & Dispatch Panel (Régie Stand en Direct) */}
          <div className="bg-gradient-to-br from-amber-50/70 via-white to-amber-50/40 rounded-3xl p-6 border-2 border-amber-300 shadow-sm space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center text-amber-700">
                  <Radio className="w-5 h-5 animate-pulse" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 flex items-center space-x-2">
                    <span>RÉGIE D'ANIMATION EN DIRECT • DÉCLENCHEUR D'ALÉAS</span>
                  </h3>
                  <p className="text-xs text-slate-600 font-medium">
                    Déclenchez des urgences réelles et imprévues pour tester les réflexes des opérateurs et invités.
                  </p>
                </div>
              </div>

              {/* Station target selector */}
              <div className="flex items-center space-x-2 bg-white px-3.5 py-2 rounded-xl border border-amber-300 text-xs font-mono shadow-sm">
                <span className="text-slate-500 font-semibold">Cible :</span>
                <select
                  value={targetStationForHazard}
                  onChange={(e) => setTargetStationForHazard(e.target.value)}
                  className="bg-transparent text-amber-800 font-bold focus:outline-none cursor-pointer"
                >
                  <option value="all">⚡ Tous les postes (Broadcast)</option>
                  {(localConfig.availableStations || []).map((s) => (
                    <option key={s.id} value={s.id}>
                      🎯 {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Surprise Quick Action Buttons */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <button
                onClick={handleTriggerSurpriseOrder}
                className="p-4 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-black text-xs flex items-center justify-between shadow-md shadow-amber-500/20 transition-all cursor-pointer group"
              >
                <div className="flex items-center space-x-3">
                  <Boxes className="w-5 h-5 group-hover:scale-110 transition-transform" />
                  <div className="text-left">
                    <div className="font-extrabold uppercase tracking-wide">Lancer une Commande Client Surprise</div>
                    <div className="text-[11px] font-medium opacity-90">Génère un enlèvement urgent imprévu nécessitant un scan physique immédiat</div>
                  </div>
                </div>
                <Send className="w-4 h-4 ml-2 shrink-0" />
              </button>

              <button
                onClick={() => {
                  if (distractions.length > 0) {
                    const randomDistraction = distractions[Math.floor(Math.random() * distractions.length)];
                    handleTriggerLiveHazard(randomDistraction);
                  } else {
                    setConfirmConfig({
                      isOpen: true,
                      title: 'Aucun Modèle Configuré',
                      message: 'Veuillez créer ou activer au moins un modèle d\'aléa ci-dessous avant de déclencher un flash.',
                      confirmLabel: 'Compris',
                      singleAction: true,
                      variant: 'warning'
                    });
                  }
                }}
                className="p-4 rounded-2xl bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-black text-xs flex items-center justify-between shadow-md shadow-rose-600/20 transition-all cursor-pointer group"
              >
                <div className="flex items-center space-x-3">
                  <ShieldAlert className="w-5 h-5 group-hover:scale-110 transition-transform" />
                  <div className="text-left">
                    <div className="font-extrabold uppercase tracking-wide">Déclencher un Aléa Flash Aléatoire</div>
                    <div className="text-[11px] font-medium opacity-90">Active une alerte sonore avec sirène et compte à rebours sur le stand</div>
                  </div>
                </div>
                <Zap className="w-4 h-4 ml-2 shrink-0" />
              </button>
            </div>

            {/* List of preset hazards ready to trigger */}
            <div>
              <div className="text-xs font-mono font-bold text-slate-700 uppercase mb-2.5">
                Modèles d'Aléas Prêts au Déclenchement Immédiat :
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {distractions.map((d) => (
                  <div
                    key={d.id}
                    className="bg-white p-4 rounded-2xl border border-slate-200 hover:border-amber-400 flex flex-col justify-between gap-3 transition-all shadow-sm"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1.5">
                        <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full uppercase ${
                          d.severity === 'critical' ? 'bg-rose-100 text-rose-800 border border-rose-200' : 'bg-amber-100 text-amber-800 border border-amber-200'
                        }`}>
                          {d.severity === 'critical' ? '🚨 Critique' : '⚠️ Alerte'}
                        </span>
                        <span className="text-[10px] font-mono text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">+{d.points_bonus} pts</span>
                      </div>
                      <h4 className="text-xs font-bold text-slate-900 leading-tight">{d.title}</h4>
                      <p className="text-[11px] text-slate-600 mt-1 line-clamp-2">{d.description}</p>
                      <div className="mt-2 text-[10px] font-mono text-slate-600 bg-slate-50 p-1.5 rounded-lg border border-slate-200">
                        <div>Scan attendu : <strong className="text-blue-700 font-bold">{d.barcode_label}</strong> ({d.expected_barcode})</div>
                        <div className="text-amber-700 font-semibold mt-0.5">Délai : <strong>{d.time_limit_seconds} secondes</strong></div>
                      </div>
                    </div>

                    <button
                      onClick={() => handleTriggerLiveHazard(d)}
                      className="w-full py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs flex items-center justify-center space-x-1.5 shadow-sm transition-all cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Déclencher en Direct</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Section 2: Automation Settings & Interval */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
            <h3 className="text-sm font-bold font-mono text-slate-800 uppercase flex items-center space-x-2">
              <Clock className="w-4 h-4 text-blue-600" />
              <span>Paramètres du Déclencheur Automatique d'Aléas</span>
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="flex items-center space-x-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                <input
                  type="checkbox"
                  id="autoHazardsToggle"
                  checked={localConfig.autoHazardsEnabled ?? true}
                  onChange={(e) => setLocalConfig({ ...localConfig, autoHazardsEnabled: e.target.checked })}
                  className="w-5 h-5 rounded text-amber-600 bg-white border-slate-300 cursor-pointer"
                />
                <label htmlFor="autoHazardsToggle" className="text-xs text-slate-700 cursor-pointer">
                  <strong className="text-slate-900 block font-bold">Activer les Aléas Automatiques en Continu</strong>
                  Permet au jeu d'injecter des interruptions réalistes à intervalles réguliers sans intervention manuelle.
                </label>
              </div>

              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 flex flex-col justify-center">
                <label className="text-xs text-slate-700 font-semibold block mb-1">
                  Fréquence Moyenne des Aléas : <strong className="text-amber-700 font-mono font-bold">{localConfig.hazardIntervalSeconds ?? 90} secondes</strong>
                </label>
                <input
                  type="range"
                  min="30"
                  max="300"
                  step="15"
                  value={localConfig.hazardIntervalSeconds ?? 90}
                  onChange={(e) => setLocalConfig({ ...localConfig, hazardIntervalSeconds: parseInt(e.target.value) || 90 })}
                  className="w-full accent-amber-600 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-slate-500 mt-1 font-mono">
                  <span>30s (Intense)</span>
                  <span>90s (Standard Stand)</span>
                  <span>300s (Rare)</span>
                </div>
              </div>
            </div>
          </div>

          {/* Section 3: Clients Catalog (Laboratoires CEA) */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
            <h3 className="text-sm font-bold font-mono text-slate-800 uppercase flex items-center space-x-2">
              <Building className="w-4 h-4 text-blue-600" />
              <span>Catalogue des Clients & Laboratoires CEA</span>
            </h3>
            <p className="text-xs text-slate-500">
              Ces entités sont utilisées pour générer les commandes clients imprévues et les tickets de transport.
            </p>

            <div className="flex flex-wrap gap-2">
              {(localConfig.clientsCatalog || []).map((client, idx) => (
                <div
                  key={idx}
                  className="bg-slate-100 px-3 py-1.5 rounded-xl border border-slate-200 flex items-center space-x-2 text-xs text-slate-800 font-medium"
                >
                  <Building className="w-3.5 h-3.5 text-blue-600" />
                  <span>{client}</span>
                  <button
                    onClick={() => handleRemoveClientFromCatalog(idx)}
                    className="text-slate-400 hover:text-rose-600 font-bold transition-colors ml-1 cursor-pointer"
                    title="Supprimer ce client"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>

            <div className="flex space-x-2 pt-2 max-w-md">
              <input
                type="text"
                placeholder="Ex: Minatec Salle Blanche ISO 5..."
                value={newClientName}
                onChange={(e) => setNewClientName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddClientToCatalog()}
                className="flex-1 bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-3 py-2 rounded-xl text-xs text-slate-900 font-medium focus:outline-none"
              />
              <button
                onClick={handleAddClientToCatalog}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl flex items-center space-x-1.5 cursor-pointer shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Ajouter</span>
              </button>
            </div>
          </div>

          {/* Section 4: Create / Edit Distraction Templates */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold font-mono text-slate-800 uppercase flex items-center space-x-2">
                <Plus className="w-4 h-4 text-emerald-600" />
                <span>Créer ou Configurer un Modèle d'Aléa</span>
              </h3>

              {/* Quick Preset Generator from Inventory */}
              <div className="flex items-center gap-2">
                <select
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) return;
                    const item = localInventory.find(i => i.sku === val);
                    if (item) {
                      setNewDistraction({
                        title: `🚨 URGENCE FLASH : Rupture de stock ${item.name} !`,
                        expected_barcode: item.sku,
                        barcode_label: `${item.name} (${item.sku})`,
                        description: `Intervention logistique urgente demandée : prélevez et scannez immédiatement ${item.name} pour débloquer la production !`,
                        time_limit_seconds: 45,
                        points_bonus: 700,
                        severity: 'critical',
                        is_active: true
                      });
                    }
                  }}
                  defaultValue=""
                  className="bg-slate-50 border border-amber-300 text-xs text-amber-900 font-mono px-3 py-2 rounded-xl focus:outline-none cursor-pointer"
                >
                  <option value="">⚡ Préremplir depuis un article Stock...</option>
                  {localInventory.map(item => (
                    <option key={item.id || item.sku} value={item.sku}>📦 {item.name} ({item.sku})</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Sélecteur intelligent 100 % BDD pour pré-remplir un aléa depuis le stock ou les emplacements */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center gap-2">
              <span className="text-[11px] font-mono font-bold text-slate-600 uppercase shrink-0">
                ⚡ Pré-remplir depuis votre BDD :
              </span>
              <select
                value=""
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) return;
                  const inv = localInventory.find((it) => it.sku === val);
                  if (inv) {
                    setNewDistraction((prev) => ({
                      ...prev,
                      title: prev.title || `🚨 URGENCE FLASH : Prélèvement ${inv.name}`,
                      expected_barcode: inv.sku,
                      barcode_label: inv.name,
                      description: prev.description || `Besoin urgent : scannez ${inv.name} (${inv.sku}) à l'emplacement ${inv.location || 'indiqué'}.`
                    }));
                    return;
                  }
                  const loc = localLocations.find((l) => l.barcode === val);
                  if (loc) {
                    setNewDistraction((prev) => ({
                      ...prev,
                      title: prev.title || `⚠️ CONTRÔLE ZONE : ${loc.label}`,
                      expected_barcode: loc.barcode,
                      barcode_label: loc.label,
                      description: prev.description || `Contrôle immédiat requis : rendez-vous à ${loc.label} et scannez l'emplacement.`
                    }));
                  }
                }}
                className="flex-1 bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-600"
              >
                <option value="">-- Choisir un article ou un emplacement réel dans Supabase --</option>
                <optgroup label="📦 Articles en Stock (wms_inventory)">
                  {localInventory.map((it) => (
                    <option key={it.id} value={it.sku}>📦 {it.sku} — {it.name}</option>
                  ))}
                </optgroup>
                <optgroup label="📍 Emplacements (wms_locations)">
                  {localLocations.map((l) => (
                    <option key={l.id} value={l.barcode}>📍 {l.barcode} — {l.label}</option>
                  ))}
                </optgroup>
              </select>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Titre de l'Aléa :</label>
                <input
                  type="text"
                  placeholder="Ex: 🚨 FUITE AZOTE LIQUIDE : Salle Blanche"
                  value={newDistraction.title || ''}
                  onChange={(e) => setNewDistraction({ ...newDistraction, title: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-3 py-2 rounded-xl text-xs text-slate-900 font-medium focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Code-Barres Physique Attendu :</label>
                <input
                  type="text"
                  placeholder="Ex: ART-KF40-INOX ou LOC-B01-T03"
                  value={newDistraction.expected_barcode || ''}
                  onChange={(e) => setNewDistraction({ ...newDistraction, expected_barcode: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-3 py-2 rounded-xl text-xs text-slate-900 font-mono font-bold focus:outline-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Libellé de l'Étiquette :</label>
                <input
                  type="text"
                  placeholder="Ex: Bride KF40 Inox (Casier Allée B)"
                  value={newDistraction.barcode_label || ''}
                  onChange={(e) => setNewDistraction({ ...newDistraction, barcode_label: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-3 py-2 rounded-xl text-xs text-slate-900 font-medium focus:outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <label className="text-xs font-bold text-slate-700 block mb-1">Consigne / Description affichée à l'écran :</label>
                <input
                  type="text"
                  placeholder="Ex: Scanner immédiatement le scellé de sécurité pour valider la coupure vanne."
                  value={newDistraction.description || ''}
                  onChange={(e) => setNewDistraction({ ...newDistraction, description: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-3 py-2 rounded-xl text-xs text-slate-900 font-medium focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Délai (secondes) :</label>
                  <input
                    type="number"
                    value={newDistraction.time_limit_seconds || 45}
                    onChange={(e) => setNewDistraction({ ...newDistraction, time_limit_seconds: parseInt(e.target.value) || 45 })}
                    className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-3 py-2 rounded-xl text-xs text-slate-900 font-semibold focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Bonus Points :</label>
                  <input
                    type="number"
                    value={newDistraction.points_bonus || 600}
                    onChange={(e) => setNewDistraction({ ...newDistraction, points_bonus: parseInt(e.target.value) || 600 })}
                    className="w-full bg-slate-50 border border-slate-300 focus:bg-white focus:border-blue-600 px-3 py-2 rounded-xl text-xs text-slate-900 font-semibold focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <button
              onClick={handleSaveDistractionTemplate}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs flex items-center space-x-1.5 cursor-pointer shadow-md shadow-emerald-600/20"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Enregistrer ce Modèle d'Aléa dans Supabase</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 8: DATABASE, BACKUP & SCENARIO FILES */}
      {activeTab === 'database' && (
        <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm space-y-6">
          <div className="pb-3 border-b border-slate-200">
            <h3 className="text-base font-black font-mono text-slate-900 uppercase tracking-wide">
              Maintenance Base de Données & Gestion des Fichiers Scénarios
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Sauvegardez vos configurations en local, chargez un scénario pour un événement ou purgez les données de test.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Clear Scores */}
            <div className="bg-rose-50/70 p-4 rounded-2xl border border-rose-200 space-y-2 flex flex-col justify-between">
              <div>
                <div className="flex items-center space-x-2 text-rose-700 mb-1">
                  <Trash2 className="w-4 h-4" />
                  <h4 className="text-xs font-bold uppercase">Purger le Podium</h4>
                </div>
                <p className="text-[11px] text-rose-900/80">
                  Efface tous les scores pour repartir avec un classement vierge le jour J.
                </p>
              </div>
              <button
                onClick={handleClearScores}
                className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-xs shadow-sm cursor-pointer transition-colors"
              >
                Vider les Scores
              </button>
            </div>

            {/* Clear Live Activity */}
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2 flex flex-col justify-between">
              <div>
                <div className="flex items-center space-x-2 text-slate-700 mb-1">
                  <Radio className="w-4 h-4" />
                  <h4 className="text-xs font-bold uppercase">Purger l'Activité Live</h4>
                </div>
                <p className="text-[11px] text-slate-600">
                  Efface les logs des scans en direct pour nettoyer l'historique de régie.
                </p>
              </div>
              <button
                onClick={handleClearLiveScans}
                className="w-full py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-xs shadow-sm cursor-pointer transition-colors"
              >
                Vider Scans Live
              </button>
            </div>

            {/* Export JSON */}
            <div className="bg-sky-50/70 p-4 rounded-2xl border border-sky-200 space-y-2 flex flex-col justify-between">
              <div>
                <div className="flex items-center space-x-2 text-sky-800 mb-1">
                  <Download className="w-4 h-4" />
                  <h4 className="text-xs font-bold uppercase">Exporter Scénario</h4>
                </div>
                <p className="text-[11px] text-sky-950/80">
                  Télécharge un fichier .json contenant toutes vos missions, articles et paramètres.
                </p>
              </div>
              <button
                onClick={handleExportJson}
                className="w-full py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs shadow-sm cursor-pointer transition-colors"
              >
                Télécharger (.json)
              </button>
            </div>

            {/* Import JSON */}
            <div className="bg-indigo-50/70 p-4 rounded-2xl border border-indigo-200 space-y-2 flex flex-col justify-between">
              <div>
                <div className="flex items-center space-x-2 text-indigo-800 mb-1">
                  <Upload className="w-4 h-4" />
                  <h4 className="text-xs font-bold uppercase">Importer Scénario</h4>
                </div>
                <p className="text-[11px] text-indigo-950/80">
                  Chargez un fichier .json préparé à l'avance pour changer d'animation instantanément.
                </p>
              </div>
              <div>
                <input
                  type="file"
                  ref={fileInputRef}
                  accept=".json"
                  onChange={handleImportJson}
                  className="hidden"
                />
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-sm cursor-pointer transition-colors"
                >
                  Charger un Fichier (.json)
                </button>
              </div>
            </div>
          </div>

          {/* Detailed Scores Management Table */}
          <div className="bg-slate-50 rounded-2xl p-5 border border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div className="flex items-center space-x-2">
                <Award className="w-4 h-4 text-amber-500" />
                <h4 className="text-xs font-bold font-mono text-slate-800 uppercase">
                  Gestion Individuelle des Scores du Classement ({adminScores.length} enregistrements) :
                </h4>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={loadAdminScores}
                  className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                >
                  Actualiser
                </button>
                {adminScores.length > 0 && (
                  <button
                    onClick={handleClearScores}
                    className="px-3 py-1.5 bg-rose-100 hover:bg-rose-200 text-rose-800 border border-rose-300 rounded-lg text-xs font-mono font-bold transition-colors cursor-pointer"
                  >
                    Tout Purger
                  </button>
                )}
              </div>
            </div>

            {adminScores.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 italic">
                Aucun score enregistré dans la base de données. Le classement est 100% vierge.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-xs font-mono">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-100 text-slate-700 font-bold">
                      <th className="py-2.5 px-3">Rang</th>
                      <th className="py-2.5 px-3">Invité / Duo</th>
                      <th className="py-2.5 px-3">Collaborateur / Organisme</th>
                      <th className="py-2.5 px-3 text-right">Score</th>
                      <th className="py-2.5 px-3 text-right">Temps</th>
                      <th className="py-2.5 px-3 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {adminScores.map((sc, idx) => (
                      <tr key={sc.id || idx} className="hover:bg-slate-50 transition-colors">
                        <td className="py-2.5 px-3 font-bold text-slate-600">#{idx + 1}</td>
                        <td className="py-2.5 px-3 font-bold text-slate-900">{sc.name}</td>
                        <td className="py-2.5 px-3 text-slate-600">{sc.company}</td>
                        <td className="py-2.5 px-3 text-right text-emerald-700 font-black">{sc.score} pts</td>
                        <td className="py-2.5 px-3 text-right text-slate-600">{sc.time_spent || '-'}</td>
                        <td className="py-2.5 px-3 text-center">
                          {sc.id && (
                            <button
                              onClick={() => handleDeleteAdminScore(sc.id!, sc.name)}
                              className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 transition-colors cursor-pointer"
                              title="Supprimer ce score"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Smart Excel / CSV Template & Import Modal */}
      <SmartImportModal
        isOpen={isSmartImportOpen}
        onClose={() => setIsSmartImportOpen(false)}
        inventory={localInventory}
        locations={localLocations}
        missions={localMissions}
        appConfig={localConfig}
        onApplyStockImport={(nextInv, nextLocs, nextMissions) => {
          isLocalEditingInventoryRef.current = false;
          isLocalEditingLocationsRef.current = false;
          setLocalInventory(nextInv);
          setLocalLocations(nextLocs);
          onUpdateLocations(nextLocs);
          onUpdateInventory(nextInv);
          if (nextMissions && nextMissions.length > 0) {
            isLocalEditingMissionsRef.current = false;
            setLocalMissions(nextMissions);
            setSelectedMissionIndex(0);
            onUpdateMissions(nextMissions);
          }
        }}
        onApplyMissionsImport={(nextMissions) => {
          isLocalEditingMissionsRef.current = false;
          setLocalMissions(nextMissions);
          setSelectedMissionIndex(0);
          onUpdateMissions(nextMissions);
        }}
      />

      {/* Modern In-App Confirmation Modal */}
      <ConfirmModal
        isOpen={confirmConfig.isOpen}
        title={confirmConfig.title}
        message={confirmConfig.message}
        confirmLabel={confirmConfig.confirmLabel}
        variant={confirmConfig.variant}
        singleAction={confirmConfig.singleAction}
        onCancel={() => setConfirmConfig((prev) => ({ ...prev, isOpen: false }))}
        onConfirm={async () => {
          if (confirmConfig.action) {
            await confirmConfig.action();
          }
          setConfirmConfig((prev) => ({ ...prev, isOpen: false }));
        }}
      />
    </div>
  );
};
