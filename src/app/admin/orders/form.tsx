"use client";

import { useState, useTransition } from "react";
import { logOrder } from "../actions";

export function OrderForm() {
  const [source, setSource] = useState("government");
  const [reference, setReference] = useState("");
  const [description, setDescription] = useState("");
  const [received, setReceived] = useState("");
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="box"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await logOrder(source, reference, description, received);
          setMsg(r.ok ? (r.message ?? "Logged.") : r.error);
          if (r.ok) {
            setReference("");
            setDescription("");
          }
        });
      }}
    >
      <label className="field">
        From
        <select className="input" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="government">Government (e.g. Section 69A / 79(3)(b) notice)</option>
          <option value="court">Court order</option>
        </select>
      </label>
      <label className="field">
        Reference number
        <input className="input" required maxLength={200} value={reference} onChange={(e) => setReference(e.target.value)} />
      </label>
      <label className="field">
        Received at (India time)
        <input className="input" type="datetime-local" required value={received} onChange={(e) => setReceived(e.target.value)} />
      </label>
      <label className="field">
        What must be removed or done
        <textarea className="input min-h-24 resize-none" required maxLength={4000} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <button className="btn-alt" disabled={pending} aria-busy={pending}>
        Log order
      </button>
      {msg && (
        <p role="status" className="font-semibold text-cyan">
          {msg}
        </p>
      )}
    </form>
  );
}
