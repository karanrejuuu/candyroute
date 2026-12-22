"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { act, useAct } from "@/lib/act";
import type { AssistantEvent, Proposal } from "@/lib/ai/assistant";

type Item = { who: "me" | "ai"; text: string } | { who: "card"; proposal: Proposal };
const IDEAS = ["Who should I phone first, and why?", "Will my stock last this week?", "Who owes me the most?", "Which shops will run out by Sunday?"];

export function Chat({ ready }: { ready: boolean }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [question, setQuestion] = useState("");
  const [chatId, setChatId] = useState<number | null>(null);
  const [step, setStep] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (items.length) end.current?.scrollIntoView({ block: "end" }); }, [items, step]);

  async function send(q: string) {
    if (!q.trim() || busy) return;
    setBusy(true);
    setError("");
    setQuestion("");
    setStep("Thinking");
    setItems((l) => [...l, { who: "me", text: q }]);
    let finished = false;
    const on = (e: AssistantEvent) => {
      if (e.type === "step") setStep(e.label);
      if (e.type === "text") {
        setItems((l) => {
          const last = l.at(-1);
          return last?.who === "ai" ? [...l.slice(0, -1), { who: "ai", text: last.text + e.delta }] : [...l, { who: "ai", text: e.delta }];
        });
      }
      if (e.type === "proposal") setItems((l) => [...l, { who: "card", proposal: e.proposal }]);
      if (e.type === "done") { setChatId(e.chatId); finished = true; }
      if (e.type === "error") { setError(e.message); finished = true; }
    };
    try {
      const res = await fetch("/api/assistant", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: q, chatId }) });
      if (res.status === 401) return router.push("/login");
      if (!res.ok || !res.body) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Could not get an answer");
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "";
      for (;;) {
        const { value, done } = await reader.read();
        rest += value ?? "";
        const lines = rest.split("\n");
        rest = lines.pop()!;
        for (const l of lines) if (l) on(JSON.parse(l) as AssistantEvent);
        if (done) break;
      }
      if (!finished) throw new Error("The answer was cut off. Try again.");
    } catch (e) {
      setError(e instanceof TypeError ? "No connection. Check the internet and try again." : e instanceof Error ? e.message : "Could not get an answer");
    } finally {
      setBusy(false);
      setStep("");
    }
  }

  return (
    <div className="chat">
      {items.length === 0 && ready && (
        <div className="section">
          <p className="muted">Ask about shops, stock or money. It can prepare orders and reminders, and nothing changes until you approve.</p>
          <ul className="sheet">{IDEAS.map((i) => <li key={i}><button className="btn plain wide" style={{ justifyContent: "flex-start", padding: "12px 14px", textAlign: "left" }} onClick={() => void send(i)}>{i}</button></li>)}</ul>
        </div>
      )}
      <div className="chat" aria-live="polite">
        {items.map((m, i) => m.who === "card"
          ? <Card key={`p${m.proposal.id}`} proposal={m.proposal} onDone={(status) => setItems((l) => l.map((x) => (x.who === "card" && x.proposal.id === m.proposal.id ? { who: "card", proposal: { ...x.proposal, status } } : x)))} />
          : <p key={i} className={`said ${m.who}`}>{m.text}</p>)}
      </div>
      {step && <p className="muted" role="status">{step}…</p>}
      {error && <p className="note bad" role="alert">{error}</p>}
      <form className="askbar" onSubmit={(e) => { e.preventDefault(); void send(question); }}>
        <input className="input" aria-label="Your question" placeholder="Ask anything" maxLength={2000} disabled={!ready} value={question} onChange={(e) => setQuestion(e.target.value)} />
        <button className="btn main" disabled={!ready || busy || !question.trim()}>Ask</button>
      </form>
      <div ref={end} />
      {items.length > 0 && !busy && <button className="btn plain" onClick={() => { setItems([]); setChatId(null); setError(""); }}>Start a new chat</button>}
    </div>
  );
}

function Card({ proposal, onDone }: { proposal: Proposal; onDone: (s: Proposal["status"]) => void }) {
  const { run, pending, error } = useAct();
  const choose = async (approve: boolean) => {
    if (await run(() => act("decideProposal", { id: proposal.id, approve }))) onDone(approve ? "approved" : "rejected");
  };
  return (
    <div className="sheet pad section">
      <h3>{proposal.summary}</h3>
      {error && <p className="note bad" role="alert">{error}</p>}
      {proposal.status === "pending"
        ? <div className="actions"><button className="btn main" disabled={pending} onClick={() => void choose(true)}>Approve</button><button className="btn" disabled={pending} onClick={() => void choose(false)}>No</button></div>
        : <span><span className={`tag ${proposal.status === "approved" ? "ok" : ""}`}>{proposal.status === "approved" ? "Approved and saved" : "Not saved"}</span></span>}
    </div>
  );
}
