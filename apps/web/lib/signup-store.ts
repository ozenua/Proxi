/** Holds the in-progress sign-up email in sessionStorage — never in the URL. */
const KEY = "proxi.signup";

export type SignupState = { email: string; expires_at: string; resend_available_at: string };

export const signupStore = {
  get(): SignupState | null {
    if (typeof window === "undefined") return null;
    try {
      return JSON.parse(sessionStorage.getItem(KEY) ?? "null");
    } catch {
      return null;
    }
  },
  set(state: SignupState) {
    sessionStorage.setItem(KEY, JSON.stringify(state));
  },
  clear() {
    sessionStorage.removeItem(KEY);
  },
};
