# Third-party code

Kept here (not loaded from a CDN) so sign-in, the QR labels and the scanner never depend on an
outside service, and the QR parts work offline.

- `qrcode.js` - QR Code Generator for JavaScript 2.0.4, (c) 2009 Kazuhiko Arase, MIT licence
  (https://github.com/kazuhikoarase/qrcode-generator). Makes the QR codes on labels and plates.
- `jsQR.js` - jsQR 1.4.0, (c) Cosmo Wolfe, Apache License 2.0 (https://github.com/cozmo/jsQR).
  Reads QR codes from the camera where the browser has no built-in BarcodeDetector (e.g. iPhone).
  Loaded only when needed.
- `msal-browser-3.28.1/` - MSAL Browser 3.28.1, (c) Microsoft Corporation, MIT licence
  (npm package `@azure/msal-browser`). Microsoft sign-in.

"QR Code" is a registered trademark of DENSO WAVE INCORPORATED.
