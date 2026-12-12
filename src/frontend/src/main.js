// Punto de entrada de la SPA: prepara los formularios, el mapa y el router.
import { setupLoginForm } from './components/auth.js';
import { setupRegisterForm } from './components/register.js';
import { setupForgotPasswordForm, setupResetPasswordForm } from './components/password.js';
import { setupMapView } from './components/map.js';
import { setupLogoutButton } from './components/logout.js';
import { setupChat } from './components/chat.js';
import { startRouter } from './router.js';

setupLoginForm();
setupRegisterForm();
setupForgotPasswordForm();
setupResetPasswordForm();
setupMapView();
setupLogoutButton();
setupChat();
startRouter();
