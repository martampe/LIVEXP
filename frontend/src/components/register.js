import { registerUser } from '../service/api.js';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Misma validación que el backend, para avisar antes de enviar (el backend vuelve a validar).
function validate({ name, email, password }) {
  if (!name) return { field: 'name', message: 'Name is required' };
  if (!EMAIL_REGEX.test(email)) return { field: 'email', message: 'Please enter a valid email' };
  if (password.length < 8) return { field: 'password', message: 'Password must be at least 8 characters' };
  return null;
}

export function setupRegisterForm() {
  const form = document.getElementById('register-form');
  if (!form) return;

  const messageEl = document.getElementById('register-message');
  const submitBtn = form.querySelector('button[type="submit"]');
  const inputs = {
    name: document.getElementById('register-name'),
    email: document.getElementById('register-email'),
    password: document.getElementById('register-password'),
  };

  const showMessage = (text, type = 'error') => {
    messageEl.textContent = text;
    messageEl.className = `form__message form__message--${type}`;
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault(); // Evita recargar la página

    Object.values(inputs).forEach((input) => input.removeAttribute('aria-invalid'));
    showMessage('');

    const values = {
      name: inputs.name.value.trim(),
      email: inputs.email.value.trim(),
      password: inputs.password.value,
    };

    const error = validate(values);
    if (error) {
      inputs[error.field].setAttribute('aria-invalid', 'true');
      inputs[error.field].focus();
      showMessage(error.message);
      return;
    }

    submitBtn.disabled = true;
    try {
      const { user } = await registerUser(values.name, values.email, values.password);
      // Ya hay sesión iniciada (token guardado). Cuando exista la pantalla del mapa, redirigiremos allí.
      showMessage(`Welcome, ${user.name}! Your account has been created.`, 'success');
      form.reset();
    } catch (err) {
      showMessage(err.message);
    } finally {
      submitBtn.disabled = false;
    }
  });
}
