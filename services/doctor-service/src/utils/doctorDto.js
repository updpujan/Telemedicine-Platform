export const toIsoString = (value) => (value ? new Date(value).toISOString() : '');

export const toRoleApplicationDTO = (application) => {
  const row = application.toJSON ? application.toJSON() : application;
  return {
    id: row.id,
    user_id: row.user_id,
    specialization_id: row.specialization_id,
    license_number: row.license_number || '',
    qualification: row.qualification || '',
    experience_years: Number(row.experience_years) || 0,
    graduated_from: row.graduated_from || '',
    bio: row.bio || '',
    kyc_status: row.kyc_status || '',
    rejection_reason: row.rejection_reason || '',
    created_at: toIsoString(row.created_at ?? row.createdAt),
    updated_at: toIsoString(row.updated_at ?? row.updatedAt),
  };
};

export const toSpecializationDTO = (spec) => {
  const row = spec.toJSON ? spec.toJSON() : spec;
  return {
    id: row.id,
    name: row.name || '',
    description: row.description || '',
    created_at: toIsoString(row.created_at ?? row.createdAt),
    updated_at: toIsoString(row.updated_at ?? row.updatedAt),
  };
};

export const toAppointmentDTO = (appointment) => {
  if (!appointment) return null;
  const a = appointment.toJSON ? appointment.toJSON() : appointment;

  return {
    id: a.id,
    patient_id: a.patient_id,
    doctor_id: a.doctor_id,
    appointment_date: a.appointment_date || '',
    start_time: a.start_time || '',
    end_time: a.end_time || '',
    reason: a.reason || '',
    status: a.status || '',
    cancellation_reason: a.cancellation_reason || '',
  };
};

export const toDoctorPackageDTO = (pkg) => {
  if (!pkg) return null;
  const profile = pkg.doctorProfile
    ? {
        id: pkg.doctorProfile.id,
        qualification: pkg.doctorProfile.qualification || '',
        experience_years: Number(pkg.doctorProfile.experience_years) || 0,
        bio: pkg.doctorProfile.bio || '',
        ...(pkg.doctorProfile.specialization && {
          specialization: {
            name: pkg.doctorProfile.specialization.name || '',
            description: pkg.doctorProfile.specialization.description || '',
          },
        }),
        ...(pkg.doctorProfile.user_info && {
          user_info: {
            full_name: pkg.doctorProfile.user_info.full_name || '',
            gender: pkg.doctorProfile.user_info.gender || '',
          },
        }),
      }
    : undefined;

  return {
    id: pkg.id,
    doctor_profile_id: pkg.doctor_profile_id,
    title: pkg.title || '',
    description: pkg.description || '',
    consultation_type: pkg.consultation_type || '',
    duration_minutes: Number(pkg.duration_minutes) || 0,
    consultation_fee: Number(pkg.consultation_fee) || 0,
    status: pkg.status || '',
    rejection_reason: pkg.rejection_reason || '',
    is_active: Boolean(pkg.is_active),
    created_at: toIsoString(pkg.created_at ?? pkg.createdAt),
    updated_at: toIsoString(pkg.updated_at ?? pkg.updatedAt),
    ...(profile && { doctorProfile: profile }),
    ...(pkg.review && {
      review: {
        average: Number(pkg.review.average) || 0,
        total_reviews: Number(pkg.review.total_reviews) || 0,
      },
    }),
  };
};

export const toReviewDTO = (record) => {
  const data = record.toJSON ? record.toJSON() : record;
  return {
    id: data.id,
    package_id: data.package_id,
    appointment_id: data.appointment_id,
    rating: data.rating,
    review: data.review,
    created_at: toIsoString(data.created_at ?? data.createdAt),
    updated_at: toIsoString(data.updated_at ?? data.updatedAt),
  };
};
