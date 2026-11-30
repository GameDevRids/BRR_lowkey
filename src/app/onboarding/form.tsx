"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { ErrorText, Hero, Steps } from "@/components/ui";
import { ageOn, todayIst } from "@/lib/age";
import { completeOnboarding, type OnboardingState } from "./actions";

const fmt = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export function OnboardingForm({ college, isTest = false }: { college: string; isTest?: boolean }) {
  const [state, action, pending] = useActionState<OnboardingState, FormData>(completeOnboarding, {});
  const [step, setStep] = useState<"dob" | "confirm" | "consent">("dob");
  const [dob, setDob] = useState("");
  const [core, setCore] = useState(false);
  const [rules, setRules] = useState(false);
  const [localError, setLocalError] = useState("");
  const today = todayIst();
  const age = ageOn(dob, today);

  const next = () => {
    if (age === null) return setLocalError("Add your real date of birth.");
    setLocalError("");
    setStep("confirm");
  };

  return (
    <form action={action} className="flex flex-col gap-4">
      <Steps at={step === "consent" ? 3 : 2} />
      <input type="hidden" name="dob" value={dob} />

      {step === "dob" && (
        <>
          <Hero title="Quick age check.">
            {isTest ? `Testing mode: you're a test account at ${college}.` : `You're verified at ${college}.`} lowkey is for people 18 and over.
          </Hero>
          <label className="field">
            Date of birth
            <input className="input" type="date" value={dob} max={today} onChange={(e) => setDob(e.target.value)} required />
          </label>
          <p className="text-[13px] text-mute">
            Only you see your date of birth. Others see your age once you set up your profile.
          </p>
          <ErrorText>{localError}</ErrorText>
          <button type="button" className="btn-main" onClick={next}>
            Continue
          </button>
        </>
      )}

      {step === "confirm" && age !== null && (
        <>
          <Hero title="Is this right?">
            You entered {fmt(dob)}, which makes you {age}. You can&apos;t change this later without contacting us.
          </Hero>
          {age < 18 && (
            <div className="box">
              <p>
                If this is right, you can&apos;t join lowkey yet. If you continue, your account is locked until our team
                checks your age another way.
              </p>
            </div>
          )}
          <button type="button" className="btn-main" onClick={() => setStep("consent")}>
            Yes, that&apos;s right
          </button>
          <button type="button" className="btn" onClick={() => setStep("dob")}>
            Fix it
          </button>
        </>
      )}

      {step === "consent" && (
        <>
          <Hero title="Your call.">Both switches are needed to join. They are separate, and you can withdraw either one later.</Hero>
          <div className="box">
            <label className="flex items-center justify-between gap-3.5">
              <span>
                Use my {isTest ? "" : "college "}email, date of birth and profile to verify me and show me matches.{" "}
                <Link className="underline" href="/legal/privacy">Privacy notice</Link>
              </span>
              <input className="switch" type="checkbox" name="core" checked={core} onChange={(e) => setCore(e.target.checked)} />
            </label>
          </div>
          <div className="box">
            <label className="flex items-center justify-between gap-3.5">
              <span>
                I accept the rules: no harassment, no fake profiles, no sharing anyone&apos;s chats or photos.{" "}
                <Link className="underline" href="/legal/rules">Community rules</Link>
              </span>
              <input className="switch" type="checkbox" name="rules" checked={rules} onChange={(e) => setRules(e.target.checked)} />
            </label>
          </div>
          <ErrorText>{state.error}</ErrorText>
          <button className="btn-main" aria-busy={pending} disabled={pending || !core || !rules}>
            {pending ? "Joining…" : "Verify and join"}
          </button>
          <button type="button" className="btn" onClick={() => setStep("dob")}>
            Back
          </button>
        </>
      )}
    </form>
  );
}
