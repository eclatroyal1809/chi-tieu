import React from 'react';
import ReactDOM from 'react-dom/client';
import 'react-datepicker/dist/react-datepicker.css';
import './index.css';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { registerSW } from 'virtual:pwa-register';

if (import.meta.env.DEV && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    registrations.forEach((registration) => {
      registration.unregister().catch(() => {});
    });
  }).catch(() => {});
}

// Register PWA Service Worker in production with non-blocking custom event
const updateSW = import.meta.env.PROD
  ? registerSW({
      onNeedRefresh() {
        window.dispatchEvent(new CustomEvent('pwa-update-available', { detail: { updateSW } }));
      },
      onOfflineReady() {
        console.log('Ứng dụng đã sẵn sàng để sử dụng ngoại tuyến');
      },
    })
  : undefined;

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);