import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { initAppUpdater } from './utils/appUpdater';
import '@fontsource/vazirmatn/400.css';
import '@fontsource/vazirmatn/600.css';
import '@fontsource/vazirmatn/700.css';
import './index.css';

initAppUpdater();

createRoot(document.getElementById('root')!).render(<App />);
