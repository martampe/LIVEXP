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

  if (!password) errors.push('Password is required');
  else if (password.length < PASSWORD_MIN) errors.push(`Password must be at least ${PASSWORD_MIN} characters`);
  else if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) errors.push('Password is too long');

  return { errors, value: { name, email, password } };
}

export function validateLogin(body = {}) {
  const email = normalizeEmail(body.email);
  const password = asString(body.password);
  const errors = [];
  if (!email || !password) errors.push('Please enter your email and password');
  return { errors, value: { email, password } };
}
