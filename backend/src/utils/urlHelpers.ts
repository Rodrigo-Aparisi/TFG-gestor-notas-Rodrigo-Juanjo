/**
 * URL Helper Utilities
 *
 * Centralized URL building functions to eliminate duplication
 * and ensure consistency across the application
 */

/**
 * Default fallback URL for development
 */
const DEFAULT_API_URL = 'http://localhost:3001';

/**
 * Gets the base server URL (without /api suffix)
 * Used for serving static files, images, etc.
 * @returns Base server URL (e.g., "http://localhost:3001")
 */
export function getBaseServerUrl(): string {
  const apiUrl = process.env.API_URL || DEFAULT_API_URL;
  return apiUrl.replace('/api', '');
}

/**
 * Gets the frontend application URL
 * @returns Frontend URL (e.g., "http://localhost:3000")
 */
export function getAppUrl(): string {
  return process.env.APP_URL || 'http://localhost:3000';
}

/**
 * Builds a full URL for a profile image
 * @param relativePath - Relative path like "/profile-images/photo.jpg"
 * @returns Full URL (e.g., "http://localhost:3001/profile-images/photo.jpg")
 */
export function getProfileImageUrl(relativePath: string | null | undefined): string | null {
  if (!relativePath) {
    return null;
  }

  const baseUrl = getBaseServerUrl();
  // Handle both "/profile-images/..." and "profile-images/..." formats
  const cleanPath = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;
  return `${baseUrl}${cleanPath}`;
}

/**
 * Builds a password reset link
 * @param resetToken - Password reset token
 * @returns Full reset URL for the frontend
 */
export function getPasswordResetUrl(resetToken: string): string {
  const link = new URL('/reset-password', getAppUrl());
  link.hash = new URLSearchParams({ token: resetToken }).toString();
  return link.toString();
}
