import { useEffect, useRef, useState } from 'react';

export type BackLayerKind = 'modal' | 'subview';

interface BackLayerEntry {
  id: number;
  kind: BackLayerKind;
  label?: string;
  onDismiss: () => void;
}

let nextLayerId = 1;
const layers: BackLayerEntry[] = [];
const listeners = new Set<() => void>();
let escapeListenerInstalled = false;

function notifyListeners(): void {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // ignore subscriber errors
    }
  });
}

function getTopEntryByKind(kind: BackLayerKind): BackLayerEntry | undefined {
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    if (layers[i].kind === kind) return layers[i];
  }
  return undefined;
}

function ensureGlobalEscapeListener(): void {
  if (escapeListenerInstalled || typeof window === 'undefined') return;
  escapeListenerInstalled = true;

  window.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const topModal = getTopEntryByKind('modal');
    if (!topModal) return;
    e.preventDefault();
    e.stopPropagation();
    topModal.onDismiss();
  });
}

export function registerBackLayer(
  kind: BackLayerKind,
  onDismiss: () => void,
  label?: string
): number {
  ensureGlobalEscapeListener();
  const id = nextLayerId++;
  layers.push({ id, kind, label, onDismiss });
  notifyListeners();
  return id;
}

export function updateBackLayer(id: number, onDismiss: () => void, label?: string): void {
  const entry = layers.find((item) => item.id === id);
  if (!entry) return;
  entry.onDismiss = onDismiss;
  if (label !== undefined && entry.label !== label) {
    entry.label = label;
    notifyListeners();
  }
}

export function unregisterBackLayer(id: number): void {
  const idx = layers.findIndex((item) => item.id === id);
  if (idx === -1) return;
  layers.splice(idx, 1);
  notifyListeners();
}

export function getModalRank(id: number): number {
  let rank = 0;
  for (const entry of layers) {
    if (entry.kind !== 'modal') continue;
    if (entry.id === id) return rank;
    rank += 1;
  }
  return 0;
}

export function hasDismissibleBackLayer(): boolean {
  return layers.length > 0;
}

export function getTopBackLayerLabel(): string | null {
  const topModal = getTopEntryByKind('modal');
  if (topModal) return topModal.label ?? 'بستن پنجره فعال';
  const topSubview = getTopEntryByKind('subview');
  if (topSubview) return topSubview.label ?? 'بازگشت به بخش قبل';
  return null;
}

/**
 * Dismisses strictly ONE layer on Back:
 * 1) Topmost open modal/window first.
 * 2) Otherwise topmost active local subview (e.g. Knowledge Center lesson/view).
 * Returns true if a layer handled the back action, false if route history should pop.
 */
export function dismissTopLayerForBack(): boolean {
  const topModal = getTopEntryByKind('modal');
  if (topModal) {
    topModal.onDismiss();
    return true;
  }
  const topSubview = getTopEntryByKind('subview');
  if (topSubview) {
    topSubview.onDismiss();
    return true;
  }
  return false;
}

export function subscribeBackLayers(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Registers a mounted modal (`FloatingWindow`, `ConfirmDialog`, `CommandPaletteModal`)
 * into the global LIFO stack and returns its current 0-based modal depth for z-index layering.
 */
export function useModalLayer(active: boolean, onDismiss: () => void, label?: string): number {
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  const labelRef = useRef(label);
  labelRef.current = label;
  const layerIdRef = useRef<number | null>(null);
  const [rank, setRank] = useState(0);

  useEffect(() => {
    if (!active) {
      if (layerIdRef.current !== null) {
        unregisterBackLayer(layerIdRef.current);
        layerIdRef.current = null;
      }
      setRank(0);
      return;
    }

    const id = registerBackLayer('modal', () => onDismissRef.current(), labelRef.current);
    layerIdRef.current = id;
    setRank(getModalRank(id));

    const unsubscribe = subscribeBackLayers(() => {
      if (layerIdRef.current !== null) {
        setRank(getModalRank(layerIdRef.current));
      }
    });

    return () => {
      unsubscribe();
      unregisterBackLayer(id);
      if (layerIdRef.current === id) {
        layerIdRef.current = null;
      }
    };
  }, [active]);

  useEffect(() => {
    if (layerIdRef.current !== null) {
      updateBackLayer(layerIdRef.current, () => onDismissRef.current(), label);
    }
  }, [label]);

  return rank;
}

/**
 * Registers a non-modal nested subview (e.g. Knowledge Center inside Help) so
 * the app Header "بازگشت" button and Android/Browser Back step out one level cleanly.
 */
export function useBackSubviewLayer(active: boolean, onBack: () => void, label?: string): void {
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  const labelRef = useRef(label);
  labelRef.current = label;
  const layerIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!active) {
      if (layerIdRef.current !== null) {
        unregisterBackLayer(layerIdRef.current);
        layerIdRef.current = null;
      }
      return;
    }
    const id = registerBackLayer('subview', () => onBackRef.current(), labelRef.current);
    layerIdRef.current = id;
    return () => {
      unregisterBackLayer(id);
      if (layerIdRef.current === id) {
        layerIdRef.current = null;
      }
    };
  }, [active]);

  useEffect(() => {
    if (layerIdRef.current !== null) {
      updateBackLayer(layerIdRef.current, () => onBackRef.current(), label);
    }
  }, [label]);
}

export function useTopBackLayerInfo(): { hasLayer: boolean; label: string | null } {
  const [info, setInfo] = useState<{ hasLayer: boolean; label: string | null }>(() => ({
    hasLayer: hasDismissibleBackLayer(),
    label: getTopBackLayerLabel(),
  }));

  useEffect(() => {
    const sync = () => {
      setInfo({
        hasLayer: hasDismissibleBackLayer(),
        label: getTopBackLayerLabel(),
      });
    };
    sync();
    return subscribeBackLayers(sync);
  }, []);

  return info;
}
