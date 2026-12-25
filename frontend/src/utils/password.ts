/** Cuenta como el servidor: un emoji es un carácter, aunque `length` lo cuente como dos. */
export const hasMinLength = (password: string) => [...password].length >= 8;
