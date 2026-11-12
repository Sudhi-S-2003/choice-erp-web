// The two books, as the staff call them. The codes are what X-Company-Id carries.
export const COMPANIES: Record<string, { name: string; short: string }> = {
  CTL: { name: 'Choice Trade Links', short: 'CTL' },
  FS: { name: 'Food Solutions', short: 'FS' },
};

export const companyName = (code: string) => COMPANIES[code]?.name ?? code;
