/**
 * Centralized settings for the business management platform.
 */
export const PAYMENT_CONFIG = {
  PAYBILL: '222111',
  ACCOUNT_NO: '035',
  LOUNGE_ACCOUNT_NO: '038',
} as const;

export const BUSINESS_CONTACT = {
  PHONE: '0789622622',
} as const;

export function accountNumberForBusiness(type?: string): string {
  return type === 'LOUNGE' ? PAYMENT_CONFIG.LOUNGE_ACCOUNT_NO : PAYMENT_CONFIG.ACCOUNT_NO;
}

export const SYSTEM_CONFIG = {
  BUSINESS: {
    NAME: 'URBAN AUTO EXPRESS',
    LEGAL_NAME: 'URBAN AUTO EXPRESS LTD',
    VERSION: 'v2.8.0', 
    ENVIRONMENT: process.env.NODE_ENV || 'development',
    DOMAIN: 'urbanautoexpress.com',
  },
  PAYMENT: PAYMENT_CONFIG,
  THEME: {
    PRIMARY_COLOR: '25 100% 50%', 
    SECONDARY_COLOR: '0 0% 100%',
  },
  UI: {
    CURRENCY: 'KES',
    LOCALE: 'en-KE',
  },
  LOCATION: {
    WORKPLACE_LAT: -0.2875484,
    WORKPLACE_LNG: 36.1076805,
    NAME: 'NAKURU HQ',
  }
};

