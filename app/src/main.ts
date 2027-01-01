import { mount } from 'svelte';
import './app.css';

// Development only: ?stub runs the app against a fake backend (src/dev/stub.ts)
if (import.meta.env.DEV && new URLSearchParams(location.search).has('stub')) (await import('./dev/stub')).install();

const { default: App } = await import('./App.svelte');
mount(App, { target: document.getElementById('app')! });

// Lets the phone install the app and open it offline (public/sw.js). Not in development, where it would get in the way.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {});
}
