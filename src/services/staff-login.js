const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const validateStaffLogin = (email, password) => {
  const errors = {};

  if (typeof email !== 'string' || !email.trim()) {
    errors.email = 'Please enter your email.';
  } else if (!EMAIL_PATTERN.test(email.trim())) {
    errors.email = 'Please enter a valid email address.';
  }

  if (typeof password !== 'string' || !password) {
    errors.password = 'Please enter your password.';
  }

  return errors;
};

export const getStaffLoginErrorMessage = (error) => {
  if (error?.status === 401) {
    return 'Invalid email or password.';
  }

  if (!error?.status && error?.name === 'TypeError') {
    return 'Unable to connect to the server. Check your connection and try again.';
  }

  if (error?.name === 'SyntaxError') {
    return 'The server returned an invalid response. Please try again.';
  }

  if (typeof error?.message === 'string' && error.message.trim()) {
    return error.message;
  }

  return 'Unable to sign in right now. Please try again.';
};
