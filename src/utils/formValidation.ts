export interface FieldValidation {
  valid: boolean;
  error: string | null;
  showSuccess: boolean;
  showError: boolean;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_CHAR_REGEX = /^\+?[0-9\s\-().]{7,22}$/;
const URL_REGEX = /^https?:\/\/[^\s/$.?#].[^\s]*$/i;
const COUPON_REGEX = /^[A-Z0-9_-]{3,40}$/;
const SELLER_CODE_REGEX = /^SLR-[A-Z0-9]{4,20}$/;
const UID_REGEX = /^[a-zA-Z0-9_-]{4,128}$/;
const ISO_CODE_REGEX = /^[A-Z]{2,10}$/;
const CURRENCY_CODE_REGEX = /^[A-Z]{3,6}$/;

export function validateRequiredText(
  value: string,
  label: string,
  minLen = 2,
  maxLen = 200
): FieldValidation {
  const trimmed = value.trim();
  if (!trimmed) {
    return {
      valid: false,
      error: `${label} is required.`,
      showSuccess: false,
      showError: true,
    };
  }
  if (trimmed.length < minLen) {
    return {
      valid: false,
      error: `${label} must be at least ${minLen} characters.`,
      showSuccess: false,
      showError: true,
    };
  }
  if (trimmed.length > maxLen) {
    return {
      valid: false,
      error: `${label} must be ${maxLen} characters or less.`,
      showSuccess: false,
      showError: true,
    };
  }
  return { valid: true, error: null, showSuccess: true, showError: false };
}

export function validateOptionalText(
  value: string,
  label: string,
  maxLen = 300,
  minLenIfEntered = 1
): FieldValidation {
  const trimmed = value.trim();
  if (!trimmed) {
    return { valid: true, error: null, showSuccess: false, showError: false };
  }
  if (trimmed.length < minLenIfEntered) {
    return {
      valid: false,
      error: `${label} must be at least ${minLenIfEntered} characters.`,
      showSuccess: false,
      showError: true,
    };
  }
  if (trimmed.length > maxLen) {
    return {
      valid: false,
      error: `${label} must be ${maxLen} characters or less.`,
      showSuccess: false,
      showError: true,
    };
  }
  return { valid: true, error: null, showSuccess: true, showError: false };
}

export function validateEmail(value: string, required = true, label = 'Email address'): FieldValidation {
  const trimmed = value.trim();
  if (!trimmed) {
    if (!required) {
      return { valid: true, error: null, showSuccess: false, showError: false };
    }
    return {
      valid: false,
      error: `${label} is required.`,
      showSuccess: false,
      showError: true,
    };
  }
  if (trimmed.length > 200 || !EMAIL_REGEX.test(trimmed)) {
    return {
      valid: false,
      error: 'Enter a valid email address (e.g. name@domain.com).',
      showSuccess: false,
      showError: true,
    };
  }
  return { valid: true, error: null, showSuccess: true, showError: false };
}

export function validatePhone(value: string, required = true, label = 'Mobile number'): FieldValidation {
  const trimmed = value.trim();
  if (!trimmed) {
    if (!required) {
      return { valid: true, error: null, showSuccess: false, showError: false };
    }
    return {
      valid: false,
      error: `${label} is required.`,
      showSuccess: false,
      showError: true,
    };
  }
  const digitCount = trimmed.replace(/\D/g, '').length;
  if (!PHONE_CHAR_REGEX.test(trimmed) || digitCount < 7 || digitCount > 15) {
    return {
      valid: false,
      error: 'Enter a valid mobile number with 7–15 digits (e.g. +1 555 010 9988).',
      showSuccess: false,
      showError: true,
    };
  }
  return { valid: true, error: null, showSuccess: true, showError: false };
}

export function validateWebsiteUrl(value: string, required = false): FieldValidation {
  const trimmed = value.trim();
  if (!trimmed) {
    if (!required) {
      return { valid: true, error: null, showSuccess: false, showError: false };
    }
    return { valid: false, error: 'Website URL is required.', showSuccess: false, showError: true };
  }
  if (trimmed.length > 300 || !URL_REGEX.test(trimmed)) {
    return {
      valid: false,
      error: 'Enter a valid URL starting with https:// or http://.',
      showSuccess: false,
      showError: true,
    };
  }
  return { valid: true, error: null, showSuccess: true, showError: false };
}

export function validatePriceValue(value: number, label = 'Ticket price', max = 1000000): FieldValidation {
  if (!Number.isFinite(value)) {
    return {
      valid: false,
      error: `${label} is required.`,
      showSuccess: false,
      showError: true,
    };
  }
  if (value < 0) {
    return {
      valid: false,
      error: `${label} cannot be negative.`,
      showSuccess: false,
      showError: true,
    };
  }
  if (value > max) {
    return {
      valid: false,
      error: `${label} cannot exceed $${max.toLocaleString()}.`,
      showSuccess: false,
      showError: true,
    };
  }
  return { valid: true, error: null, showSuccess: true, showError: false };
}

export function validateQuantityValue(
  value: number,
  min = 1,
  max = 1000000,
  label = 'Ticket quantity'
): FieldValidation {
  if (!Number.isFinite(value)) {
    return {
      valid: false,
      error: `${label} is required.`,
      showSuccess: false,
      showError: true,
    };
  }
  if (!Number.isInteger(value)) {
    return {
      valid: false,
      error: `${label} must be a whole number.`,
      showSuccess: false,
      showError: true,
    };
  }
  if (value < min) {
    return {
      valid: false,
      error: `${label} must be at least ${min.toLocaleString()}.`,
      showSuccess: false,
      showError: true,
    };
  }
  if (value > max) {
    return {
      valid: false,
      error: `${label} cannot exceed ${max.toLocaleString()}.`,
      showSuccess: false,
      showError: true,
    };
  }
  return { valid: true, error: null, showSuccess: true, showError: false };
}

export function validateNumberRange(
  value: number,
  min: number,
  max: number,
  label: string,
  mustBePositive = false
): FieldValidation {
  if (!Number.isFinite(value)) {
    return {
      valid: false,
      error: `${label} is required.`,
      showSuccess: false,
      showError: true,
    };
  }
  if (mustBePositive ? value <= min : value < min) {
    return {
      valid: false,
      error: mustBePositive ? `${label} must be greater than ${min}.` : `${label} must be at least ${min}.`,
      showSuccess: false,
      showError: true,
    };
  }
  if (value > max) {
    return {
      valid: false,
      error: `${label} cannot exceed ${max}.`,
      showSuccess: false,
      showError: true,
    };
  }
  return { valid: true, error: null, showSuccess: true, showError: false };
}

export function validateRequiredDate(value: string, label: string): FieldValidation {
  if (!value.trim()) {
    return {
      valid: false,
      error: `${label} is required.`,
      showSuccess: false,
      showError: true,
    };
  }
  return { valid: true, error: null, showSuccess: true, showError: false };
}

export function validateSaleEndDate(startDate: string, endDate: string): FieldValidation {
  if (!endDate.trim()) {
    return {
      valid: false,
      error: 'Sale end date is required.',
      showSuccess: false,
      showError: true,
    };
  }
  if (startDate && endDate < startDate) {
    return {
      valid: false,
      error: 'Sale end date cannot be earlier than sale start date.',
      showSuccess: false,
      showError: true,
    };
  }
  return { valid: true, error: null, showSuccess: true, showError: false };
}

export function validateCouponCodeInput(value: string, required = false): FieldValidation {
  const trimmed = value.trim().toUpperCase();
  if (!trimmed) {
    if (!required) return { valid: true, error: null, showSuccess: false, showError: false };
    return { valid: false, error: 'Coupon code is required.', showSuccess: false, showError: true };
  }
  if (!COUPON_REGEX.test(trimmed)) {
    return {
      valid: false,
      error: 'Use 3–40 letters, numbers, hyphens, or underscores (e.g. PROMO25).',
      showSuccess: false,
      showError: true,
    };
  }
  return { valid: true, error: null, showSuccess: true, showError: false };
}

export function validateSellerCodeInput(value: string): FieldValidation {
  const trimmed = value.trim().toUpperCase();
  if (!trimmed) {
    return { valid: true, error: null, showSuccess: false, showError: false };
  }
  if (!SELLER_CODE_REGEX.test(trimmed)) {
    return {
      valid: false,
      error: 'Seller code must match SLR-XXXXX format.',
      showSuccess: false,
      showError: true,
    };
  }
  return { valid: true, error: null, showSuccess: true, showError: false };
}

export function validateOptionalUid(value: string): FieldValidation {
  const trimmed = value.trim();
  if (!trimmed) {
    return { valid: true, error: null, showSuccess: false, showError: false };
  }
  if (!UID_REGEX.test(trimmed)) {
    return {
      valid: false,
      error: 'UID must be 4–128 alphanumeric, hyphen, or underscore characters.',
      showSuccess: false,
      showError: true,
    };
  }
  return { valid: true, error: null, showSuccess: true, showError: false };
}

export function validatePatternCode(
  value: string,
  label: string,
  type: 'iso' | 'currency'
): FieldValidation {
  const trimmed = value.trim().toUpperCase();
  if (!trimmed) {
    return { valid: false, error: `${label} is required.`, showSuccess: false, showError: true };
  }
  const regex = type === 'iso' ? ISO_CODE_REGEX : CURRENCY_CODE_REGEX;
  if (!regex.test(trimmed)) {
    return {
      valid: false,
      error:
        type === 'iso'
          ? 'Enter a 2–10 letter country ISO code (e.g. US, GB, AE).'
          : 'Enter a 3–6 letter currency code (e.g. USD, EUR, PKR).',
      showSuccess: false,
      showError: true,
    };
  }
  return { valid: true, error: null, showSuccess: true, showError: false };
}
