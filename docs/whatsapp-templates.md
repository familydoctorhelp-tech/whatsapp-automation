# WhatsApp message templates

WhatsApp only allows free-form messages within **24 hours** of the patient's last message. Outside that window the platform falls back to these pre-approved templates (`supabase/functions/_shared/notifier.ts`).

Create each template in **WhatsApp Manager → Message templates** in **two languages: Kannada (`kn`) and English (`en`)**, with the **exact names and variable order** below. Use the category **Utility** throughout.

Rules Meta enforces:
- A template can't start or end with a variable.
- Keep wording transactional, with no offers or promotions. Otherwise Meta may reclassify the template as Marketing, which costs more and may be blocked.
- Variables are filled by the code on one line (new lines are replaced with " · ").

---

## 1. `appointment_confirmed`

Used when payment is confirmed or a Meet link is created later, and the patient is outside the 24-hour window.

| | |
|---|---|
| Body variables | `{{1}}` appointment ID · `{{2}}` patient · `{{3}}` doctor · `{{4}}` date & time |
| Button | **URL**, dynamic. Text: *Join consultation* / *ಸಮಾಲೋಚನೆಗೆ ಸೇರಿ*. URL: `https://meet.google.com/{{1}}` (sample `abc-defg-hij`) |

**en**
```
✅ Your appointment is confirmed.

ID: {{1}}
Patient: {{2}}
Doctor: {{3}}
When: {{4}}

Join on Google Meet at your time using the button below. You can turn your camera off for an audio-only consultation.
```
**kn**
```
✅ ನಿಮ್ಮ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ದೃಢಪಡಿಸಲಾಗಿದೆ.

ID: {{1}}
ರೋಗಿ: {{2}}
ವೈದ್ಯರು: {{3}}
ಸಮಯ: {{4}}

ನಿಮ್ಮ ಸಮಯಕ್ಕೆ ಕೆಳಗಿನ ಬಟನ್ ಮೂಲಕ Google Meet ನಲ್ಲಿ ಸೇರಿ. ಆಡಿಯೊ ಮಾತ್ರ ಬೇಕಿದ್ದರೆ ಕ್ಯಾಮೆರಾ ಆಫ್ ಮಾಡಬಹುದು.
```
Samples: `A1042`, `Geetha R`, `Dr. Ananya Rao`, `Mon, 30 Nov, 10:30 am`

## 2. `appointment_reminder`

| | |
|---|---|
| Body variables | `{{1}}` patient · `{{2}}` doctor · `{{3}}` time · `{{4}}` minutes left |
| Button | **URL**, dynamic: `https://meet.google.com/{{1}}` (same as above) |

**en**
```
⏰ Reminder: {{1}}'s consultation with {{2}} is at {{3}} (in {{4}} minutes). Please join from a quiet place with good network.
```
**kn**
```
⏰ ಜ್ಞಾಪನೆ: {{1}} ಅವರ {{2}} ಜೊತೆಗಿನ ಸಮಾಲೋಚನೆ {{3}} ಕ್ಕೆ ({{4}} ನಿಮಿಷಗಳಲ್ಲಿ). ದಯವಿಟ್ಟು ಉತ್ತಮ ನೆಟ್‌ವರ್ಕ್ ಇರುವ ಶಾಂತ ಸ್ಥಳದಿಂದ ಸೇರಿ.
```

## 3. `prescription_ready`

| | |
|---|---|
| Body variables | `{{1}}` patient · `{{2}}` doctor |
| Button | **URL**, dynamic. Text: *View prescription* / *ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್ ನೋಡಿ*. URL: `https://<your-domain>/rx/{{1}}` (sample `k3Xb9...`, any 32-character string) |

**en**
```
📄 The prescription for {{1}} from {{2}} is ready. Tap below to view it. You can send it to GVK Herbals Pharmacy from the page.
```
**kn**
```
📄 {{2}} ಅವರು {{1}} ಅವರಿಗೆ ನೀಡಿದ ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್ ಸಿದ್ಧವಾಗಿದೆ. ನೋಡಲು ಕೆಳಗೆ ಒತ್ತಿ. ಪುಟದಿಂದಲೇ GVK Herbals ಫಾರ್ಮಸಿಗೆ ಕಳುಹಿಸಬಹುದು.
```
> The URL's domain is fixed when Meta approves the template. Create this template only after the final website domain is decided.

## 4. `clinic_update`

Used for staff replies to follow-up and help requests, cancellations, reschedules and payment issues.

| | |
|---|---|
| Body variables | `{{1}}` reference (request or appointment ID) · `{{2}}` message |
| Button | none |

**en**
```
Update from Dr. Trimurthy Family Doctor about {{1}}:

{{2}}

Reply here if you have any questions.
```
**kn**
```
ಡಾ. ತ್ರಿಮೂರ್ತಿ ಫ್ಯಾಮಿಲಿ ಡಾಕ್ಟರ್ ಅವರಿಂದ {{1}} ಕುರಿತು ಮಾಹಿತಿ:

{{2}}

ಯಾವುದೇ ಪ್ರಶ್ನೆಗಳಿದ್ದರೆ ಇಲ್ಲಿಯೇ ಉತ್ತರಿಸಿ.
```

## 5. `feedback_request`

| | |
|---|---|
| Body variables | `{{1}}` patient · `{{2}}` doctor |
| Button | **Quick reply**: *Give feedback* / *ಅಭಿಪ್ರಾಯ ನೀಡಿ*. The code sets the payload (`fbs:<appointment id>`) when sending |

**en**
```
🙏 How was {{1}}'s consultation with {{2}}? Tap below to share quick feedback — it helps us improve our care.
```
**kn**
```
🙏 {{2}} ಅವರೊಂದಿಗಿನ {{1}} ಅವರ ಸಮಾಲೋಚನೆ ಹೇಗಿತ್ತು? ಕೆಳಗೆ ಒತ್ತಿ ಅಭಿಪ್ರಾಯ ತಿಳಿಸಿ — ಇದು ನಮ್ಮ ಸೇವೆ ಸುಧಾರಿಸಲು ಸಹಾಯ ಮಾಡುತ್ತದೆ.
```
> Meta sometimes classifies feedback requests as Marketing. If it does, the template still works but costs more per message.

## 6. `clinic_alert`

Used to alert the clinic's WhatsApp number (`settings.clinic_alert_whatsapp`) and the booked doctor's WhatsApp number (`doctors.whatsapp_number`) about new bookings, cancellations, reschedules, late Meet links, patient requests, payment issues, or emergency keywords. **English only**; contains **no health details**.

| | |
|---|---|
| Body variables | `{{1}}` update / event type · `{{2}}` short summary (codes, doctor, patient name, slot time, fee, Meet link — no medical details) |
| Button | none |

**en**
```
This is an update on an appointment or patient request already registered with the clinic.

Update: {{1}}
Details: {{2}}

You are receiving this because your number is registered for appointment notifications at Dr. Trimurthy Family Doctor.
```
Samples: `Appointment confirmed`, `A1042, Dr. Ananya Rao, Mon 30 Nov 10:30 am, Rs 300 paid`

---

If a template is missing or rejected, sending it fails and the error is logged in the `message_log` table. The patient still sees everything inside the 24-hour window and on the next interaction, because the bot's own menus don't depend on templates.
