import { loginUser } from '../services/api.js';

export function setupLoginForm() {
  const loginForm = document.getElementById('login-form');
  const errorMessageEl = document.getElementById('login-error');

  if (!loginForm) return;

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault(); // Evita recargar la página

    const email = document.getElementById('login-email').value;
    const password = document.getElementById('login-password').value;

    try {
      errorMessageEl.textContent = ''; // Limpiar errores previos

      const response = await loginUser(email, password);

      alert(`¡Bienvenido de nuevo, ${response.user.name || response.user.email}!`);

      // Cerrar modal y actualizar interfaz (mostrar foto de perfil / botón logout)
      document.getElementById('auth-modal').classList.add('hidden');
      window.location.reload();

    } catch (error) {
      errorMessageEl.textContent = error.message; // Mostrar mensaje de error en pantalla
    }
  });
}