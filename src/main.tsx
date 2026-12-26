import { liveConfigurationInvalid } from './lib/supabase';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (import.meta.env.DEV && 'serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker
    .getRegistrations()
    .then(async (registrations) => {
      const unregistered = await Promise.all(registrations.map((r) => r.unregister()));
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if (hadController && unregistered.some(Boolean)) {
        window.location.reload();
      }
    })
    .catch(() => {
      // Ignore cleanup errors in restricted iframe contexts
    });
}

createRoot(document.getElementById('root')!).render(liveConfigurationInvalid ? <main className="min-h-screen grid place-items-center bg-[#F7F6F1] p-6"><div role="alert" className="max-w-md rounded-xl bg-white p-6 text-[#0F294A]"><h1 className="text-xl font-semibold">School system temporarily unavailable</h1><p className="mt-2">Production database configuration is incomplete. Contact school administration. Demo access is disabled.</p></div></main> : <App />);
