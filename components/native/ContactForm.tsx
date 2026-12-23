"use client";

import { useState } from "react";

type State = "idle" | "sending" | "stored" | "error";

/** The contact form: posts to the site's own Worker, which stores the message in D1. */
export function ContactForm({ strings }: { strings: Record<string, string> }) {
  const [state, setState] = useState<State>("idle");
  const [note, setNote] = useState(strings.idle);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setState("sending");
    setNote(strings.sending);
    try {
      const res = await fetch("/api/_site/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: data.get("email"), message: data.get("message") }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setState("stored");
      setNote(strings.stored);
      form.reset();
    } catch {
      setState("error");
      setNote(strings.error);
    }
  }

  return (
    <form className="cc-contact" data-shipsite-contact onSubmit={submit}>
      <div className="cc-field">
        <label htmlFor="cf-email">{strings.emailLabel}</label>
        <input
          id="cf-email"
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder={strings.emailPlaceholder}
        />
      </div>
      <div className="cc-field">
        <label htmlFor="cf-message">{strings.messageLabel}</label>
        <textarea
          id="cf-message"
          name="message"
          required
          rows={7}
          placeholder={strings.messagePlaceholder}
        />
      </div>
      <div className="cc-actions">
        <button type="submit" className="cc-btn cc-btn-primary" disabled={state === "sending"} aria-busy={state === "sending"}>
          {state === "sending" ? strings.sendingButton : strings.sendButton}
        </button>
        <p className="cc-status" data-shipsite-status role="status" aria-live="polite" data-state={state}>
          {note}
        </p>
      </div>
    </form>
  );
}

export default ContactForm;
