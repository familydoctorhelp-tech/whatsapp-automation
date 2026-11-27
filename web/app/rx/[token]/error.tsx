"use client";
// Shown if the prescription can't be loaded (e.g. a temporary database/network problem).
export default function RxError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="auth-wrap">
      <div className="card auth-card" style={{ textAlign: "center" }}>
        <h2>ಕ್ಷಮಿಸಿ · Sorry</h2>
        <p className="muted" style={{ marginTop: 8 }}>
          ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್ ಈಗ ತೆರೆಯಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಪ್ರಯತ್ನಿಸಿ.<br />
          We couldn&apos;t open the prescription just now. Please try again in a moment.
        </p>
        <button className="btn primary" onClick={reset}>Try again</button>
      </div>
    </div>
  );
}
