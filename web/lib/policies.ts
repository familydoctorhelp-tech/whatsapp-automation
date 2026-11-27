// DRAFT policy text. The clinic is responsible for the final wording (SOW §07 / Terms §12) —
// replace every [bracketed] placeholder and have it reviewed before going live.
// Meta business verification and Razorpay activation usually check that these pages exist.

export type Policy = { title: string; updated: string; sections: { h: string; p: string[] }[] };

const CLINIC = "Dr. Trimurthy Family Doctor";

export const POLICIES: Record<"privacy" | "terms" | "refund" | "contact", Policy> = {
  privacy: {
    title: "Privacy policy",
    updated: "[Date]",
    sections: [
      { h: "Who we are", p: [`${CLINIC} ("we") provides online consultations booked through WhatsApp. Contact: [clinic email], [clinic address].`] },
      { h: "What we collect", p: [
        "Your WhatsApp number and WhatsApp profile name; the name, age, gender and relationship of each family member you book for.",
        "Appointment details, payment status (we never see your card or UPI details — payments are handled by Razorpay), reports and prescriptions you share, prescriptions our doctors issue, and feedback you give.",
      ] },
      { h: "How we use it", p: [
        "To book and run your consultations, send confirmations, reminders and prescriptions on WhatsApp, create your Google Meet link, keep each patient's medical history, and handle follow-up and support requests.",
        "We do not sell your data or use it for advertising.",
      ] },
      { h: "Who can see it", p: [
        "Doctors see the name, age and records of patients they consult — never phone numbers. Clinic staff see what they need to manage appointments.",
        "Service providers process data for us: Meta (WhatsApp), Razorpay (payments), Google (Meet), and Supabase / our hosting provider (secure storage). If you choose to send a prescription to GVK Herbals Pharmacy, that message goes from your own WhatsApp to theirs.",
      ] },
      { h: "How long we keep it", p: ["[Retention period — to be decided by the clinic in line with medical record-keeping rules.]"] },
      { h: "Your choices", p: ["You can ask us to correct or delete your information, or withdraw consent, by messaging \"Help\" on WhatsApp or writing to [clinic email]. Some records may need to be kept by law."] },
    ],
  },
  terms: {
    title: "Terms of service",
    updated: "[Date]",
    sections: [
      { h: "The service", p: [`${CLINIC} offers scheduled online consultations with registered doctors over Google Meet, booked on WhatsApp.`] },
      { h: "Not for emergencies", p: ["Online consultations are not suitable for emergencies. In an emergency call 108 or go to the nearest hospital."] },
      { h: "Your responsibilities", p: [
        "Give accurate details for each patient, join on time, and use a device with a working camera or microphone and internet connection.",
        "A consultation may end without a prescription if the doctor feels an in-person examination is needed.",
      ] },
      { h: "Medicines", p: ["Prescriptions are issued at the doctor's discretion. Medicines are supplied separately by the pharmacy you choose."] },
      { h: "Governing law", p: ["[To be completed by the clinic.]"] },
    ],
  },
  refund: {
    title: "Cancellation & refund policy",
    updated: "[Date]",
    sections: [
      { h: "Booking", p: ["A time slot is held for a short time while you pay, and confirmed only after payment succeeds."] },
      { h: "If you need to cancel or reschedule", p: ["Choose \"My appointments\" on WhatsApp and send a cancel or reschedule request. [Clinic's rules, e.g. free reschedule up to X hours before.]"] },
      { h: "If we cancel", p: ["If the clinic or doctor cancels, we will reschedule or give a full refund to your original payment method."] },
      { h: "Refund timing", p: ["Approved refunds are processed through Razorpay within [5–7] working days; your bank may take longer to show it."] },
      { h: "Missed consultations", p: ["[Clinic's rule for no-shows.]"] },
    ],
  },
  contact: {
    title: "Contact us",
    updated: "[Date]",
    sections: [
      { h: CLINIC, p: ["[Clinic address]", "WhatsApp: [booking number]", "Email: [clinic email]", "Hours: [support hours]"] },
      { h: "Pharmacy", p: ["GVK Herbals Pharmacy — WhatsApp: [pharmacy number]"] },
    ],
  },
};
