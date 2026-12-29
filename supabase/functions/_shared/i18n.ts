// Patient-facing WhatsApp text. Kannada first, English fallback.
// Kannada wording should be reviewed by a native speaker / the clinic before launch (SOW §13-07).
// WhatsApp limits: button titles ≤ 20 chars, list rows ≤ 24, list button label ≤ 20.
import { fill, type Lang } from "./util.ts";

const S = {
  welcome: {
    kn: "ನಮಸ್ಕಾರ! 🙏 *ಡಾ. ತ್ರಿಮೂರ್ತಿ ಫ್ಯಾಮಿಲಿ ಡಾಕ್ಟರ್*‌ಗೆ ಸ್ವಾಗತ.\n_ನಿಮ್ಮ ಕುಟುಂಬದ ವೈದ್ಯರು, ಈಗ WhatsApp ನಲ್ಲಿ_",
    en: "Welcome to *Dr. Trimurthy Family Doctor*.\n_Your family doctor, now on WhatsApp_",
  },
  chooseLanguage: {
    kn: "ದಯವಿಟ್ಟು ನಿಮ್ಮ ಭಾಷೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ / Please choose your language",
    en: "ದಯವಿಟ್ಟು ನಿಮ್ಮ ಭಾಷೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ / Please choose your language",
  },
  consent: {
    kn: "ಮುಂದುವರಿಯುವ ಮೊದಲು: ನಿಮ್ಮ ಸಮಾಲೋಚನೆಯನ್ನು ಏರ್ಪಡಿಸಲು ನೀವು ಹಂಚಿಕೊಳ್ಳುವ ವಿವರಗಳನ್ನು (ಹೆಸರು, ವಯಸ್ಸು, ವರದಿಗಳು, ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್‌ಗಳು) ನಾವು ಸುರಕ್ಷಿತವಾಗಿ ಸಂಗ್ರಹಿಸುತ್ತೇವೆ.\n\nಗೌಪ್ಯತಾ ನೀತಿ: {url}",
    en: "Before we continue: we securely store the details you share (names, age, reports, prescriptions) to arrange your consultations.\n\nPrivacy policy: {url}",
  },
  consentBtn: { kn: "ನಾನು ಒಪ್ಪುತ್ತೇನೆ", en: "I agree" },
  consentNeeded: {
    kn: "ಮುಂದುವರಿಯಲು ದಯವಿಟ್ಟು *ನಾನು ಒಪ್ಪುತ್ತೇನೆ* ಒತ್ತಿ.",
    en: "Please tap *I agree* to continue.",
  },

  menuBody: { kn: "ಇಂದು ನಾವು ನಿಮಗೆ ಹೇಗೆ ಸಹಾಯ ಮಾಡಬಹುದು?", en: "How can we help you today?" },
  menuButton: { kn: "ಆಯ್ಕೆ ಮಾಡಿ", en: "Choose an option" },
  menuHeader: { kn: "ಡಾ. ತ್ರಿಮೂರ್ತಿ ಫ್ಯಾಮಿಲಿ ಡಾಕ್ಟರ್", en: "Dr. Trimurthy Family Doctor" },
  tagline: { kn: "ನಿಮ್ಮ ಕುಟುಂಬದ ವೈದ್ಯರು, ಈಗ WhatsApp ನಲ್ಲಿ", en: "Your family doctor, now on WhatsApp" },
  mBook: { kn: "ಸಮಾಲೋಚನೆ ಬುಕ್ ಮಾಡಿ", en: "Book consultation" },
  mBookD: { kn: "ವೈದ್ಯರು ಮತ್ತು ಸಮಯ ಆಯ್ಕೆಮಾಡಿ", en: "Choose a doctor and time" },
  mAppts: { kn: "ನನ್ನ ಬುಕಿಂಗ್‌ಗಳು", en: "My appointments" },
  mApptsD: { kn: "ಮುಂಬರುವ ಸಮಾಲೋಚನೆಗಳು ಮತ್ತು ಲಿಂಕ್", en: "Upcoming visits and Meet links" },
  mRx: { kn: "ನನ್ನ ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್", en: "My prescriptions" },
  mRxD: { kn: "ಹಿಂದಿನ ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್‌ಗಳನ್ನು ನೋಡಿ", en: "View past prescriptions" },
  mFollow: { kn: "ಫಾಲೋ-ಅಪ್ ವಿನಂತಿ", en: "Follow-up request" },
  mFollowD: { kn: "ಹಿಂದಿನ ಸಮಾಲೋಚನೆಯ ಬಗ್ಗೆ ಕೇಳಿ", en: "Ask about a past consultation" },
  mPharmacy: { kn: "ಫಾರ್ಮಸಿ (GVK Herbals)", en: "Pharmacy (GVK Herbals)" },
  mPharmacyD: { kn: "ಔಷಧಿಗಳಿಗಾಗಿ ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್ ಕಳುಹಿಸಿ", en: "Send a prescription for medicines" },
  mHelp: { kn: "ಸಹಾಯ / ಕ್ಲಿನಿಕ್ ಸಂಪರ್ಕ", en: "Help / talk to clinic" },
  mHelpD: { kn: "ನಮ್ಮ ತಂಡ ಇಲ್ಲಿಯೇ ಉತ್ತರಿಸುತ್ತದೆ", en: "Our team replies here" },
  mLang: { kn: "Change language", en: "ಭಾಷೆ ಬದಲಿಸಿ" },
  mLangD: { kn: "English", en: "ಕನ್ನಡ" },
  menuBtn: { kn: "ಮುಖ್ಯ ಮೆನು", en: "Main menu" },
  notUnderstood: {
    kn: "ಕ್ಷಮಿಸಿ, ಅರ್ಥವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಕೆಳಗಿನ ಆಯ್ಕೆಗಳನ್ನು ಬಳಸಿ.",
    en: "Sorry, I didn't understand that. Please use the options below.",
  },
  error: {
    kn: "ಕ್ಷಮಿಸಿ, ಏನೋ ತಪ್ಪಾಗಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ *menu* ಎಂದು ಟೈಪ್ ಮಾಡಿ.",
    en: "Sorry, something went wrong. Please try again or type *menu*.",
  },
  expiredChoice: {
    kn: "ಆ ಆಯ್ಕೆ ಈಗ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಾರಂಭಿಸಿ.",
    en: "That option is no longer available. Please start again.",
  },

  // ---- choose / add family member
  whoFor: { kn: "ಈ ಸಮಾಲೋಚನೆ ಯಾರಿಗಾಗಿ?", en: "Who is this consultation for?" },
  whoForFollow: { kn: "ಫಾಲೋ-ಅಪ್ ಯಾರಿಗಾಗಿ?", en: "Who is the follow-up for?" },
  choosePerson: { kn: "ವ್ಯಕ್ತಿ ಆಯ್ಕೆ", en: "Choose person" },
  addPerson: { kn: "+ ಹೊಸ ವ್ಯಕ್ತಿ ಸೇರಿಸಿ", en: "+ Add new person" },
  addPersonD: { kn: "ಕುಟುಂಬದ ಇನ್ನೊಬ್ಬ ಸದಸ್ಯ", en: "Another family member" },
  personD: { kn: "{relation} · {age} ವರ್ಷ · {code}", en: "{relation} · {age} yrs · {code}" },
  askName: { kn: "ದಯವಿಟ್ಟು ರೋಗಿಯ *ಪೂರ್ಣ ಹೆಸರನ್ನು* ಟೈಪ್ ಮಾಡಿ.", en: "Please type the patient's *full name*." },
  badName: { kn: "ದಯವಿಟ್ಟು ಸರಿಯಾದ ಹೆಸರನ್ನು ಟೈಪ್ ಮಾಡಿ (2–80 ಅಕ್ಷರಗಳು).", en: "Please type a valid name (2–80 letters)." },
  askAge: { kn: "ರೋಗಿಯ *ವಯಸ್ಸು* ಎಷ್ಟು? (ಉದಾ: 34)", en: "What is the patient's *age* in years? (e.g. 34)" },
  badAge: { kn: "ದಯವಿಟ್ಟು ವಯಸ್ಸನ್ನು ಸಂಖ್ಯೆಯಲ್ಲಿ ಕಳುಹಿಸಿ, ಉದಾ: 34.", en: "Please send the age as a number, e.g. 34." },
  askGender: { kn: "ಲಿಂಗ?", en: "Gender?" },
  gFemale: { kn: "ಮಹಿಳೆ", en: "Female" },
  gMale: { kn: "ಪುರುಷ", en: "Male" },
  gOther: { kn: "ಇತರೆ", en: "Other" },
  askRelation: { kn: "ಈ ವ್ಯಕ್ತಿ ನಿಮಗೆ ಏನಾಗಬೇಕು?", en: "How is this person related to you?" },
  relationBtn: { kn: "ಸಂಬಂಧ ಆಯ್ಕೆ", en: "Choose relation" },
  rSelf: { kn: "ನಾನೇ", en: "Myself" },
  rSpouse: { kn: "ಪತಿ / ಪತ್ನಿ", en: "Spouse" },
  rChild: { kn: "ಮಗ / ಮಗಳು", en: "Child" },
  rParent: { kn: "ತಂದೆ / ತಾಯಿ", en: "Parent" },
  rOther: { kn: "ಇತರರು", en: "Other" },
  personAdded: { kn: "✅ {name} ಅವರನ್ನು ಸೇರಿಸಲಾಗಿದೆ (ID: {code}).", en: "✅ {name} added (ID: {code})." },

  // ---- speciality → doctor → date → slot
  chooseSpec: { kn: "ವಿಭಾಗವನ್ನು ಆಯ್ಕೆಮಾಡಿ 👇", en: "Choose a speciality 👇" },
  specBtn: { kn: "ವಿಭಾಗಗಳು", en: "Specialities" },
  specD: { kn: "{n} ವೈದ್ಯರು", en: "{n} doctor(s)" },
  noSpecs: { kn: "ಕ್ಷಮಿಸಿ, ಈಗ ಯಾವುದೇ ವೈದ್ಯರು ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ನಂತರ ಪ್ರಯತ್ನಿಸಿ.", en: "Sorry, no doctors are available right now. Please try again later." },
  more: { kn: "ಇನ್ನಷ್ಟು ▸", en: "More ▸" },
  chooseDoctor: { kn: "*{spec}* — ವೈದ್ಯರನ್ನು ಆಯ್ಕೆಮಾಡಿ 👇", en: "*{spec}* — choose a doctor 👇" },
  doctorBtn: { kn: "ವೈದ್ಯರು", en: "Doctors" },
  doctorD: { kn: "{qual} · ₹{fee} · {rating}", en: "{qual} · ₹{fee} · {rating}" },
  newDoctor: { kn: "ಹೊಸಬರು", en: "New" },
  noDoctors: { kn: "ಈ ವಿಭಾಗದಲ್ಲಿ ಈಗ ಯಾವುದೇ ವೈದ್ಯರು ಲಭ್ಯವಿಲ್ಲ.", en: "No doctors are available in this speciality right now." },
  doctorCard: {
    kn: "👨‍⚕️ *{name}*\n🎓 {qual}\n💰 ಶುಲ್ಕ ₹{fee} · {mins} ನಿಮಿಷ\n{rating}\n\nದಿನಾಂಕ ಆಯ್ಕೆಮಾಡಿ 👇",
    en: "👨‍⚕️ *{name}*\n🎓 {qual}\n💰 Fee ₹{fee} · {mins} min\n{rating}\n\nChoose a date 👇",
  },
  ratingLine: { kn: "⭐ {avg}/5 ({n} ಅಭಿಪ್ರಾಯಗಳು)", en: "⭐ {avg}/5 ({n} reviews)" },
  ratingNew: { kn: "⭐ ಹೊಸ ವೈದ್ಯರು", en: "⭐ New on our panel" },
  dateBtn: { kn: "ದಿನಾಂಕಗಳು", en: "Dates" },
  dateD: { kn: "{n} ಸಮಯಗಳು ಲಭ್ಯ", en: "{n} times free" },
  noDates: {
    kn: "ಮುಂದಿನ {days} ದಿನಗಳಲ್ಲಿ {name} ಅವರ ಯಾವುದೇ ಸಮಯ ಲಭ್ಯವಿಲ್ಲ.",
    en: "{name} has no free times in the next {days} days.",
  },
  otherDoctor: { kn: "ಬೇರೆ ವೈದ್ಯರು", en: "Another doctor" },
  chooseSlot: { kn: "🕒 *{day}* — {name} ಅವರ ಲಭ್ಯ ಸಮಯಗಳು:", en: "🕒 *{day}* — free times with {name}:" },
  slotBtn: { kn: "ಸಮಯ ಆಯ್ಕೆ", en: "Choose time" },
  slotD: { kn: "{mins} ನಿಮಿಷ ವೀಡಿಯೊ ಸಮಾಲೋಚನೆ", en: "{mins}-min video consultation" },
  noSlots: { kn: "ಆ ದಿನ ಯಾವುದೇ ಸಮಯ ಉಳಿದಿಲ್ಲ.", en: "No times are left on that day." },
  slotTaken: {
    kn: "ಕ್ಷಮಿಸಿ, ಆ ಸಮಯವನ್ನು ಈಗಷ್ಟೇ ಬೇರೆಯವರು ಬುಕ್ ಮಾಡಿದ್ದಾರೆ. ದಯವಿಟ್ಟು ಬೇರೆ ಸಮಯ ಆಯ್ಕೆಮಾಡಿ.",
    en: "Sorry, that time was just booked by someone else. Please choose another time.",
  },

  // ---- documents
  askDocs: {
    kn: "📎 ವೈದ್ಯರಿಗೆ ತೋರಿಸಲು ವರದಿಗಳು ಅಥವಾ ಹಳೆಯ ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್‌ಗಳಿವೆಯೇ?\nಫೋಟೋ ಅಥವಾ PDF ಆಗಿ ಈಗ ಕಳುಹಿಸಿ. ಇಲ್ಲದಿದ್ದರೆ *ಮುಂದುವರಿಸಿ* ಒತ್ತಿ.",
    en: "📎 Any reports or old prescriptions for the doctor?\nSend them now as photos or PDF. Otherwise tap *Continue*.",
  },
  continue: { kn: "ಮುಂದುವರಿಸಿ", en: "Continue" },
  docSaved: { kn: "✅ ಸ್ವೀಕರಿಸಲಾಗಿದೆ ({n}). ಇನ್ನಷ್ಟು ಕಳುಹಿಸಿ ಅಥವಾ *ಮುಂದುವರಿಸಿ* ಒತ್ತಿ.", en: "✅ Received ({n}). Send more, or tap *Continue*." },
  docAttached: {
    kn: "✅ ಫೈಲ್ ಅನ್ನು ನಿಮ್ಮ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ {code} ({name}) ಗೆ ಸೇರಿಸಲಾಗಿದೆ.",
    en: "✅ File attached to your appointment {code} ({name}).",
  },
  docBadType: {
    kn: "ಕ್ಷಮಿಸಿ, {mb} MB ವರೆಗಿನ PDF, JPG ಅಥವಾ PNG ಫೈಲ್‌ಗಳನ್ನು ಮಾತ್ರ ಸ್ವೀಕರಿಸಲಾಗುತ್ತದೆ.",
    en: "Sorry, only PDF, JPG or PNG files up to {mb} MB can be accepted.",
  },
  docTooMany: { kn: "ಈ ಬುಕಿಂಗ್‌ಗೆ ಗರಿಷ್ಠ {n} ಫೈಲ್‌ಗಳು. *ಮುಂದುವರಿಸಿ* ಒತ್ತಿ.", en: "Maximum {n} files per booking. Please tap *Continue*." },
  docNoAppt: {
    kn: "ವರದಿಗಳನ್ನು ಹಂಚಿಕೊಳ್ಳಲು ಮೊದಲು ಸಮಾಲೋಚನೆ ಬುಕ್ ಮಾಡಿ.",
    en: "To share reports, please book a consultation first.",
  },

  // ---- payment & confirmation
  summary: {
    kn: "🧾 *ಬುಕಿಂಗ್ ವಿವರ*\n👤 {patient}\n👨‍⚕️ {doctor}\n📅 {date} · ⏰ {time}\n💰 ಶುಲ್ಕ: ₹{fee}\n\nದೃಢೀಕರಿಸಲು {mins} ನಿಮಿಷಗಳೊಳಗೆ ಪಾವತಿಸಿ. ಅಲ್ಲಿಯವರೆಗೆ ಈ ಸಮಯವನ್ನು ನಿಮಗಾಗಿ ಕಾಯ್ದಿರಿಸಲಾಗಿದೆ.",
    en: "🧾 *Booking summary*\n👤 {patient}\n👨‍⚕️ {doctor}\n📅 {date} · ⏰ {time}\n💰 Fee: ₹{fee}\n\nPlease pay within {mins} minutes to confirm. The time is held for you until then.",
  },
  payBtn: { kn: "₹{fee} ಪಾವತಿಸಿ", en: "Pay ₹{fee}" },
  holdGone: {
    kn: "ಕ್ಷಮಿಸಿ, ಕಾಯ್ದಿರಿಸಿದ ಸಮಯದ ಅವಧಿ ಮುಗಿದಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಬುಕ್ ಮಾಡಿ.",
    en: "Sorry, the held time has expired. Please book again.",
  },
  holdExpired: {
    kn: "⌛ ಪಾವತಿ ಪೂರ್ಣಗೊಳ್ಳದ ಕಾರಣ {time} ರ ಸಮಯವನ್ನು ಬಿಡುಗಡೆ ಮಾಡಲಾಗಿದೆ. ಮತ್ತೆ ಬುಕ್ ಮಾಡಲು *menu* ಎಂದು ಟೈಪ್ ಮಾಡಿ.",
    en: "⌛ The {time} slot was released because payment wasn't completed. Type *menu* to book again.",
  },
  confirmed: {
    kn: "✅ *ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ದೃಢಪಡಿಸಲಾಗಿದೆ*\n🆔 {code}\n👤 {patient}\n👨‍⚕️ {doctor}\n📅 {date} · ⏰ {time}\n\nನಿಮ್ಮ ಸಮಯಕ್ಕೆ ಕೆಳಗಿನ ಬಟನ್ ಮೂಲಕ Google Meet ನಲ್ಲಿ ಸೇರಿ. ಆಡಿಯೊ ಮಾತ್ರ ಬೇಕಿದ್ದರೆ ಕ್ಯಾಮೆರಾ ಆಫ್ ಮಾಡಬಹುದು.",
    en: "✅ *Appointment confirmed*\n🆔 {code}\n👤 {patient}\n👨‍⚕️ {doctor}\n📅 {date} · ⏰ {time}\n\nJoin on Google Meet at your time using the button below. You can turn your camera off for an audio-only consultation.",
  },
  confirmedNoLink: {
    kn: "\n\nನಿಮ್ಮ Google Meet ಲಿಂಕ್ ಶೀಘ್ರದಲ್ಲೇ ಇಲ್ಲಿ ಕಳುಹಿಸಲಾಗುವುದು.",
    en: "\n\nYour Google Meet link will be sent here shortly.",
  },
  joinBtn: { kn: "ಸಮಾಲೋಚನೆಗೆ ಸೇರಿ", en: "Join consultation" },
  meetLinkReady: {
    kn: "🔗 {code} ({doctor}, {date} {time}) ಗಾಗಿ ನಿಮ್ಮ Google Meet ಲಿಂಕ್ ಸಿದ್ಧವಾಗಿದೆ.",
    en: "🔗 Your Google Meet link for {code} ({doctor}, {date} {time}) is ready.",
  },
  paymentIssue: {
    kn: "ನಿಮ್ಮ ಪಾವತಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ, ಆದರೆ ಆ ಸಮಯ ಈಗ ಲಭ್ಯವಿಲ್ಲ. ಮರುನಿಗದಿ ಅಥವಾ ಹಣ ಹಿಂತಿರುಗಿಸಲು ನಮ್ಮ ತಂಡ ನಿಮ್ಮನ್ನು ಇಲ್ಲಿಯೇ ಸಂಪರ್ಕಿಸುತ್ತದೆ. (ವಿನಂತಿ {code})",
    en: "We received your payment, but that time is no longer available. Our team will contact you here to reschedule or refund. (Request {code})",
  },
  reminder: {
    kn: "⏰ *ಜ್ಞಾಪನೆ*: {patient} ಅವರ {doctor} ಜೊತೆಗಿನ ಸಮಾಲೋಚನೆ {time} ಕ್ಕೆ ({mins} ನಿಮಿಷಗಳಲ್ಲಿ).",
    en: "⏰ *Reminder*: {patient}'s consultation with {doctor} is at {time} (in {mins} minutes).",
  },
  cancelled: {
    kn: "❌ ನಿಮ್ಮ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ {code} ({doctor}, {date} {time}) ರದ್ದಾಗಿದೆ.{reason}",
    en: "❌ Your appointment {code} ({doctor}, {date} {time}) has been cancelled.{reason}",
  },
  cancelRefundNote: {
    kn: "ನೀವು ಪಾವತಿಸಿದ್ದರೆ, ಕ್ಲಿನಿಕ್ ತನ್ನ ಮರುಪಾವತಿ ನೀತಿಯ ಪ್ರಕಾರ ಬಾಕಿ ಇರುವ ಮರುಪಾವತಿಯನ್ನು ಪ್ರಕ್ರಿಯೆಗೊಳಿಸುತ್ತದೆ.",
    en: "If you have paid, the clinic will process any refund due as per its refund policy.",
  },
  rescheduled: {
    kn: "🔁 ನಿಮ್ಮ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ {code} ಅನ್ನು ಮರುನಿಗದಿಪಡಿಸಲಾಗಿದೆ:\n👨‍⚕️ {doctor}\n📅 {date} · ⏰ {time}",
    en: "🔁 Your appointment {code} has been rescheduled:\n👨‍⚕️ {doctor}\n📅 {date} · ⏰ {time}",
  },

  // ---- my appointments
  noUpcoming: { kn: "ನಿಮಗೆ ಮುಂಬರುವ ಯಾವುದೇ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ಇಲ್ಲ.", en: "You have no upcoming appointments." },
  upcoming: { kn: "📅 ನಿಮ್ಮ ಮುಂಬರುವ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್‌ಗಳು. ವಿವರಗಳಿಗಾಗಿ ಒಂದನ್ನು ಆಯ್ಕೆಮಾಡಿ.", en: "📅 Your upcoming appointments. Choose one for details." },
  apptBtn: { kn: "ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್", en: "Appointments" },
  apptDetail: {
    kn: "🆔 *{code}*\n👤 {patient}\n👨‍⚕️ {doctor}\n📅 {date} · ⏰ {time}",
    en: "🆔 *{code}*\n👤 {patient}\n👨‍⚕️ {doctor}\n📅 {date} · ⏰ {time}",
  },
  apptActions: { kn: "ಬದಲಾವಣೆ ಬೇಕೇ?", en: "Need a change?" },
  cancelReq: { kn: "ರದ್ದು ವಿನಂತಿ", en: "Request cancel" },
  rescheduleReq: { kn: "ಮರುನಿಗದಿ ವಿನಂತಿ", en: "Request reschedule" },
  requestSent: {
    kn: "✅ ನಿಮ್ಮ ವಿನಂತಿ ({code}) ಕ್ಲಿನಿಕ್‌ಗೆ ತಲುಪಿದೆ. ನಾವು ಇಲ್ಲಿಯೇ ನಿಮಗೆ ತಿಳಿಸುತ್ತೇವೆ.",
    en: "✅ Your request ({code}) has reached the clinic. We'll update you here.",
  },

  // ---- prescriptions & pharmacy
  noRx: {
    kn: "ಇನ್ನೂ ಯಾವುದೇ ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್ ಇಲ್ಲ. ಸಮಾಲೋಚನೆಯ ನಂತರ ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತದೆ.",
    en: "No prescriptions yet. They appear here after your consultation.",
  },
  rxList: { kn: "💊 ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್ ಆಯ್ಕೆಮಾಡಿ:", en: "💊 Choose a prescription:" },
  rxBtn: { kn: "ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್‌ಗಳು", en: "Prescriptions" },
  rxRowD: { kn: "{doctor} · {date}", en: "{doctor} · {date}" },
  rxReady: {
    kn: "📄 *{code}* — {patient}\n👨‍⚕️ {doctor} · {date}\n\nಕೆಳಗಿನ ಬಟನ್ ಒತ್ತಿ ನೋಡಿ. ಲಿಂಕ್ {days} ದಿನಗಳವರೆಗೆ ಮಾನ್ಯ.",
    en: "📄 *{code}* — {patient}\n👨‍⚕️ {doctor} · {date}\n\nTap below to view. The link is valid for {days} days.",
  },
  rxNew: {
    kn: "📄 *ನಿಮ್ಮ ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್ ಸಿದ್ಧವಾಗಿದೆ*\n{patient} · {doctor}\n\nಔಷಧಿಗಳಿಗಾಗಿ ಪುಟದಲ್ಲಿರುವ *GVK Herbals ಫಾರ್ಮಸಿಗೆ ಕಳುಹಿಸಿ* ಬಟನ್ ಬಳಸಿ.",
    en: "📄 *Your prescription is ready*\n{patient} · {doctor}\n\nFor medicines, use the *Send to GVK Herbals Pharmacy* button on the page.",
  },
  viewRxBtn: { kn: "ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್ ನೋಡಿ", en: "View prescription" },
  pharmacyPick: { kn: "💊 ಫಾರ್ಮಸಿಗೆ ಯಾವ ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್ ಕಳುಹಿಸಬೇಕು?", en: "💊 Which prescription should go to the pharmacy?" },
  pharmacySend: {
    kn: "ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್ *{code}* ಅನ್ನು *{pharmacy}*ಗೆ WhatsApp ನಲ್ಲಿ ಕಳುಹಿಸಲು ಕೆಳಗೆ ಒತ್ತಿ. ಸಂದೇಶ ಸಿದ್ಧವಾಗಿರುತ್ತದೆ — ಪರಿಶೀಲಿಸಿ ಕಳುಹಿಸಿ. ಅವರ ತಂಡ ಬೆಲೆ, ಪಾವತಿ ಮತ್ತು ವಿತರಣೆಯ ವಿವರಗಳೊಂದಿಗೆ ಉತ್ತರಿಸುತ್ತದೆ.",
    en: "Tap below to send prescription *{code}* to *{pharmacy}* on WhatsApp. The message is prepared for you — check it and send. Their team will reply with price, payment and delivery details.",
  },
  pharmacyBtn: { kn: "ಫಾರ್ಮಸಿಗೆ ಕಳುಹಿಸಿ", en: "Send to pharmacy" },
  pharmacyDirect: {
    kn: "ನಿಮ್ಮ ಬಳಿ ಇನ್ನೂ ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್ ಇಲ್ಲ. ನೀವು ನೇರವಾಗಿ *{pharmacy}* ಅನ್ನು ಸಂಪರ್ಕಿಸಬಹುದು:",
    en: "You don't have a prescription yet. You can contact *{pharmacy}* directly:",
  },
  pharmacyChat: { kn: "ಫಾರ್ಮಸಿ ಚಾಟ್", en: "Chat with pharmacy" },
  pharmacyMissing: { kn: "ಫಾರ್ಮಸಿ ಸಂಪರ್ಕ ಇನ್ನೂ ಸೆಟ್ ಆಗಿಲ್ಲ. ದಯವಿಟ್ಟು *ಸಹಾಯ* ಬಳಸಿ.", en: "The pharmacy contact isn't set up yet. Please use *Help*." },

  // ---- follow-up & help
  followPickAppt: { kn: "ಯಾವ ಸಮಾಲೋಚನೆಯ ಬಗ್ಗೆ?", en: "Which consultation is this about?" },
  followNone: { kn: "ಹಿಂದಿನ ಭೇಟಿ ಅಲ್ಲ", en: "Not a past visit" },
  followNoneD: { kn: "ಸಾಮಾನ್ಯ ಪ್ರಶ್ನೆ", en: "General question" },
  askFollowNote: {
    kn: "✍️ ವೈದ್ಯರಿಗಾಗಿ ನಿಮ್ಮ ಫಾಲೋ-ಅಪ್ ಪ್ರಶ್ನೆ ಅಥವಾ ಮಾಹಿತಿಯನ್ನು ಟೈಪ್ ಮಾಡಿ.",
    en: "✍️ Please type your follow-up question or update for the doctor.",
  },
  followSaved: {
    kn: "✅ ಧನ್ಯವಾದಗಳು. ನಿಮ್ಮ ಫಾಲೋ-ಅಪ್ ವಿನಂತಿ ({code}) ದಾಖಲಾಗಿದೆ. ಕ್ಲಿನಿಕ್ ವೈದ್ಯರೊಂದಿಗೆ ಮಾತನಾಡಿ ಇಲ್ಲಿಯೇ ನಿಮಗೆ ತಿಳಿಸುತ್ತದೆ.",
    en: "✅ Thank you. Your follow-up request ({code}) is recorded. The clinic will check with the doctor and update you here.",
  },
  askHelp: {
    kn: "✍️ ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪ್ರಶ್ನೆಯನ್ನು ಟೈಪ್ ಮಾಡಿ. ನಮ್ಮ ಕ್ಲಿನಿಕ್ ತಂಡ ಇಲ್ಲಿಯೇ ಉತ್ತರಿಸುತ್ತದೆ.",
    en: "✍️ Please type your question. Our clinic team will reply here.",
  },
  helpSaved: {
    kn: "✅ ಧನ್ಯವಾದಗಳು. ನಿಮ್ಮ ಸಂದೇಶ ({code}) ಸ್ವೀಕರಿಸಲಾಗಿದೆ, ಶೀಘ್ರದಲ್ಲೇ ಉತ್ತರಿಸುತ್ತೇವೆ.",
    en: "✅ Thank you. We've received your message ({code}) and will reply soon.",
  },
  noteTooShort: { kn: "ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಹೆಚ್ಚು ವಿವರ ಟೈಪ್ ಮಾಡಿ.", en: "Please type a little more detail." },
  requestReply: { kn: "💬 *ಕ್ಲಿನಿಕ್‌ನಿಂದ ಉತ್ತರ* ({code}):\n\n{body}", en: "💬 *Reply from the clinic* ({code}):\n\n{body}" },

  // ---- feedback (genuine only, SOW 3.14)
  feedbackAsk: {
    kn: "🙏 {doctor} ಅವರೊಂದಿಗಿನ {patient} ಅವರ ಸಮಾಲೋಚನೆ ಹೇಗಿತ್ತು?",
    en: "🙏 How was {patient}'s consultation with {doctor}?",
  },
  feedbackBtn: { kn: "ರೇಟಿಂಗ್ ನೀಡಿ", en: "Rate" },
  fb5: { kn: "⭐⭐⭐⭐⭐ ಅತ್ಯುತ್ತಮ", en: "⭐⭐⭐⭐⭐ Excellent" },
  fb4: { kn: "⭐⭐⭐⭐ ಉತ್ತಮ", en: "⭐⭐⭐⭐ Good" },
  fb3: { kn: "⭐⭐⭐ ಪರವಾಗಿಲ್ಲ", en: "⭐⭐⭐ Okay" },
  fb2: { kn: "⭐⭐ ಸರಿಯಿಲ್ಲ", en: "⭐⭐ Poor" },
  fb1: { kn: "⭐ ತುಂಬಾ ಕೆಟ್ಟದು", en: "⭐ Very poor" },
  feedbackThanks: {
    kn: "ನಿಮ್ಮ ಅಭಿಪ್ರಾಯಕ್ಕೆ ಧನ್ಯವಾದಗಳು! 🙏 ಏನಾದರೂ ಹೇಳಲು ಬಯಸಿದರೆ ಈಗ ಟೈಪ್ ಮಾಡಿ, ಅಥವಾ *menu* ಎಂದು ಟೈಪ್ ಮಾಡಿ.",
    en: "Thank you for your feedback! 🙏 If you'd like to add a comment, type it now — or type *menu*.",
  },
  feedbackDone: { kn: "ಧನ್ಯವಾದಗಳು! 🙏", en: "Thank you! 🙏" },
  feedbackAlready: { kn: "ಈ ಸಮಾಲೋಚನೆಗೆ ನಿಮ್ಮ ಅಭಿಪ್ರಾಯ ಈಗಾಗಲೇ ದಾಖಲಾಗಿದೆ. ಧನ್ಯವಾದಗಳು!", en: "Your feedback for this consultation is already recorded. Thank you!" },

  // ---- emergency, payments & step prompts
  emergency: {
    kn: "🚨 *ತುರ್ತು ಪರಿಸ್ಥಿತಿ?* ದಯವಿಟ್ಟು ತಕ್ಷಣ *108* ಗೆ ಕರೆ ಮಾಡಿ ಅಥವಾ ಹತ್ತಿರದ ತುರ್ತು ಆಸ್ಪತ್ರೆಗೆ ಹೋಗಿ. ಈ WhatsApp ಸೇವೆ ತುರ್ತು ಅಲ್ಲದ ಸಮಾಲೋಚನೆಗಳಿಗೆ ಮಾತ್ರ.",
    en: "🚨 *Medical emergency?* Please call *108* immediately or go to the nearest emergency hospital. This WhatsApp service is for non-emergency consultations only.",
  },
  paymentFailedRetry: {
    kn: "❌ ನಿಮ್ಮ ಪಾವತಿ ಪೂರ್ಣಗೊಳ್ಳಲಿಲ್ಲ ({code}). ಈ ಸಮಯವನ್ನು ಇನ್ನೂ ನಿಮಗಾಗಿ ಕಾಯ್ದಿರಿಸಲಾಗಿದೆ — ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಲು ಕೆಳಗಿನ ಬಟನ್ ಒತ್ತಿ.",
    en: "❌ Your payment did not go through ({code}). Your slot is still held for you — tap below to get a new payment link.",
  },
  paymentFailedExpired: {
    kn: "❌ ನಿಮ್ಮ ಪಾವತಿ ಪೂರ್ಣಗೊಳ್ಳಲಿಲ್ಲ ({code}) ಮತ್ತು ಕಾಯ್ದಿರಿಸಿದ ಸಮಯದ ಅವಧಿ ಮುಗಿದಿದೆ. ಹೊಸ ಸಮಯ ಬುಕ್ ಮಾಡಲು ಕೆಳಗಿನ ಬಟನ್ ಒತ್ತಿ.",
    en: "❌ Your payment did not go through ({code}) and the held slot has expired. Tap below to book a new time.",
  },
  tryPayBtn: { kn: "ಮತ್ತೆ ಪಾವತಿಸಿ", en: "Try payment again" },
  bookAgainBtn: { kn: "ಮತ್ತೆ ಬುಕ್ ಮಾಡಿ", en: "Book again" },
  tapOptionPrompt: {
    kn: "ದಯವಿಟ್ಟು ಮೇಲಿನ ಆಯ್ಕೆಯನ್ನು ಒತ್ತಿ ಮುಂದುವರಿಯಿರಿ, ಅಥವಾ *menu* ಎಂದು ಟೈಪ್ ಮಾಡಿ.",
    en: "Please tap an option above to continue, or type *menu* to start over.",
  },
  voiceNotSupportedStep: {
    kn: "ಕ್ಷಮಿಸಿ, ಈ ಹಂತದಲ್ಲಿ ವಾಯ್ಸ್ ನೋಟ್ ಓದಲಾಗುವುದಿಲ್ಲ. ದಯವಿಟ್ಟು ಮೇಲಿನ ಆಯ್ಕೆಯನ್ನು ಒತ್ತಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.",
    en: "Sorry, I can't listen to voice notes at this step. Please tap an option above or type your reply.",
  },
  voiceTooBigOrBad: {
    kn: "ಕ್ಷಮಿಸಿ, {mb} MB ವರೆಗಿನ ವಾಯ್ಸ್ ನೋಟ್ / ಆಡಿಯೊ ಫೈಲ್‌ಗಳನ್ನು ಮಾತ್ರ ಸ್ವೀಕರಿಸಲಾಗುತ್ತದೆ. ದಯವಿಟ್ಟು ಟೈಪ್ ಮಾಡಿ.",
    en: "Sorry, only voice notes / audio files up to {mb} MB can be accepted. Please type your message instead.",
  },
} as const;

export type Key = keyof typeof S;

export function t(lang: Lang, key: Key, vars?: Record<string, string | number>): string {
  return fill(S[key][lang], vars);
}

export const RELATIONS = ["self", "spouse", "child", "parent", "other"] as const;
export type Relation = (typeof RELATIONS)[number];
const REL_KEY: Record<Relation, Key> = { self: "rSelf", spouse: "rSpouse", child: "rChild", parent: "rParent", other: "rOther" };
export function relationLabel(lang: Lang, r: string): string {
  return t(lang, REL_KEY[(RELATIONS as readonly string[]).includes(r) ? (r as Relation) : "other"]);
}

/** Words that always bring the patient back to the main menu. */
export const MENU_WORDS = /^(hi+|hello|hey|menu|start|home|namaskara|namaste|ನಮಸ್ಕಾರ|ಮೆನು)[.! ]*$/i;
export const LANG_WORDS = /^(language|lang|bhashe|ಭಾಷೆ|kannada|english|ಕನ್ನಡ)[.! ]*$/i;

const EMERGENCY_ASCII_RE = /(?<![A-Za-z0-9])(?:emergency|108|ambulance|chest\s+pain|heart\s+attack|stroke|unconscious|severe\s+bleeding|bleeding\s+heavily|seizure|fits|poison(?:ing)?|can'?t\s+breathe|difficulty\s+breathing)(?![A-Za-z0-9])/i;
const EMERGENCY_KN_RE = /(?:^|[\s,.;:!?()'"-])(?:ತುರ್ತು|ಆಂಬ್ಯುಲೆನ್ಸ್|ಎದೆ\s*ನೋವು|ಹೃದಯಾಘಾತ|ಉಸಿರಾಟದ\s*ತೊಂದರೆ|ಉಸಿರಾಡಲು\s*ಆಗುತ್ತಿಲ್ಲ|ಪ್ರಜ್ಞೆ\s*ತಪ್ಪಿದೆ|ರಕ್ತಸ್ರಾವ|ವಿಷ)(?=$|[\s,.;:!?()'"-])/u;

/** Whole-word match so numbers like "108" inside IDs or phone numbers never trigger. */
export function isEmergency(text: string): boolean {
  const s = (text ?? "").trim();
  if (!s) return false;
  return EMERGENCY_ASCII_RE.test(s) || EMERGENCY_KN_RE.test(s);
}
