const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const { getInterfaces, getDefaultGateway, scanNetwork } = require("./scanner.cjs");

const isDev = process.env.NODE_ENV === "development";

function createWindow() {
  const win = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 820,
    minHeight: 560,
    title: "AdAll NetScanner",
    backgroundColor: "#0b0f17",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (isDev) {
    win.loadURL("http://localhost:3000");
  } else {
    win.loadFile(path.join(__dirname, "..", "out", "index.html"));
  }
}

ipcMain.handle("network:get-interfaces", async () => {
  const interfaces = getInterfaces();
  const gateway = await getDefaultGateway();
  return { interfaces, gateway: gateway.ip };
});

ipcMain.handle("network:scan", async (_event, cidr) => {
  return scanNetwork(typeof cidr === "string" && cidr.trim() ? cidr.trim() : undefined);
});

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
