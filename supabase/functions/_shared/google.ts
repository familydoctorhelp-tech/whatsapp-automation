// Google Calendar API → Google Meet link per appointment (SOW 3.7).
// Auth: OAuth refresh token of the clinic's Google account (see scripts/google-refresh-token.mjs).
// Note: if the OAuth app is left in "Testing" mode, Google expires refresh tokens after 7 days.
// Use a Google Workspace *internal* app, or publish the app, before going live.

export interface GoogleConfig { clientId: string; clientSecret: string; refreshToken: string; calendarId: string; timezone: string }

export type MeetEventInput = {
  requestId: string;           // idempotency key for conference creation (use the appointment id)
  summary: string;
  description: string;
  start: Date;
  end: Date;
  attendees?: string[];        // doctor's Google email: lets them join without waiting to be admitted
};

export interface MeetProvider {
  createMeeting(i: MeetEventInput): Promise<{ eventId: string; meetLink: string | null }>;
  getMeetLink(eventId: string): Promise<string | null>;
  moveMeeting(eventId: string, start: Date, end: Date): Promise<void>;
  cancelMeeting(eventId: string): Promise<void>;
}

type Ev = { id: string; hangoutLink?: string; conferenceData?: { entryPoints?: { entryPointType: string; uri: string }[] } };

function meetLinkOf(ev: Ev): string | null {
  return ev.hangoutLink ?? ev.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri ?? null;
}

export class GoogleMeet implements MeetProvider {
  private token: { value: string; exp: number } | null = null;

  constructor(private cfg: GoogleConfig, private fetchFn: typeof fetch = fetch) {}

  private async accessToken(): Promise<string> {
    if (this.token && Date.now() < this.token.exp) return this.token.value;
    const res = await this.fetchFn("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: this.cfg.clientId, client_secret: this.cfg.clientSecret,
        refresh_token: this.cfg.refreshToken, grant_type: "refresh_token",
      }),
    });
    const json = await res.json().catch(() => ({})) as { access_token?: string; expires_in?: number; error_description?: string; error?: string };
    if (!res.ok || !json.access_token) throw new Error(`Google token: ${json.error_description ?? json.error ?? res.status}`);
    this.token = { value: json.access_token, exp: Date.now() + ((json.expires_in ?? 3600) - 120) * 1000 };
    return json.access_token;
  }

  private async call(path: string, init: RequestInit = {}): Promise<Response> {
    const res = await this.fetchFn(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(this.cfg.calendarId)}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${await this.accessToken()}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    });
    if (!res.ok && res.status !== 404 && res.status !== 410) {
      const body = await res.text().catch(() => "");
      throw new Error(`Google Calendar ${res.status}: ${body.slice(0, 300)}`);
    }
    return res;
  }

  async createMeeting(i: MeetEventInput) {
    const res = await this.call("/events?conferenceDataVersion=1&sendUpdates=none", {
      method: "POST",
      body: JSON.stringify({
        summary: i.summary,
        description: i.description,
        start: { dateTime: i.start.toISOString(), timeZone: this.cfg.timezone },
        end: { dateTime: i.end.toISOString(), timeZone: this.cfg.timezone },
        attendees: (i.attendees ?? []).filter(Boolean).map((email) => ({ email })),
        visibility: "private",
        guestsCanSeeOtherGuests: false,
        guestsCanInviteOthers: false,
        reminders: { useDefault: false, overrides: [] },   // reminders go out on WhatsApp instead
        conferenceData: { createRequest: { requestId: i.requestId, conferenceSolutionKey: { type: "hangoutsMeet" } } },
      }),
    });
    const ev = await res.json() as Ev;
    let link = meetLinkOf(ev);
    if (!link) {
      // Conference creation can be asynchronous; look once more after a short pause.
      await new Promise((r) => setTimeout(r, 1500));
      link = await this.getMeetLink(ev.id);
    }
    return { eventId: ev.id, meetLink: link };
  }

  async getMeetLink(eventId: string) {
    const res = await this.call(`/events/${encodeURIComponent(eventId)}`);
    if (!res.ok) return null;
    return meetLinkOf(await res.json() as Ev);
  }

  async moveMeeting(eventId: string, start: Date, end: Date) {
    await this.call(`/events/${encodeURIComponent(eventId)}?sendUpdates=none`, {
      method: "PATCH",
      body: JSON.stringify({
        start: { dateTime: start.toISOString(), timeZone: this.cfg.timezone },
        end: { dateTime: end.toISOString(), timeZone: this.cfg.timezone },
      }),
    });
  }

  async cancelMeeting(eventId: string) {
    await this.call(`/events/${encodeURIComponent(eventId)}?sendUpdates=none`, { method: "DELETE" });
  }
}
