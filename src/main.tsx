import { createRoot } from 'react-dom/client';
import { App } from './App';
// The plugins of Bento: each tab is one (lib/plugins.tsx). They are listed before the page is drawn.
import './plugins';
import { keepPage } from './lib/kept';
import { closeWindow, leaveMoved, onCloseIs } from './lib/desktop';
import { initHosting } from './lib/hosting';
import { initLook } from './lib/look';
import { onLost } from './lib/outbox';
import { toast } from './lib/signal';
import { splashDone, splashStep } from './lib/splash';
import { closing, initTabs, leaveIs } from './lib/tabs';
import { initTips } from './lib/tips';
import { initWidget } from './lib/widget';
import './styles/app.css';
import './styles/motion.css';

initLook();
initTips();
initWidget();
onCloseIs(closing);
leaveIs((moved) => (moved ? leaveMoved() : closeWindow()));
initTabs();
initHosting();
onLost((why) => toast(`A change could not be saved: ${why}.`, true));
splashStep(60, ['Starting Bento…', 'Checking your sign-in…', 'Fetching your tags…'], 78);
// Whatever happens, the loading screen does not stay for ever.
window.setTimeout(splashDone, 12000);
createRoot(document.getElementById('root')!).render(<App />);
keepPage();
