/**
 * Controls whether the browser-style unsaved-export warning should intercept navigation.
 * During a native Electron OTA, the app must be allowed to reload or close: the update
 * writes only to an isolated staging directory and swaps the verified bundle atomically;
 * user records remain in the separate local data store.
 */
export interface BeforeUnloadGuardInput {
  platform: string;
  updateInProgress: boolean;
  sessionActive: boolean;
  loading: boolean;
  warningEnabled: boolean;
  hasUnexportedChanges: boolean;
  hasUnsavedChanges: boolean;
}

export function shouldInstallBeforeUnloadGuard(input: BeforeUnloadGuardInput): boolean {
  if (input.platform === 'electron' && input.updateInProgress) {
    return false;
  }

  return (
    input.sessionActive &&
    !input.loading &&
    input.warningEnabled &&
    (input.hasUnexportedChanges || input.hasUnsavedChanges)
  );
}
