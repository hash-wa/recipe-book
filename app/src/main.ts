import { mount } from 'svelte';
import './app.css';

// Development only: ?stub runs the app against a fake backend (src/dev/stub.ts)
if (import.meta.env.DEV && new URLSearchParams(location.search).has('stub')) (await import('./dev/stub')).install();

const { default: App } = await import('./App.svelte');
mount(App, { target: document.getElementById('app')! });
