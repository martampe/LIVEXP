import { requestPasswordReset, resetPassword } from '../service/api.js';
import { navigate, routeParams } from '../router.js';
import { showLoginMessage } from './auth.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN = 8;

const messenger = (el) => (text, type = 'error') => {
  el.textContent = text;
  el.className = `form__message form__message--${type}`;
};

// Vista #/forgot: pide el email y el backend envía el enlace para restablecer la contraseña.
export function setupForgotPasswordForm() {
  const form = document.getElementById('forgot-form');
  if (!form) return;

  const emailInput = document.getElementById('forgot-email');
  const submitBtn = form.querySelector('button[type="submit"]');
  const showMessage = messenger(document.getElementById('forgot-message'));

  // Al entrar en la vista, el formulario empieza limpio.
  window.addEventListener('routechange', ({ detail }) => {
    if (detail.route !== 'forgot') return;
    form.reset();
    emailInput.removeAttribute('aria-invalid');
    showMessage('');
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    emailInput.removeAttribute('aria-invalid');

    const email = emailInput.value.trim();
    if (!EMAIL_REGEX.test(email)) {
      emailInput.setAttribute('aria-invalid', 'true');
      emailInput.focus();
      showMessage('Please enter a valid email');
      return;
    }

    showMessage('');
    submitBtn.disabled = true;
    try {
      const message = await requestPasswordReset(email);
      form.reset();
      showMessage(message, 'success');
    } catch (error) {
      showMessage(error.message);
    } finally {
      submitBtn.disabled = false;
    }
  });
}

// Vista #/reset?token=...: se llega desde el enlace del email y se elige la contraseña nueva.
export function setupResetPasswordForm() {
  const form = document.getElementById('reset-form');
  if (!form) return;

  const inputs = {
    password: document.getElementById('reset-password'),
    confirm: document.getElementById('reset-confirm'),
  };
  const submitBtn = form.querySelector('button[type="submit"]');
  const showMessage = messenger(document.getElementById('reset-message'));
  let token = '';

  window.addEventListener('routechange', ({ detail }) => {
    if (detail.route !== 'reset') return;
    token = routeParams().get('token') ?? '';
    form.reset();
    Object.values(inputs).forEach((input) => input.removeAttribute('aria-invalid'));
    if (token) {
      showMessage('');
      submitBtn.disabled = false;
    } else {
      showMessage('This reset link is invalid. Please request a new one.');
      submitBtn.disabled = true;
    }
  });

  const invalid = (field, message) => {
    inputs[field].setAttribute('aria-invalid', 'true');
    inputs[field].focus();
    showMessage(message);
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    Object.values(inputs).forEach((input) => input.removeAttribute('aria-invalid'));

    const password = inputs.password.value;
    if (password.length < PASSWORD_MIN) {
      invalid('password', `Password must be at least ${PASSWORD_MIN} characters`);
      return;
    }
    if (inputs.confirm.value !== password) {
      invalid('confirm', 'Passwords do not match');
      return;
    }

    showMessage('');
    submitBtn.disabled = true;
    try {
      const message = await resetPassword(token, password);
      form.reset();
      navigate('login'); // quita además el token de la URL
      showLoginMessage(message, 'success');
    } catch (error) {
      showMessage(error.message);
      submitBtn.disabled = false;
    }
  });
}
