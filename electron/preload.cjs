const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("networkAPI", {
  isElectron: true,
  getInterfaces: () => ipcRenderer.invoke("network:get-interfaces"),
  scanNetwork: (cidr) => ipcRenderer.invoke("network:scan", cidr),
});
