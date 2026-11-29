"use client";

import Link from "next/link";
import { useActionState } from "react";
import { ErrorText } from "@/components/ui";
import { requestCode, verifyCode, type FormState } from "./actions";

export function EmailForm({ testing = false }: { testing?: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(requestCode, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <label className="field">
        {testing ? "Email" : "College email"}
        <input
          className="input"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder={testing ? "you@example.com" : "you@college.ac.in"}
          required
          maxLength={254}
        />
      </label>
      <p className="text-[13px] text-mute">
        {testing
          ? "We send a 6-digit code to your email. Your email is never shown to anyone."
          : "We send a 6-digit code to check you study at one of the three colleges. Your email is never shown to anyone."}
      </p>
      <ErrorText>{state.error}</ErrorText>
      <button className="btn-main" disabled={pending}>
        {pending ? "Sending…" : "Send my code"}
      </button>
      <p className="text-[13px] text-mute">
        Read the <Link className="underline" href="/legal/privacy">privacy notice</Link>,{" "}
        <Link className="underline" href="/legal/terms">terms</Link> and{" "}
        <Link className="underline" href="/legal/rules">community rules</Link> before you join.
      </p>
    </form>
  );
}

export function CodeForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(verifyCode, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <label className="field">
        6-digit code
        <input
          className="input text-center text-2xl tracking-[0.4em]"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          required
          autoFocus
        />
      </label>
      <ErrorText>{state.error}</ErrorText>
      <button className="btn-main" disabled={pending}>
        {pending ? "Checking…" : "Verify"}
      </button>
      <Link className="btn" href="/join">
        Use a different email
      </Link>
    </form>
  );
}
