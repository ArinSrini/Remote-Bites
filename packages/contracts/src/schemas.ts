import { z } from 'zod';

/** Request bodies, validated on the API and reused for typing in the apps. */

export const RequestOtpBody = z.object({
  email: z.string().trim().toLowerCase().email(),
  venueSlug: z.string().default('vit-chennai'),
  inviteCode: z.string().trim().optional(),
});
export type RequestOtpBody = z.infer<typeof RequestOtpBody>;

export const VerifyOtpBody = z.object({
  email: z.string().trim().toLowerCase().email(),
  code: z.string().regex(/^\d{6}$/),
  venueSlug: z.string().default('vit-chennai'),
  name: z.string().trim().min(1).max(60).optional(),
});
export type VerifyOtpBody = z.infer<typeof VerifyOtpBody>;

export const GoogleSignInBody = z.object({
  idToken: z.string().min(10),
  venueSlug: z.string().default('vit-chennai'),
});
export type GoogleSignInBody = z.infer<typeof GoogleSignInBody>;

export const RefreshBody = z.object({ refreshToken: z.string().min(10) });
export type RefreshBody = z.infer<typeof RefreshBody>;

export const UpdateProfileBody = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  homeNodeId: z.string().nullable().optional(),
});
export type UpdateProfileBody = z.infer<typeof UpdateProfileBody>;

export const AddToCartBody = z.object({
  itemId: z.string().uuid(),
  qty: z.number().int().min(1).max(10).default(1),
  optionIds: z.array(z.string()).max(12).default([]),
});
export type AddToCartBody = z.infer<typeof AddToCartBody>;

export const RemoveFromCartBody = z.object({
  holdId: z.string().nullable().optional(),
  itemId: z.string().uuid(),
  qty: z.number().int().min(1).max(10).default(1),
});
export type RemoveFromCartBody = z.infer<typeof RemoveFromCartBody>;

export const CheckoutBody = z.object({
  /** ISO start of a 10-minute slot, or null for as soon as possible. */
  pickupSlot: z.string().datetime().nullable().default(null),
  fromNodeId: z.string().nullable().default(null),
  note: z.string().max(140).optional(),
});
export type CheckoutBody = z.infer<typeof CheckoutBody>;

export const WaitlistBody = z.object({ itemId: z.string().uuid() });
export type WaitlistBody = z.infer<typeof WaitlistBody>;

export const AdvanceOrderBody = z.object({
  to: z.enum(['ACCEPTED', 'PREPARING', 'PACKED', 'READY', 'COLLECTED', 'REJECTED', 'CANCELLED', 'NOT_COLLECTED']),
  note: z.string().max(140).optional(),
});
export type AdvanceOrderBody = z.infer<typeof AdvanceOrderBody>;

export const VerifyPickupBody = z.union([
  z.object({ token: z.string().min(10) }),
  z.object({ orderCode: z.string().min(3), pickupCode: z.string().regex(/^\d{4}$/) }),
]);
export type VerifyPickupBody = z.infer<typeof VerifyPickupBody>;

export const RestockBody = z.object({
  itemId: z.string().uuid(),
  add: z.number().int().min(1).max(500),
});
export type RestockBody = z.infer<typeof RestockBody>;

export const SetStockBody = z.object({
  itemId: z.string().uuid(),
  total: z.number().int().min(0).max(5000),
});
export type SetStockBody = z.infer<typeof SetStockBody>;

export const PrintJobBody = z.object({
  fileName: z.string().min(1).max(120),
  pages: z.number().int().min(1).max(500),
  copies: z.number().int().min(1).max(20).default(1),
  color: z.boolean().default(false),
  duplex: z.boolean().default(true),
});
export type PrintJobBody = z.infer<typeof PrintJobBody>;
