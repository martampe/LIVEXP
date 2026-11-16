const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const NAME_MAX = 100;
export const EMAIL_MAX = 254;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX_BYTES = 72; // bcrypt ignora todo lo que pase de 72 bytes

const asString = (v) => (typeof v === 'string' ? v : '');

export const normalizeEmail = (email) => asString(email).trim().toLowerCase();

export function validateRegister(body = {}) {
  const name = asString(body.name).trim();
  const email = normalizeEmail(body.email);
  const password = asString(body.password);
  const errors = [];

  if (!name) errors.push('Name is required');
  else if (name.length > NAME_MAX) errors.push(`Name cannot exceed ${NAME_MAX} characters`);

  if (!email) errors.push('Email is required');
  else if (email.length > EMAIL_MAX || !EMAIL_REGEX.test(email)) errors.push('Please enter a valid email');

  const pwError = passwordError(password);
  if (pwError) errors.push(pwError);

  return { errors, value: { name, email, password } };
}

export function validateLogin(body = {}) {
  const email = normalizeEmail(body.email);
  const password = asString(body.password);
  // "Remember me": solo cuenta si llega exactamente true.
  const remember = body.remember === true;
  const errors = [];
  if (!email || !password) errors.push('Please enter your email and password');
  return { errors, value: { email, password, remember } };
}

// Misma regla de contraseña en el registro y al restablecerla.
function passwordError(password) {
  if (!password) return 'Password is required';
  if (password.length < PASSWORD_MIN) return `Password must be at least ${PASSWORD_MIN} characters`;
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) return 'Password is too long';
  return null;
}

export function validateForgotPassword(body = {}) {
  const email = normalizeEmail(body.email);
  const errors = [];
  if (!email || email.length > EMAIL_MAX || !EMAIL_REGEX.test(email)) errors.push('Please enter a valid email');
  return { errors, value: { email } };
}

// El token del enlace son 32 bytes en hexadecimal (64 caracteres).
const RESET_TOKEN_REGEX = /^[0-9a-f]{64}$/;

export function validateResetPassword(body = {}) {
  const token = asString(body.token).trim();
  const password = asString(body.password);
  const errors = [];
  if (!RESET_TOKEN_REGEX.test(token)) errors.push('This reset link is invalid or has expired');
  else {
    const error = passwordError(password);
    if (error) errors.push(error);
  }
  return { errors, value: { token, password } };
}
