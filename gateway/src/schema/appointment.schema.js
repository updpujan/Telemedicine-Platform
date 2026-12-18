import { z } from 'zod';

// Times must be HH:mm to match the slot format doctor-service returns ("09:00").
const timeHHmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be in HH:mm format');
const dateYYYYMMDD = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format')
  .refine((value) => {
    const [year, month, day] = value.split('-').map(Number);
    if (year < 1 || month < 1 || month > 12) return false;
    const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return day >= 1 && day <= daysInMonth[month - 1];
  }, 'Date must be a valid calendar date');

export const appointmentCreateSchema = z
  .object({
    package_id: z.coerce.number().int().positive(),
    appointment_date: dateYYYYMMDD,
    start_time: timeHHmm,
    end_time: timeHHmm,
    reason: z.string().trim().min(1, 'Reason is required').max(1000),
  })
  .refine((data) => data.end_time > data.start_time, {
    message: 'End time must be later than start time',
    path: ['end_time'],
  });

export const appointmentListQuerySchema = z.object({
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});
