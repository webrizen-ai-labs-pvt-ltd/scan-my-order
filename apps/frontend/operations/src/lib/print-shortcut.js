/**
 * A Windows desktop shortcut (.bat) that opens Scan My Order in Chrome (or Edge) with silent printing:
 * every print goes straight to the default printer with no dialog. It uses its own browser profile,
 * so it works even when the normal browser is already open.
 */
export function downloadPrintShortcut(screen = 'counter') {
  const path = screen === 'kitchen' ? '/dashboard/kds' : '/dashboard/pos';
  const url = `${window.location.origin}${path}`;
  const label = screen === 'kitchen' ? 'Kitchen' : 'Counter';
  const bat = [
    '@echo off',
    'rem Scan My Order: opens with silent printing to the default printer',
    'set "APP="',
    'if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" set "APP=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined APP if exist "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" set "APP=%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined APP if exist "%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe" set "APP=%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined APP if exist "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" set "APP=%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"',
    'if not defined APP if exist "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" set "APP=%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"',
    'if not defined APP (',
    '  echo Google Chrome is not installed. Please install Chrome and try again.',
    '  pause',
    '  exit /b',
    ')',
    `start "" "%APP%" --kiosk-printing --user-data-dir="%LocalAppData%\\ScanMyOrder${label}" --no-first-run --start-maximized "${url}"`,
    '',
  ].join('\r\n');
  const blob = new Blob([bat], { type: 'application/octet-stream' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Scan My Order - ${label}.bat`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
