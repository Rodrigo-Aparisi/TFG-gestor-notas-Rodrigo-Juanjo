/**
 * Date formatting utilities for the application
 * Provides consistent date formatting across all components
 */

/**
 * Formats a date string to a human-readable format in Spanish
 * @param dateString - ISO date string to format
 * @returns Formatted date string (e.g., "21 de enero de 2026, 14:30")
 */
export const formatDate = (dateString: string): string => {
  if (!dateString) return '';

  const date = new Date(dateString);

  // Verify valid date
  if (isNaN(date.getTime())) return '';

  // Spanish locale options
  const options: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  };

  return date.toLocaleDateString('es-ES', options);
};

/**
 * Returns a relative time string (e.g., "hace 5 minutos", "hace 2 horas")
 * Falls back to full date for older dates (30+ days)
 * @param dateString - ISO date string to format
 * @returns Relative time string in Spanish
 */
export const getTimeAgo = (dateString: string): string => {
  if (!dateString) return '';

  const date = new Date(dateString);

  // Verify valid date
  if (isNaN(date.getTime())) return '';

  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSec = Math.round(diffMs / 1000);
  const diffMin = Math.round(diffSec / 60);
  const diffHour = Math.round(diffMin / 60);
  const diffDay = Math.round(diffHour / 24);

  if (diffSec < 60) {
    return 'hace un momento';
  } else if (diffMin < 60) {
    return `hace ${diffMin} minuto${diffMin === 1 ? '' : 's'}`;
  } else if (diffHour < 24) {
    return `hace ${diffHour} hora${diffHour === 1 ? '' : 's'}`;
  } else if (diffDay < 30) {
    return `hace ${diffDay} día${diffDay === 1 ? '' : 's'}`;
  } else {
    // For older dates, show full date
    return formatDate(dateString);
  }
};
