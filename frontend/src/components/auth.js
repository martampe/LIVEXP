import { loginUser } from '../service/api.js';
import { navigate } from '../router.js';

export function setupLoginForm() {
  const loginForm = document.getElementById('login-form');
  if (!loginForm) return;

  const messageEl = document.getElementById('login-message');
  const submitBtn = loginForm.querySelector('button[type="submit"]');

  const showMessage = (text, type = 'error') => {
    messageEl.textContent = text;
    messageEl.className = `form__message form__message--${type}`;
  };

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault(); // Evita recargar la página

    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;

    if (!email || !password) {
      showMessage('Please enter your email and password');
      return;
    }

    showMessage('');
    submitBtn.disabled = true;
    try {
      await loginUser(email, password);
      loginForm.reset();
      navigate('map');
    } catch (error) {
      showMessage(error.message);
    } finally {
      submitBtn.disabled = false;
    }
  });
}
