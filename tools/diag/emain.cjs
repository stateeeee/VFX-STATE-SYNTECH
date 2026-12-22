// mini Electron shell with the SAME switches as desktop/main.ts, opening one URL
const { app, BrowserWindow } = require('electron');
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.whenReady().then(() => {
  const w = new BrowserWindow({ width: 1440, height: 900, show: true, backgroundColor: '#000', webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false } });
  w.loadURL(process.env.SYN_URL || 'about:blank');
});
app.on('window-all-closed', () => app.quit());
