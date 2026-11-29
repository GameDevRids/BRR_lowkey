"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { ErrorText } from "@/components/ui";
import { createAccount, requestCode, signInWithPassword, verifyCode, type FormState } from "./actions";

export function EmailForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(requestCode, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <label className="field">
        College email
        <input
          className="input"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@college.ac.in"
          required
          maxLength={254}
        />
      </label>
      <p className="text-[13px] text-mute">
        We send a 6-digit code to check you study at one of the three colleges. Your email is never shown to anyone.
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

/** Testing mode only: create an account or sign in with email + password. */
export function PasswordForms() {
  const [mode, setMode] = useState<"create" | "signin">("create");
  const [createState, createAction, creating] = useActionState<FormState, FormData>(createAccount, {});
  const [signInState, signInAction, signingIn] = useActionState<FormState, FormData>(signInWithPassword, {});
  const isCreate = mode === "create";
  const pending = isCreate ? creating : signingIn;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2" role="group" aria-label="Create an account or sign in">
        {(
          [
            ["create", "Create account"],
            ["signin", "Sign in"],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            aria-pressed={mode === v}
            onClick={() => setMode(v)}
            className="btn flex-1 px-[15px] py-2 text-[13px] aria-pressed:border-text aria-pressed:bg-text aria-pressed:text-plum"
          >
            {label}
          </button>
        ))}
      </div>
      <form key={mode} action={isCreate ? createAction : signInAction} className="flex flex-col gap-4">
        <label className="field">
          Email
          <input className="input" name="email" type="email" inputMode="email" autoComplete="email" placeholder="you@example.com" required maxLength={254} />
        </label>
        <label className="field">
          Password
          <input
            className="input"
            name="password"
            type="password"
            autoComplete={isCreate ? "new-password" : "current-password"}
            required
            minLength={8}
            maxLength={72}
          />
        </label>
        {isCreate && <p className="text-[13px] text-mute">At least 8 characters. Your email is never shown to anyone.</p>}
        <ErrorText>{isCreate ? createState.error : signInState.error}</ErrorText>
        <button className="btn-main" disabled={pending}>
          {pending ? "One moment…" : isCreate ? "Create account" : "Sign in"}
        </button>
      </form>
      <p className="text-[13px] text-mute">
        Read the <Link className="underline" href="/legal/privacy">privacy notice</Link>,{" "}
        <Link className="underline" href="/legal/terms">terms</Link> and{" "}
        <Link className="underline" href="/legal/rules">community rules</Link> before you join.
      </p>
    </div>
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
