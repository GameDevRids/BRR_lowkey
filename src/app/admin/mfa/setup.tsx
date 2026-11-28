"use client";
/* eslint-disable @next/next/no-img-element -- the QR code is a data: URI from Supabase */

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { browserClient } from "@/lib/supabase/browser";

type Enroll = { factorId: string; qr: string; secret: string };

/** TOTP two-factor with Supabase Auth: enrol once, then enter a code each session. */
export function MfaSetup() {
  const router = useRouter();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [enroll, setEnroll] = useState<Enroll | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const supabase = browserClient();
    void supabase.auth.mfa.listFactors().then(({ data }: { data: { totp: { id: string; status: string }[] } | null }) => {
      const verified = data?.totp.find((f) => f.status === "verified");
      if (verified) setFactorId(verified.id);
    });
  }, []);

  const startEnroll = async () => {
    setError("");
    const { data, error } = await browserClient().auth.mfa.enroll({ factorType: "totp", friendlyName: `lowkey-${Date.now()}` });
    if (error || !data) return setError("Couldn't start set-up. Try again.");
    setEnroll({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  };

  const verify = async () => {
    const id = factorId ?? enroll?.factorId;
    if (!id || !/^\d{6}$/.test(code)) return setError("Enter the 6-digit code.");
    setBusy(true);
    const { error } = await browserClient().auth.mfa.challengeAndVerify({ factorId: id, code });
    setBusy(false);
    if (error) return setError("That code didn't work. Check your phone's time and try again.");
    router.replace("/admin");
    router.refresh();
  };

  return (
    <div className="box">
      {!factorId && !enroll && (
        <>
          <p>Set up an authenticator app (such as Google Authenticator, Aegis or 1Password) for your staff account.</p>
          <button type="button" className="btn-alt" onClick={startEnroll}>
            Set up two-factor
          </button>
        </>
      )}
      {enroll && (
        <>
          <p>Scan this with your authenticator app, or enter the key by hand.</p>
          <img src={enroll.qr} alt="Two-factor QR code" className="mx-auto size-48 rounded-[18px] bg-white p-2" />
          <code className="text-center text-[13px] break-all select-all">{enroll.secret}</code>
        </>
      )}
      {(factorId || enroll) && (
        <>
          <label className="field">
            6-digit code
            <input
              className="input text-center text-2xl tracking-[0.4em]"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
          </label>
          <button type="button" className="btn-main" disabled={busy} onClick={verify}>
            Verify
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="font-semibold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
