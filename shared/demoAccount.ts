/**
 * The sample trader's demo account. The number and PIN are shown on the sign
 * in screen on purpose: they are not a secret, so a judge signs in with one
 * tap. The server keeps only a hash of the PIN (server/auth.ts).
 */
export const DEMO_ACCOUNT = {
  id: "demo-shop",
  name: "Mai Tendai",
  shop: "Mai Tendai's Tuckshop (sample)",
  phone: "0771 234 567",
  pin: "2468",
} as const;
