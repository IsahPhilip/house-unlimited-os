import { operationsSchema } from '@house-unlimited/database';
import { z } from 'zod';

import { paginationSchema } from '../crm/crm.validation.js';

const { employeeStatus, paymentMethod, paymentStatus, projectStatus } =
  operationsSchema;

const search = z.string().trim().max(100).optional();
const note = z.string().trim().max(2000).nullish();

export const searchedPage = paginationSchema.extend({ q: search });

export const paymentQuery = searchedPage.extend({
  status: z.enum(paymentStatus.enumValues).optional(),
});

export const paymentInput = z.strictObject({
  reference: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .transform((value) => value.toUpperCase())
    .pipe(z.string().max(80)),
  payer: z.string().trim().min(1).max(160),
  amountNgn: z
    .string()
    .regex(/^\d{1,12}(?:\.\d{1,2})?$/)
    .refine((value) => Number(value) > 0, 'Enter an amount greater than zero'),
  method: z.enum(paymentMethod.enumValues),
  paidOn: z.iso.date(),
  notes: note,
});

export const paymentReview = z
  .strictObject({
    status: z.enum(['verified', 'rejected']),
    reviewNote: note,
  })
  .refine((value) => value.status !== 'rejected' || Boolean(value.reviewNote), {
    path: ['reviewNote'],
    message: 'Enter a reason for rejecting the payment',
  });

export const projectInput = z.strictObject({
  name: z.string().trim().min(1).max(160),
  location: z.string().trim().min(1).max(160),
  status: z.enum(projectStatus.enumValues),
  supervisorId: z.string().trim().min(1).max(200).nullable(),
});

export const siteReportInput = z.strictObject({
  reportOn: z.iso.date(),
  percentComplete: z.number().int().min(0).max(100),
  notes: z.string().trim().min(1).max(2000),
});

export const employeeQuery = searchedPage.extend({
  status: z.enum(employeeStatus.enumValues).optional(),
});

export const employeeInput = z.strictObject({
  employeeCode: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[A-Z0-9_-]+$/i)
    .transform((value) => value.toUpperCase()),
  fullName: z.string().trim().min(1).max(160),
  workEmail: z
    .string()
    .trim()
    .max(254)
    .pipe(z.email())
    .transform((value) => value.toLowerCase())
    .nullable(),
  department: z.string().trim().min(1).max(120),
  jobTitle: z.string().trim().min(1).max(120),
  hiredOn: z.iso.date(),
  status: z.enum(employeeStatus.enumValues),
});

export const reportQuery = z
  .strictObject({
    from: z.iso.date(),
    to: z.iso.date(),
  })
  .refine(({ from, to }) => from <= to, {
    path: ['to'],
    message: 'End date must be on or after the start date',
  });
