// Punto de entrada de la SPA: prepara los formularios y el router.
import { setupLoginForm } from './components/auth.js';
import { setupRegisterForm } from './components/register.js';
import { startRouter } from './router.js';

setupLoginForm();
setupRegisterForm();
startRouter();
