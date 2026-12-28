import { z } from 'zod';
import { DEFAULT_ELECTION_TIMEZONE, isValidTimeZone } from './timezone';

const isoDate = z
  .string({ error: (issue) => issue.input === undefined ? 'Date is required.' : undefined })
  .datetime({ offset: true, message: 'Invalid date.' })
  .transform((s) => new Date(s));

export const dateSchema = isoDate;

const optText =(max: number) => z.string().trim().max(max).optional();

export const electionSchema = z
  .object({
    title: z.string().trim().min(3, 'Title must be at least 3 characters.').max(200),
    description: optText(5000),
    type: z.enum(['candidate', 'poll']),
    requireImages: z.boolean(),
    opensAt: isoDate,
    closesAt: isoDate,
    timezone: z.string().min(1).max(100).refine(isValidTimeZone, 'Choose a valid timezone.').default(DEFAULT_ELECTION_TIMEZONE),
    nominationsEnabled: z.boolean(),
    nominationsCloseAt: isoDate.optional(),
    nomineeContactRequirement: z.enum(['email', 'phone', 'either']),
    nominationPositions: z.array(z.string().trim().min(1).max(100)).max(30),
    positionSeats: z.record(z.string().min(1).max(100), z.number().int().min(1).max(100)).default({}),
    requirePurchaseEvidence: z.boolean(),
    nominationInstructions: optText(2000),
    nominationMode: z.enum(['self', 'member']),
    minNominators: z.number().int().min(1).max(10),
    maxNominators: z.number().int().min(1).max(10),
    consentHours: z.number().int().min(1).max(720),
    maxOptionSuggestions: z.number().int().min(1).max(50),
    liveResults: z.boolean().optional(),
  })
  .strict()
  .refine((v) => v.closesAt > v.opensAt, { message: 'Closing time must be after the opening time.', path: ['closesAt'] })
  .refine((v) => Object.keys(v.positionSeats).every((position) => v.nominationPositions.includes(position)), { message: 'Seat counts must match the selected positions.', path: ['positionSeats'] })
  .refine((v) => v.minNominators <= v.maxNominators, {
    message: 'Minimum nominators cannot exceed the maximum.',
    path: ['minNominators'],
  });

export const optionSchema = z
  .object({
    label: z.string().trim().min(1, 'Name / label is required.').max(200),
    description: optText(1000),
    position: optText(100),
    candidateEmail: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().trim().toLowerCase().email().max(254).optional()),
    imageUrl: z.string().url().max(1000).optional(),
    imagePath: z.string().max(500).optional(),
  })
  .strict()
  .refine((v) => !!v.imageUrl === !!v.imagePath, { message: 'Invalid image.' });

export const voterSchema = z
  .object({
    email: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().trim().toLowerCase().email('Enter a valid email.').max(254).optional()),
    phone: optText(32),
    name: optText(200),
  })
  .strict()
  .refine((v) => !!v.email || !!v.phone, { message: 'Enter an email or a phone number.' });

export const adminCreateSchema = z
  .object({
    name: z.string().trim().min(2, 'Name is required.').max(100),
    email: z.string().trim().toLowerCase().email('Enter a valid email.').max(254),
  })
  .strict();

export const passwordSchema = z.string().min(6, 'Password must be at least 6 characters.').max(200, 'Password must not exceed 200 characters.')
  .regex(/^(?=.*[A-Za-z])(?=.*\d)(?=.*[^A-Za-z0-9\s])\S+$/, 'Password must include at least one letter, one number, and one symbol, with no spaces.');

export const choiceSchema = z.object({ position: z.string().max(200).nullable(), optionId: z.string().uuid().nullable() }).strict();

export const voteSchema = z
  .object({ token: z.string().min(20).max(100), choices: z.array(choiceSchema).min(1).max(3000) })
  .strict();

export const nominationSchema = z
  .object({
    electionId: z.string().uuid(),
    candidateType: z.enum(['legacy', 'member', 'external']).optional(),
    eligibilityAccepted: z.boolean().optional(),
    fullName: z.string().trim().min(2, 'Full name is required.').max(200),
    email: z.preprocess((value) => typeof value === 'string' && !value.trim() ? undefined : value,
      z.string().trim().toLowerCase().email('Enter a valid email.').max(254).optional()),
    phone: optText(40),
    position: optText(100),
    manifesto: optText(1500),
    photoUrl: z.string().url().max(1000),
    photoPath: z.string().max(500),
    receiptUrl: z.string().url().max(1000).optional(),
    receiptPath: z.string().max(500).optional(),
    receiptReference: optText(100),
  })
  .strict()
  .refine((v) => !!v.receiptUrl === !!v.receiptPath, { message: 'Invalid receipt upload.' });

export const otpRequestSchema = z
  .object({
    electionId: z.string().uuid(),
    email: z.string().trim().toLowerCase().email('Enter a valid email.').max(254),
  })
  .strict();

export const otpVerifySchema = otpRequestSchema
  .extend({ code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code.') })
  .strict();

export const memberNominationSchema = z
  .object({
    electionId: z.string().uuid(),
    fullName: z.string().trim().min(2, 'The nominee\u2019s full name is required.').max(200),
    email: z.preprocess((value) => typeof value === 'string' && !value.trim() ? undefined : value,
      z.string().trim().toLowerCase().email('Enter a valid email for the nominee.').max(254).optional()),
    phone: optText(40),
    position: optText(100),
  })
  .strict()
  .refine((value) => Boolean(value.email || value.phone), {
    message: 'Enter at least one way to contact the nominee: email or phone.',
    path: ['email'],
  });

export const suggestionSchema = z
  .object({
    electionId: z.string().uuid(),
    title: z.string().trim().min(2, 'Give the suggestion a title.').max(200),
    description: optText(1000),
    imageUrl: z.string().url().max(1000).optional(),
    imagePath: z.string().max(500).optional(),
  })
  .strict()
  .refine((v) => !!v.imageUrl === !!v.imagePath, { message: 'Invalid image.' });

export const consentDecisionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('decline') }).strict(),
  z
    .object({
      action: z.literal('accept'),
      photoUrl: z.string().url().max(1000),
      photoPath: z.string().max(500),
      bio: optText(1500),
      candidateType: z.enum(['legacy', 'member', 'external']).optional(),
      eligibilityAccepted: z.boolean().optional(),
    })
    .strict(),
]);

export const membershipVerificationStartSchema = z.object({
  electionId: z.string().uuid(),
  participant: z.enum(['voter', 'nominator', 'contestant']),
  method: z.enum(['email', 'phone', 'membership_number']),
  credential: z.string().trim().min(1).max(254),
  contact: z.string().trim().max(254).optional(),
}).strict();

export const membershipVerificationCompleteSchema = membershipVerificationStartSchema.extend({
  phone: z.string().trim().max(40).optional(),
  code: z.string().trim().regex(/^\d{6}$/).optional(),
}).strict();

export type Choice = z.infer<typeof choiceSchema>;

// ---------- v3 shared claim link ----------
const token43 = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const claimStartSchema = z
  .object({
    token: token43,
    identifier: z.string().trim().min(3).max(254),
    action: z.enum(['options', 'send_otp']),
    channel: z.enum(['email', 'sms', 'whatsapp']).optional(),
  })
  .strict();
export const claimVerifySchema = z
  .object({ token: token43, identifier: z.string().trim().min(3).max(254), method: z.enum(['otp', 'code']), code: z.string().trim().min(4).max(32) })
  .strict();
export const voterPinSetupSchema = z.object({
  mode: z.literal('otp').optional(),
  intent: z.enum(['setup', 'change']).default('setup'),
  token: token43,
  identifier: z.string().trim().min(3).max(254),
  otp: z.string().trim().regex(/^\d{6}$/),
  pin: z.string().trim().regex(/^[A-Za-z0-9]{4,8}$/),
}).strict();
export const membershipVoterPinSetupSchema = z.object({
  mode: z.literal('membership'),
  token: token43,
  pin: z.string().trim().regex(/^[A-Za-z0-9]{4,8}$/),
}).strict();
export const pinSetupCheckSchema = z.object({
  token: token43,
  identifier: z.string().trim().min(3).max(254),
  otp: z.string().trim().regex(/^\d{6}$/),
  intent: z.enum(['setup', 'change']).default('setup'),
}).strict();
export const pinSetupGrantSchema = z.object({
  mode: z.literal('grant'),
  token: token43,
  pin: z.string().trim().regex(/^[A-Za-z0-9]{4,8}$/),
}).strict();
export const claimCastSchema = z.object({ choices: voteSchema.shape.choices }).strict();
export const presenceSchema = z
  .object({ electionId: z.string().uuid(), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(100000) })
  .strict();
