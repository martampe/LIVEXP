import { loginUser } from '../service/api.js';
import { navigate } from '../router.js';

// Mensaje en el formulario de login desde otras vistas (p. ej. tras cambiar la contraseña).
export function showLoginMessage(text, type = 'error') {
  const messageEl = document.getElementById('login-message');
  if (!messageEl) return;
  messageEl.textContent = text;
  messageEl.className = `form__message form__message--${type}`;
}

export function setupLoginForm() {
  const loginForm = document.getElementById('login-form');
  if (!loginForm) return;

  const submitBtn = loginForm.querySelector('button[type="submit"]');

  const showMessage = showLoginMessage; // el formulario usa el mismo <p> de mensajes

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault(); // Evita recargar la página

    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const remember = loginForm.elements.remember.checked;

    if (!email || !password) {
      showMessage('Please enter your email and password');
      return;
    }

    showMessage('');
    submitBtn.disabled = true;
    try {
      await loginUser(email, password, remember);
      loginForm.reset();
      navigate('map');
    } catch (error) {
      showMessage(error.message);
    } finally {
      submitBtn.disabled = false;
    }
  });
}
