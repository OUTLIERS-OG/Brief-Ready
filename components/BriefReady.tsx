'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  CircleAlert,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

import { submitAnalysis } from '@/lib/api/analyzeClient';
import { AnalysisRequestGate } from '@/lib/api/analysisRequestGate';
import { createWorkspace, type Workspace } from '@/lib/brief/workspace';

import Marked from './Marked';
import Review from './Review';
import Clarify from './Clarify';
import Brief from './Brief';

const TEAM = 'Team Outliers';
const KEY = 'briefready.v1';
const EXAMPLES = [
  ['Bakery website', 'Need a modern website for my bakery quickly. People should be able to order.'],
  ['Clinic booking', 'Build a booking website for a small clinic. Patients should request appointments. No online payments required. Maybe add a blog later.'],
  ['Conflicting ask', 'Make it affordable but include premium enterprise features. I need a mobile app and a website for our coaching classes.']
];
const STEPS = ['Request', 'Understand', 'Clarify', 'Brief'] as const;
function isWorkspace(value: unknown): value is Workspace {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<Workspace>;
  return v.version === 1 && typeof v.title === 'string' && !!v.analysis && Array.isArray(v.items) && Array.isArray(v.checklist) && Array.isArray(v.analysis.questions);
}

export default function BriefReady({ offline = false }: { offline?: boolean }) {
  const [request, setRequestValue] = useState('');
  const [ws, setWs] = useState<Workspace | null>(null);
  const [step, setStep] = useState(0);
  const requestGate = useRef(new AnalysisRequestGate());
  const [loading, setLoading] = useState(false);
  const [analysisAnnouncement, setAnalysisAnnouncement] = useState('');
  const [message, setMessage] = useState('');
  const [toast, setToast] = useState('');
  const [active, setActive] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState(false);
  function setRequest(value: string) {
    if (requestGate.current.isBusy()) requestGate.current.invalidate();
    setRequestValue(value);
  }

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (typeof stored?.request === 'string') setRequest(stored.request.slice(0, 6000));
      if (isWorkspace(stored?.ws)) { setWs(stored.ws); setStep(Math.min(3, Math.max(1, Number.isInteger(stored.step) ? stored.step : 1))); }
    } catch { /* unavailable or damaged storage: start fresh */ }
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    try { localStorage.setItem(KEY, JSON.stringify({ request, ws, step })); setSaved(true); }
    catch { setSaved(false); }
  }, [ready, request, ws, step]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 2500); return () => clearTimeout(t); }, [toast]);

  async function analyze() {
    const gate = requestGate.current;
    const generation = gate.begin();
    if (generation === null) return;
    if (request.trim().length < 12 || request.trim().length > 6000) { gate.finish(generation); return; }
    if (ws && !window.confirm('Analyzing again replaces the current brief and your edits. Continue?')) { gate.finish(generation); return; }
    setLoading(true); setAnalysisAnnouncement('Reading the request…'); setMessage('');
    try {
      const body = await submitAnalysis(request);
      if (!gate.isCurrent(generation)) return;
      setWs(createWorkspace(body.data, body.mode)); setStep(1); setMessage(body.notice || ''); setAnalysisAnnouncement('Analysis complete.');
    } catch (e) {
      if (gate.isCurrent(generation)) { setMessage(e instanceof Error && e.message ? e.message : 'Could not reach the server. Your text is still here, so try again.'); setAnalysisAnnouncement(''); }
    } finally {
      if (gate.finish(generation)) setLoading(false);
    }
  }
  async function copy(text: string, done: string) {
    try { await navigator.clipboard.writeText(text); setToast(done); }
    catch { setToast('The browser blocked copying. Select the text and copy it yourself.'); }
  }
  function reset() {
    if (ws && !window.confirm('Start over? This removes the saved brief from this browser.')) return;
    requestGate.current.cancel();
    setLoading(false);
    setWs(null); setRequest(''); setStep(0); setMessage(''); setAnalysisAnnouncement('');
  }
  const open = ws?.items.filter(i => i.status === 'unclear' || i.status === 'missing').length ?? 0;
  const counts = ws ? ['confirmed', 'unclear', 'missing', 'excluded'].map(status => ws.items.filter(i => i.status === status).length) : [];
  const compass = [
    { title: 'Review every point', detail: 'Check the labels and evidence before moving on.' },
    { title: open ? `${open} open ${open === 1 ? 'point' : 'points'} to clarify` : 'No open points left', detail: open ? 'Choose safe answers or prepare questions for the client.' : 'You can still review the questions before building the brief.' },
    { title: 'Make it shareable', detail: 'Edit the title, deliverables, criteria and notes.' }
  ][Math.max(0, Math.min(2, step - 1))];

  return <div className="app-shell">
    <header className="top">
      <a className="brand" href="#home" onClick={e => { e.preventDefault(); if (ws) setStep(0); }} aria-label="BriefReady home"><span className="brand-mark"><ClipboardCheck size={19}/></span><span>Brief<span className="brand-accent">Ready</span><small>CLIENT BRIEF STUDIO</small></span></a>
      <nav aria-label="Brief workflow" className="step-nav">{STEPS.map((name, i) => <button key={name} className={`step-link${step === i ? ' active' : ''}${i < step ? ' complete' : ''}`} aria-current={step === i ? 'step' : undefined} aria-label={`Step ${i + 1}: ${name}${i < step ? ', complete' : i === step ? ', current' : ''}`} disabled={i > 0 && !ws} onClick={() => setStep(i)}><i>{i < step ? <Check size={13}/> : i + 1}</i>{name}</button>)}</nav>
      <div className="header-actions"><span className="save-state"><i className={saved ? 'is-saved' : ''}/>{saved ? 'Saved here' : 'Local only'}</span><button className="btn quiet reset-btn" onClick={reset} disabled={!ws && !request}><RotateCcw size={15}/>Start over</button></div>
    </header>
    {step === 0 || !ws ? <main className="intro"><section className="start">
      <div className="eyebrow"><Sparkles size={14}/> LESS GUESSING. BETTER BRIEFS.</div>
      <h1>Make the fuzzy parts <em>visible.</em></h1>
      <p className="lead">Turn a client message into a clear, evidence-led project brief. See what’s agreed, what needs a conversation, and what’s still missing.</p>
      <div className="start-card" aria-busy={loading}><div className="form-heading"><div><label htmlFor="request">Paste the client’s message</label><p>Use their exact words so every finding has context.</p></div><span className="private-tag"><ShieldCheck size={14}/> Private by default</span></div>
        <textarea id="request" className="field big" rows={7} maxLength={6000} value={request} aria-describedby="request-help" onChange={e => setRequest(e.target.value)} onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') void analyze(); }} placeholder="Paste the chat message or email exactly as they wrote it…" />
        <div className="row wrap between request-meta"><div className="row wrap example-list"><span className="hint" id="request-help">Try an example · Press Ctrl/⌘ + Enter to analyze</span>{EXAMPLES.map(([name, text]) => <button className="chip" key={name} onClick={() => { setRequest(text); setMessage(''); }}>{name}</button>)}</div><span className={`char-count${request.length >= 5700 ? ' near-limit' : ''}`} aria-live="polite">{request.length.toLocaleString()} <span>/ 6,000</span></span></div>
        <button className="btn primary wide analyze-btn" disabled={loading || request.trim().length < 12 || request.trim().length > 6000} onClick={() => void analyze()}>{loading ? <><span className="spinner" aria-hidden="true"/> Reading the request…</> : <>Analyze request <ArrowRight size={17}/></>}</button>
        {message && <p className="notice" role="alert">{message}</p>}
      </div>
      <div className="privacy-note"><ShieldCheck size={17}/><p><strong>Your work stays in this browser.</strong> No account needed. {offline ? 'This offline copy analyses text on your device and sends nothing anywhere.' : 'If AI analysis is enabled by the site owner, the text is sent to Google Gemini. Leave out confidential details.'}</p></div>
      <div className="value-strip"><span><i>01</i> Keep the source in view</span><span><i>02</i> Separate facts from assumptions</span><span><i>03</i> Leave with a shareable brief</span></div>
    </section></main> : <main className="work">
      <aside className="source-rail"><div className="rail-title"><div><span className="section-kicker">SOURCE MESSAGE</span><h2>Their words</h2></div><span className="source-count">{ws.analysis.originalRequest.length} chars</span></div>
        <Marked text={ws.analysis.originalRequest} items={ws.items} active={active} onPick={setActive}/>
        <p className="source-help" id="source-help">Select a highlighted passage to connect it with the matching requirement.</p>
        <div className="rail-legend" role="group" aria-label="Source highlight legend"><span className="hl-confirmed">Confirmed</span><span className="hl-unclear">Unclear</span><span className="hl-missing">Missing</span><span className="hl-excluded">Excluded</span></div>
        <div className="source-summary"><div className="summary-head"><strong>Status at a glance</strong><span>{ws.items.length} points</span></div><div className="summary-grid">{['Confirmed','Unclear','Missing','Excluded'].map((label,i)=><div key={label}><i className={`dot ${['confirmed-dot','unclear-dot','missing-dot','excluded-dot'][i]}`}/><strong>{counts[i]}</strong><span>{label}</span></div>)}</div></div>
        <p className="tally">{open === 0 ? 'No open points left.' : `${open} ${open === 1 ? 'point is' : 'points are'} still open.`}</p>
        <p className="analysis-note">{ws.mode === 'gemini' ? 'AI-assisted analysis. Quotes checked against the request.' : 'Built-in rules analysis. Review each point; unfamiliar wording can be missed.'}</p>
      </aside>
      <section className="panel"><div className="panel-heading"><div><span className="section-kicker">STEP 0{step}<span> / 04</span></span><h1>{['','What we understood','Close the gaps','Your working brief'][step]}</h1>{compass && <div className="workflow-compass" aria-live="polite"><div className="compass-icon">{open === 0 && step === 2 ? <CheckCircle2 size={17}/> : <CircleAlert size={17}/>}</div><div><strong>{compass.title}</strong><span>{compass.detail}</span></div></div>}</div><div className="panel-heading-side"><span className="panel-pill">{step===1?'Review every point':step===2?'Nothing is applied automatically':'Editable · saved as you go'}</span><div className="progress-track" role="progressbar" aria-label="Brief workflow progress" aria-valuemin={1} aria-valuemax={4} aria-valuenow={step} aria-valuetext={`Step ${step} of 4: ${STEPS[step]}`}><span style={{ width: `${step * 33.333}%` }}/></div></div></div>
        {message && <p className="notice" role="alert">{message}</p>}
        {step===1 && <Review ws={ws} update={setWs} active={active} setActive={setActive}/>}{step===2 && <Clarify ws={ws} update={setWs} copy={copy}/>}{step===3 && <Brief ws={ws} update={setWs} copy={copy}/>}
        {step<3 && <button className="btn primary next" onClick={()=>setStep(step+1)}>{step===1?'Clarify open points':'Build the brief'} <ArrowRight size={17}/></button>}
      </section>
    </main>}
    <span role="status" aria-live="polite" aria-atomic="true" style={{ position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap', border: 0 }}>{analysisAnnouncement}</span><footer>BriefReady by {TEAM}<span> · </span>Review every point before you share a brief.</footer><div className="toast" role="status">{toast}</div>
  </div>;
}
