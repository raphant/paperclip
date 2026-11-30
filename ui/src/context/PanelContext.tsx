import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import type { SidePanelContentMode } from "@/components/side-panel";

const STORAGE_KEY = "paperclip:panel-visible";

interface PanelOptions {
  contentMode?: SidePanelContentMode;
  reveal?: boolean;
  onDismiss?: () => void;
}

interface PanelContextValue {
  panelContent: ReactNode | null;
  panelContentMode: SidePanelContentMode;
  panelVisible: boolean;
  panelRevealed: boolean;
  dismissPanel: () => void;
  openPanel: (content: ReactNode, options?: PanelOptions) => void;
  closePanel: () => void;
  setPanelVisible: (visible: boolean) => void;
  togglePanelVisible: () => void;
  /**
   * One-shot maximize request (LOOA-2181): deep links with `viewer=full` ask
   * the resizable panel host to open maximized. The request stays pending
   * until the host consumes it (the panel may not be mounted yet when the
   * deep link routes), so consumers must clear it after acting.
   */
  panelMaximizeRequested: boolean;
  requestPanelMaximize: () => void;
  clearPanelMaximizeRequest: () => void;
}

const PanelContext = createContext<PanelContextValue | null>(null);

function readPreference(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw === null ? true : raw === "true";
  } catch {
    return true;
  }
}

function writePreference(visible: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, String(visible));
  } catch {
    // Ignore storage failures.
  }
}

export function PanelProvider({ children }: { children: ReactNode }) {
  const [panelContent, setPanelContent] = useState<ReactNode | null>(null);
  const [panelOptions, setPanelOptions] = useState<PanelOptions>();
  const [panelVisible, setPanelVisibleState] = useState(readPreference);
  const [panelMaximizeRequested, setPanelMaximizeRequested] = useState(false);

  const requestPanelMaximize = useCallback(() => {
    setPanelMaximizeRequested(true);
  }, []);

  const clearPanelMaximizeRequest = useCallback(() => {
    setPanelMaximizeRequested(false);
  }, []);

  const openPanel = useCallback((content: ReactNode, options?: PanelOptions) => {
    setPanelContent(content);
    setPanelOptions(options);
  }, []);

  const closePanel = useCallback(() => {
    setPanelContent(null);
    setPanelOptions(undefined);
  }, []);

  const setPanelVisible = useCallback((visible: boolean) => {
    setPanelVisibleState(visible);
    writePreference(visible);
  }, []);

  const dismissPanel = useCallback(() => {
    if (panelOptions?.onDismiss) panelOptions.onDismiss();
    else setPanelVisible(false);
  }, [panelOptions, setPanelVisible]);

  const togglePanelVisible = useCallback(() => {
    setPanelVisibleState((prev) => {
      const next = !prev;
      writePreference(next);
      return next;
    });
  }, []);

  return (
    <PanelContext.Provider
      value={{
        panelContent,
        panelContentMode: panelOptions?.contentMode ?? "padded",
        panelRevealed: panelOptions?.reveal ?? false,
        dismissPanel,
        panelVisible,
        openPanel,
        closePanel,
        setPanelVisible,
        togglePanelVisible,
        panelMaximizeRequested,
        requestPanelMaximize,
        clearPanelMaximizeRequest,
      }}
    >
      {children}
    </PanelContext.Provider>
  );
}

export function usePanel() {
  const ctx = useContext(PanelContext);
  if (!ctx) {
    throw new Error("usePanel must be used within PanelProvider");
  }
  return ctx;
}
