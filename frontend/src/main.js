// Punto de entrada de la SPA: prepara los formularios, el mapa y el router.
import { setupLoginForm } from './components/auth.js';
import { setupRegisterForm } from './components/register.js';
import { setupMapView } from './components/map.js';
import { setupLogoutButton } from './components/logout.js';
import { startRouter } from './router.js';

setupLoginForm();
setupRegisterForm();
setupMapView();
setupLogoutButton();
startRouter();
