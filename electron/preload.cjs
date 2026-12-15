'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopBridge', {
  isDesktop: true,
  platform: process.platform,
  getStorageInfo: () => ipcRenderer.invoke('desktop:get-storage-info'),
  openStorageFolder: (subfolder) => ipcRenderer.invoke('desktop:open-folder', subfolder),
  openFolderPath: (folderPath) => ipcRenderer.invoke('desktop:open-folder-path', folderPath),
  pickBackupFolder: (defaultPath) => ipcRenderer.invoke('desktop:pick-backup-folder', { defaultPath }),
  testBackupFolder: (folderPath) => ipcRenderer.invoke('desktop:test-backup-folder', folderPath),
  saveFile: (payload) => ipcRenderer.invoke('desktop:save-file', payload),
  saveFileToFolder: (payload) => ipcRenderer.invoke('desktop:save-file-to-folder', payload),
  relocateStorage: (payload) => ipcRenderer.invoke('desktop:relocate-storage', payload),
  relaunchApp: () => ipcRenderer.invoke('desktop:relaunch'),
  quitApp: () => ipcRenderer.invoke('desktop:quit-app'),
  saveRollingBackup: (payload) => ipcRenderer.invoke('desktop:save-rolling-backup', payload),
  getRollingBackupStatus: () => ipcRenderer.invoke('desktop:get-rolling-backup-status'),
  appendLog: (level, message) => ipcRenderer.invoke('desktop:log', { level, message }),
  fetchJson: (url) => ipcRenderer.invoke('desktop:fetch-json', url),
  diagnoseNetwork: () => ipcRenderer.invoke('desktop:diagnose-network'),
  downloadAndRunInstaller: (payload) => ipcRenderer.invoke('desktop:download-and-run-installer', payload),
  verifyDownloadUrl: (url) => ipcRenderer.invoke('desktop:verify-download-url', url),
  openFile: (filePath) => ipcRenderer.invoke('desktop:open-file', filePath),
  showInFolder: (filePath) => ipcRenderer.invoke('desktop:show-in-folder', filePath),
  openExternal: (url) => ipcRenderer.invoke('desktop:open-external', url),
  getLocalVersionInfo: () => ipcRenderer.invoke('desktop:get-local-version-info'),
  applyBundleUpdate: (payload) => ipcRenderer.invoke('desktop:apply-bundle-update', payload),
  cancelBundleUpdate: () => ipcRenderer.invoke('desktop:cancel-bundle-update'),
  confirmOtaHealthy: () => ipcRenderer.invoke('desktop:confirm-ota-healthy'),
  onOtaProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('desktop:ota-progress', listener);
    return () => ipcRenderer.removeListener('desktop:ota-progress', listener);
  },
});
