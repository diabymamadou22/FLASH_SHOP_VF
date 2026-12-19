import { useEffect, useRef } from 'react';
import {
  DELAIS_VITESSE_DOUCHETTE_MS,
  PreferencesScan,
  abonnerPreferencesScan,
  chargerPreferencesScan,
} from '../services/preferencesScan';
import { adapterCodeDouchette, normaliserCodeScanne } from '../services/qrCode';

export interface DiagnosticScanDouchette {
  codeBrut: string;
  codeTraite: string;
  suffixe: 'Enter' | 'Tab';
  intervalleMoyenMs: number;
  longueur: number;
  horodatage: number;
}

interface OptionsScannerDouchette {
  actif: boolean;
  onScan: (code: string, diagnostic: DiagnosticScanDouchette) => void;
  delaiMaxEntreTouchesMs?: number;
  longueurMin?: number;
  ignorerSiChampActif?: boolean;
  forcerEcoute?: boolean;
  modeClavierOverride?: PreferencesScan['modeClavierDouchette'];
  suffixeOverride?: PreferencesScan['suffixeDouchette'];
}

const TOUCHES_MODIFICATRICES = new Set([
  'Shift',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'Dead',
  'AltGraph',
  'Process',
  'Unidentified',
]);

/**
 * Détecte les scans d'une douchette USB/Bluetooth/2.4GHz (frappes rapides terminées par Entrée ou Tab).
 * Lit automatiquement les préférences enregistrées (activation, disposition AZERTY, suffixe, vitesse).
 */
export function useScannerDouchette({
  actif,
  onScan,
  delaiMaxEntreTouchesMs,
  longueurMin = 4,
  ignorerSiChampActif = true,
  forcerEcoute = false,
  modeClavierOverride,
  suffixeOverride,
}: OptionsScannerDouchette): void {
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const prefsRef = useRef<PreferencesScan>(chargerPreferencesScan());

  useEffect(() => {
    prefsRef.current = chargerPreferencesScan();
    return abonnerPreferencesScan((suivant) => {
      prefsRef.current = suivant;
    });
  }, []);

  useEffect(() => {
    if (!actif) return;

    let tampon = '';
    let dernierTemps = 0;
    let intervalles: number[] = [];

    const reinitialiserTampon = () => {
      tampon = '';
      intervalles = [];
      dernierTemps = 0;
    };

    const gererTouche = (e: KeyboardEvent) => {
      const prefs = prefsRef.current;
      if (!forcerEcoute && !prefs.douchetteActive) {
        reinitialiserTampon();
        return;
      }

      if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing || e.repeat) return;
      if (TOUCHES_MODIFICATRICES.has(e.key)) return;

      if (ignorerSiChampActif) {
        const cible = e.target as HTMLElement | null;
        if (
          cible &&
          (cible.tagName === 'INPUT' ||
            cible.tagName === 'TEXTAREA' ||
            cible.tagName === 'SELECT' ||
            cible.isContentEditable)
        ) {
          reinitialiserTampon();
          return;
        }
      }

      const delaiMax =
        delaiMaxEntreTouchesMs ?? DELAIS_VITESSE_DOUCHETTE_MS[prefs.vitesseDouchette] ?? 110;
      const suffixeConfig = suffixeOverride ?? prefs.suffixeDouchette;
      const modeClavier = modeClavierOverride ?? prefs.modeClavierDouchette;

      const maintenant = Date.now();
      const delta = dernierTemps > 0 ? maintenant - dernierTemps : 0;

      const estSuffixeEntree =
        e.key === 'Enter' && (suffixeConfig === 'entree' || suffixeConfig === 'entree_tab');
      const estSuffixeTab =
        e.key === 'Tab' && (suffixeConfig === 'tab' || suffixeConfig === 'entree_tab');

      if (estSuffixeEntree || estSuffixeTab) {
        const brut = normaliserCodeScanne(tampon);
        const intervalleMoyenMs =
          intervalles.length > 0
            ? Math.round(intervalles.reduce((acc, v) => acc + v, 0) / intervalles.length)
            : 0;
        const delaiSuffixeMax = Math.max(delaiMax * 3, 350);
        const rythmeScanValide =
          intervalles.length === 0 || intervalleMoyenMs <= delaiMax;

        if (dernierTemps > 0 && (delta > delaiSuffixeMax || !rythmeScanValide)) {
          reinitialiserTampon();
          return;
        }

        reinitialiserTampon();

        if (brut.length >= longueurMin) {
          const traite = adapterCodeDouchette(brut, modeClavier);
          if (traite.length >= longueurMin) {
            e.preventDefault();
            e.stopPropagation();
            onScanRef.current(traite, {
              codeBrut: brut,
              codeTraite: traite,
              suffixe: estSuffixeTab ? 'Tab' : 'Enter',
              intervalleMoyenMs,
              longueur: brut.length,
              horodatage: maintenant,
            });
          }
        }
        return;
      }

      if (e.key === 'Tab') {
        reinitialiserTampon();
        return;
      }

      if (dernierTemps > 0 && delta > delaiMax) {
        tampon = '';
        intervalles = [];
      } else if (dernierTemps > 0) {
        intervalles.push(delta);
      }

      dernierTemps = maintenant;

      if (e.key.length === 1) {
        tampon += e.key;
      }
    };

    window.addEventListener('keydown', gererTouche, true);
    return () => window.removeEventListener('keydown', gererTouche, true);
  }, [
    actif,
    delaiMaxEntreTouchesMs,
    longueurMin,
    ignorerSiChampActif,
    forcerEcoute,
    modeClavierOverride,
    suffixeOverride,
  ]);
}
