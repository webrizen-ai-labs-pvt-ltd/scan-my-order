// Words, facts and pictures of the Windows app's page. Version, size and what's new come from the server.
export const windowsApp = {
  line: 'Restaurant billing that works without internet. Bills, kitchen tickets and reports run on your own PC, so the counter keeps going when the line drops.',
  pictures: [
    { src: '/windows-app/counter.webp', alt: 'The counter with dishes and a new bill', caption: 'Take an order at the counter' },
    { src: '/windows-app/sales.webp', alt: 'Sales of the day by hour, payment and order type', caption: 'Sales, GST and how it was paid' },
    { src: '/windows-app/kitchen.webp', alt: 'Kitchen screen with orders to cook', caption: 'The kitchen sees every order at once' },
    { src: '/windows-app/active.webp', alt: 'List of orders with their status', caption: 'Every order, from placed to paid' },
    { src: '/windows-app/this-pc.webp', alt: 'Settings to start with Windows and to shut down', caption: 'You decide when it runs' },
  ],
  points: [
    { title: 'Works without internet', body: 'Bills, kitchen tickets and reports run on your PC. The app needs to go online once a month to check its licence.' },
    { title: 'Guests order on mobile data', body: 'They scan the table code as usual. This part needs your PC to be online.' },
    { title: 'Your data stays with you', body: 'Orders and reports are kept on your PC, with encrypted backups. You can add a copy on a USB drive.' },
    { title: 'Phones and tablets join in', body: 'Waiters and the kitchen use the browser on their own devices, on your Wi-Fi. Scan a code to connect one.' },
    { title: 'Finds and fixes problems', body: 'Run Doctor when something is off. It checks the printer, network, disk and backups, and fixes what it can.' },
    { title: 'Off means off', body: 'Shut Down closes everything, the database too. It starts with Windows only if you ask for it.' },
  ],
  steps: [
    'Sign in above with the owner’s account and press Install.',
    'Open the downloaded file. If Windows shows a blue “Windows protected your PC” window, press More info, then Run anyway. Do this only for a file you downloaded from this page.',
    'Press Yes when Windows asks for permission. The database and everything else is set up for you.',
    'Come back here, press Show my licence code, and type the code in the app.',
  ],
  facts: [
    ['Works on', 'Windows 10 and 11, 64-bit'],
    ['Memory', '8 GB recommended'],
    ['Free space', '5 GB'],
    ['Licence', 'One PC, one store'],
    ['Orders', 'Kept on this PC, separate from the online version'],
    ['Price', 'Included with paid plans'],
    ['Made by', 'Webrizen AI Labs Pvt Ltd'],
  ],
};
